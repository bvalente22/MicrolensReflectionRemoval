// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRFieldMap.js - Released 2026-12-29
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
 * The pattern-offset map of design section 7.11 (milestone M7): the offset
 * delta = cp - x* of a lattice's pattern centre from its source, against the
 * source's position q = x* - c0 from the sensor centre c0,
 *
 *    delta( q ) = t_f + ( k1 + k3 |q|^2 ) q,
 *
 * with t_f a constant per filter (the reflector tilt, t = K alpha) and k1,
 * k3 shared by every filter. It maps telecentricity (the chief-ray angle),
 * not image distortion.
 *
 *    m    = MLRFieldMapMeasurement( source, options )
 *    map  = MLRFitFieldMap( measurements, options )
 *    d    = MLRFieldMapPredict( map, x, y, filter, K )       offset at a source
 *    x*   = MLRFieldMapSource( map, cx, cy, filter, K )      source of a centre
 *    grid = MLRFieldMapGrid( map, measurements, options )    distortion-grid data
 *
 * Tiers (design 7.11):
 *
 *    0   no measurement                 nothing
 *    1   one position per filter        each filter's total offset, its
 *                                       patternOffset; tilt and field term
 *                                       cannot be separated
 *    2   more positions than filters,   t_f and k1 ("tilt plus linear term")
 *        fewer than 6 or not spread
 *    3   6 or more, the farthest at     t_f, k1 and k3; k3 is kept only when
 *        >= 60 % of the half-diagonal   it lowers the residual significantly
 *
 * Choices made where section 7.11 leaves room (reported with M7):
 *
 * - "Spanning >= 60 % of the half-diagonal" is read as: the farthest
 *   position from the sensor centre is at least 0.6 half-diagonals out.
 * - Offsets are scaled to the common plate constant K0 (the first
 *   measurement's, or options.K0) by K0/K, since delta = K tan( angle ).
 *   Predictions are scaled back by K/K0.
 * - The fit is weighted least squares (weights 1/sigma^2 of each
 *   measurement, both components), with Tukey-biweight reweighting (five
 *   passes) when there are at least three more equations than unknowns.
 * - k3 is significant when the F statistic of adding it, (RSS2 - RSS3)/
 *   (RSS3/(2n - p3)), is at least 9 (three sigma).
 * - Grid data: the displaced grid shows the field term (k1 + k3 |q|^2) q,
 *   exaggerated so that its largest displacement is about 4 % of the long
 *   side (a 1-2-5 factor); the tilt is drawn as one arrow from the sensor
 *   centre; measured offsets are arrows at the same exaggeration.
 *
 * Coordinates: image pixels, centres at integers; c0 in image coordinates.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRFieldMap_js
#define __MLRFieldMap_js

#include "MLRNumerics.js"

#define MLR_FIELD_SPAN_FRACTION     0.6
#define MLR_FIELD_CUBIC_MIN_COUNT   6
#define MLR_FIELD_K3_F              9
#define MLR_FIELD_IRLS_PASSES       5
#define MLR_FIELD_GRID_LINES        8
#define MLR_FIELD_GRID_SAMPLES      33
#define MLR_FIELD_GRID_LONG_SIDE    2048
#define MLR_FIELD_EXAGGERATION      0.04     // largest displayed displacement / long side

/*
 * A field-map measurement from a source with a visible star and an accepted
 * lattice. source: { x, y, sigma, patternCentre: { x, y, sigma }, K } (an
 * MLRSource with its first lattice, or a plain object). options: sensorCentre
 * { x, y } (required), filter (the source's, else options'), K (else the
 * source's).
 * Returns { x, y, q: { x, y }, delta: { x, y }, sigma, K, filter }.
 */
function MLRFieldMapMeasurement( source, options )
{
   const c0 = MLROption( options, "sensorCentre", null );
   if ( c0 === null )
      throw new Error( "MLRFieldMapMeasurement(): options.sensorCentre is required" );
   const cp = source.patternCentre;
   const K = MLROption( options, "K", (source.K > 0) ? source.K :
                        ((source.lattices !== undefined && source.lattices.length > 0) ? source.lattices[0].K : NaN) );
   const sx = (source.sigma > 0) ? source.sigma : 0;
   const sc = (cp.sigma > 0) ? cp.sigma : 0;
   return {
      x: source.x, y: source.y,
      q: { x: source.x - c0.x, y: source.y - c0.y },
      delta: { x: cp.x - source.x, y: cp.y - source.y },
      sigma: Math.max( Math.hypot( sx, sc ), 1e-3 ),
      K,
      filter: (source.filter !== undefined && source.filter !== null) ? source.filter : MLROption( options, "filter", "" )
   };
}

/*
 * Weighted (and optionally biweight-reweighted) least squares of the field
 * model on the equations of the measurements. filters: the filter list
 * (column order of the tilts); cubic: include k3.
 * Returns { x (coefficients: tilts x, y per filter, k1, k3?), rss (weighted,
 *           final weights), rms (px, unweighted, at K0), dof, weights }.
 */
function MLRFieldMapSolve( list, filters, cubic, robust )
{
   const F = filters.length;
   const p = 2*F + 1 + (cubic ? 1 : 0);
   const n = list.length;
   const columns = [];
   for ( let k = 0; k < p; ++k )
      columns.push( new Float64Array( 2*n ) );
   const y = new Float64Array( 2*n );
   const w0 = new Float64Array( 2*n );
   for ( let i = 0; i < n; ++i )
   {
      const m = list[i];
      const f = filters.indexOf( m.filter );
      const r2 = m.q.x*m.q.x + m.q.y*m.q.y;
      columns[2*f][2*i] = 1;
      columns[2*f + 1][2*i + 1] = 1;
      columns[2*F][2*i] = m.q.x;
      columns[2*F][2*i + 1] = m.q.y;
      if ( cubic )
      {
         columns[2*F + 1][2*i] = r2*m.q.x;
         columns[2*F + 1][2*i + 1] = r2*m.q.y;
      }
      y[2*i] = m.d.x;
      y[2*i + 1] = m.d.y;
      w0[2*i] = w0[2*i + 1] = 1/(m.sigma*m.sigma);
   }
   // columns scaled to unit RMS for the conditioning (r^2 q reaches 1e10)
   const scale = new Float64Array( p );
   for ( let k = 0; k < p; ++k )
   {
      let ss = 0;
      for ( let e = 0; e < 2*n; ++e )
         ss += columns[k][e]*columns[k][e];
      scale[k] = (ss > 0) ? Math.sqrt( ss/(2*n) ) : 1;
      for ( let e = 0; e < 2*n; ++e )
         columns[k][e] /= scale[k];
   }
   let w = w0;
   let fit = MLRSolveWeightedLeastSquares( columns, y, w, { ridge: 1e-12 } );
   const passes = (robust && 2*n >= p + 3) ? MLR_FIELD_IRLS_PASSES : 0;
   for ( let pass = 0; pass < passes; ++pass )
   {
      const r = new Float64Array( 2*n );
      for ( let e = 0; e < 2*n; ++e )
      {
         let v = y[e];
         for ( let k = 0; k < p; ++k )
            v -= fit.x[k]*columns[k][e];
         r[e] = v*Math.sqrt( w0[e] );
      }
      const s = MLRMADSigma( r );
      if ( !(s > 0) )
         break;
      const nw = new Float64Array( 2*n );
      for ( let e = 0; e < 2*n; ++e )
      {
         const u = r[e]/(MLR_BIWEIGHT_C*s);
         const b = 1 - u*u;
         nw[e] = (b > 0) ? w0[e]*b*b : 0;
      }
      w = nw;
      fit = MLRSolveWeightedLeastSquares( columns, y, w, { ridge: 1e-12 } );
   }
   const x = new Float64Array( p );
   for ( let k = 0; k < p; ++k )
      x[k] = fit.x[k]/scale[k];
   let rss = 0;
   let ss = 0;
   for ( let e = 0; e < 2*n; ++e )
   {
      let v = y[e];
      for ( let k = 0; k < p; ++k )
         v -= fit.x[k]*columns[k][e];
      rss += w[e]*v*v;
      ss += v*v;
   }
   return { x, rss, rms: Math.sqrt( ss/Math.max( 1, n ) ), dof: 2*n - p, weights: w };
}

/*
 * The field map of a list of measurements (MLRFieldMapMeasurement()).
 *
 * options: halfDiagonal (px, for the tier-3 spread test; default: from
 *          sensorSize { width, height }, else no tier 3), sensorSize,
 *          sensorCentre (stored for the grid), K0 (the common plate
 *          constant; default the first measurement's K), robust (true).
 * Returns { tier, count, filters: [ name ], tilts: { filter: { x, y } },
 *           patternOffsets: { filter: { x, y } } (mean measured offset per
 *           filter), k1, k3, k3Kept, k3F, rms, span, K0, sensorCentre,
 *           label }.
 */
function MLRFitFieldMap( measurements, options )
{
   const list = [];
   for ( const m of measurements )
      if ( m !== null && m !== undefined && m.delta !== undefined )
         list.push( m );
   const K0 = MLROption( options, "K0", (list.length > 0 && list[0].K > 0) ? list[0].K : 1 );
   const sensorCentre = MLROption( options, "sensorCentre", null );
   const size = MLROption( options, "sensorSize", null );
   const halfDiagonal = MLROption( options, "halfDiagonal",
                                   (size !== null) ? 0.5*Math.hypot( size.width, size.height ) : NaN );
   const filters = [];
   for ( const m of list )
      if ( filters.indexOf( m.filter ) < 0 )
         filters.push( m.filter );
   const scaled = list.map( m =>
   {
      const f = (m.K > 0) ? K0/m.K : 1;
      return { q: m.q, d: { x: m.delta.x*f, y: m.delta.y*f }, sigma: m.sigma*f, filter: m.filter };
   } );
   const map = {
      tier: 0, count: list.length, filters, tilts: {}, patternOffsets: {}, k1: 0, k3: 0, k3Kept: false, k3F: NaN,
      rms: NaN, span: NaN, K0, sensorCentre, label: "no positions"
   };
   if ( list.length === 0 )
      return map;
   // the mean offset of each filter (the tier-1 patternOffset)
   for ( const f of filters )
   {
      let sx = 0;
      let sy = 0;
      let k = 0;
      for ( const m of scaled )
         if ( m.filter === f )
         {
            sx += m.d.x;
            sy += m.d.y;
            ++k;
         }
      map.patternOffsets[f] = { x: sx/k, y: sy/k };
   }
   let span = 0;
   for ( const m of scaled )
      span = Math.max( span, Math.hypot( m.q.x, m.q.y ) );
   map.span = (halfDiagonal > 0) ? span/halfDiagonal : NaN;
   if ( list.length < filters.length + 1 )
   {
      map.tier = 1;
      for ( const f of filters )
         map.tilts[f] = Object.assign( {}, map.patternOffsets[f] );
      map.rms = 0;
      map.label = "too few positions for a model";
      return map;
   }
   const robust = MLROption( options, "robust", true );
   const linear = MLRFieldMapSolve( scaled, filters, false, robust );
   let chosen = linear;
   let cubic = null;
   map.tier = 2;
   map.label = "tilt plus linear term";
   if ( list.length >= MLR_FIELD_CUBIC_MIN_COUNT && map.span >= MLR_FIELD_SPAN_FRACTION )
   {
      map.tier = 3;
      cubic = MLRFieldMapSolve( scaled, filters, true, robust );
      // F statistic of k3, both fits on the cubic fit's final weights
      const lin = MLRFieldMapSolveWithWeights( scaled, filters, cubic.weights );
      const F = (cubic.dof > 0 && cubic.rss > 0) ? (lin.rss - cubic.rss)/(cubic.rss/cubic.dof) : Infinity;
      map.k3F = F;
      if ( F >= MLR_FIELD_K3_F )
      {
         chosen = cubic;
         map.k3Kept = true;
         map.label = "tilt, linear and cubic terms";
      }
      else
         map.label = "tilt plus linear term (cubic term not significant)";
   }
   const nf = filters.length;
   for ( let f = 0; f < nf; ++f )
      map.tilts[filters[f]] = { x: chosen.x[2*f], y: chosen.x[2*f + 1] };
   map.k1 = chosen.x[2*nf];
   map.k3 = map.k3Kept ? chosen.x[2*nf + 1] : 0;
   map.rms = chosen.rms;
   return map;
}

/*
 * The linear model refitted under given weights (for the k3 test).
 */
function MLRFieldMapSolveWithWeights( list, filters, weights )
{
   const F = filters.length;
   const p = 2*F + 1;
   const n = list.length;
   const columns = [];
   for ( let k = 0; k < p; ++k )
      columns.push( new Float64Array( 2*n ) );
   const y = new Float64Array( 2*n );
   for ( let i = 0; i < n; ++i )
   {
      const m = list[i];
      const f = filters.indexOf( m.filter );
      columns[2*f][2*i] = 1;
      columns[2*f + 1][2*i + 1] = 1;
      columns[2*F][2*i] = m.q.x;
      columns[2*F][2*i + 1] = m.q.y;
      y[2*i] = m.d.x;
      y[2*i + 1] = m.d.y;
   }
   const fit = MLRSolveWeightedLeastSquares( columns, y, weights, { ridge: 1e-12 } );
   let rss = 0;
   for ( let e = 0; e < 2*n; ++e )
   {
      let v = y[e];
      for ( let k = 0; k < p; ++k )
         v -= fit.x[k]*columns[k][e];
      rss += weights[e]*v*v;
   }
   return { x: fit.x, rss };
}

/*
 * The predicted offset cp - x* of a source at (x, y) through filter for a
 * lattice of plate constant K (default K0), or null when the map has nothing
 * for that filter (tier 0, or a filter it has not seen).
 */
function MLRFieldMapPredict( map, x, y, filter, K )
{
   if ( map === null || map === undefined || map.tier === 0 )
      return null;
   const f = (K > 0 && map.K0 > 0) ? K/map.K0 : 1;
   if ( map.tier === 1 )
   {
      const o = map.patternOffsets[filter];
      return (o !== undefined) ? { x: o.x*f, y: o.y*f } : null;
   }
   const t = map.tilts[filter];
   if ( t === undefined || map.sensorCentre === null )
      return null;
   const qx = x - map.sensorCentre.x;
   const qy = y - map.sensorCentre.y;
   const g = map.k1 + map.k3*(qx*qx + qy*qy);
   return { x: (t.x + g*qx)*f, y: (t.y + g*qy)*f };
}

/*
 * The source x* whose pattern centre is (cx, cy): x* + delta( x* - c0 ) =
 * cp, by fixed-point iteration (|k1| << 1). null when the map cannot
 * predict for the filter.
 */
function MLRFieldMapSource( map, cx, cy, filter, K )
{
   let x = cx;
   let y = cy;
   for ( let it = 0; it < 20; ++it )
   {
      const d = MLRFieldMapPredict( map, x, y, filter, K );
      if ( d === null )
         return null;
      const nx = cx - d.x;
      const ny = cy - d.y;
      const moved = Math.hypot( nx - x, ny - y );
      x = nx;
      y = ny;
      if ( moved < 1e-6 )
         break;
   }
   return { x, y };
}

/*
 * A 1-2-5 number at or below v (> 0).
 */
function MLRFieldMapNiceFloor( v )
{
   const e = Math.pow( 10, Math.floor( Math.log10( v ) ) );
   const m = v/e;
   return ((m >= 5) ? 5 : ((m >= 2) ? 2 : 1))*e;
}

/*
 * Data of the distortion-grid output (design 7.10), as polylines in image
 * coordinates, for the adapter to draw (M8).
 *
 * options: width, height (the image; required), filter (the tilt drawn;
 *          default the map's first), sources ([ { x, y } ] drawn as
 *          crosses; default the measurements' positions), lines (8 across
 *          the long side), samples (33 per line).
 * Returns { bitmap: { width, height, scale } (long side 2048 px),
 *           reference: [ polyline ], displaced: [ polyline ] (empty below
 *           tier 2), arrows: [ { from: { x, y }, to: { x, y } } ] (measured
 *           offsets, exaggerated), tilt: { from, to } | null, crosses:
 *           [ { x, y } ], centre: { x, y } | null (where the fitted offset
 *           vanishes, when inside three frames), exaggeration, caption:
 *           [ line ] }, a polyline being [ { x, y } ].
 */
function MLRFieldMapGrid( map, measurements, options )
{
   const W = MLROption( options, "width", 0 );
   const H = MLROption( options, "height", 0 );
   if ( !(W > 0) || !(H > 0) )
      throw new Error( "MLRFieldMapGrid(): options.width and options.height are required" );
   const nLines = MLROption( options, "lines", MLR_FIELD_GRID_LINES );
   const samples = MLROption( options, "samples", MLR_FIELD_GRID_SAMPLES );
   const filter = MLROption( options, "filter", (map.filters.length > 0) ? map.filters[0] : "" );
   const longSide = Math.max( W, H );
   const step = longSide/nLines;
   const c0 = (map.sensorCentre !== null) ? map.sensorCentre : { x: (W - 1)/2, y: (H - 1)/2 };
   function Field( x, y )
   {
      if ( map.tier < 2 )
         return { x: 0, y: 0 };
      const qx = x - c0.x;
      const qy = y - c0.y;
      const g = map.k1 + map.k3*(qx*qx + qy*qy);
      return { x: g*qx, y: g*qy };
   }
   // the lines of the reference grid
   const lines = [];
   for ( let x = 0; x <= W - 1 + 1e-9; x += step )
   {
      const line = [];
      for ( let k = 0; k < samples; ++k )
         line.push( { x, y: (H - 1)*k/(samples - 1) } );
      lines.push( line );
   }
   for ( let y = 0; y <= H - 1 + 1e-9; y += step )
   {
      const line = [];
      for ( let k = 0; k < samples; ++k )
         line.push( { x: (W - 1)*k/(samples - 1), y } );
      lines.push( line );
   }
   // the exaggeration: the largest field displacement (or, below tier 2,
   // the largest measured offset) shown at 4 % of the long side
   let largest = 0;
   for ( const line of lines )
      for ( const p of line )
      {
         const d = Field( p.x, p.y );
         largest = Math.max( largest, Math.hypot( d.x, d.y ) );
      }
   let arrowLargest = 0;
   for ( const m of measurements )
      arrowLargest = Math.max( arrowLargest, Math.hypot( m.delta.x, m.delta.y ) );
   const basis = (largest > 0) ? largest : arrowLargest;
   const exaggeration = (basis > 0) ? Math.max( 1, MLRFieldMapNiceFloor( MLR_FIELD_EXAGGERATION*longSide/basis ) ) : 1;
   const displaced = [];
   if ( map.tier >= 2 )
      for ( const line of lines )
         displaced.push( line.map( p =>
         {
            const d = Field( p.x, p.y );
            return { x: p.x + exaggeration*d.x, y: p.y + exaggeration*d.y };
         } ) );
   const arrows = measurements.map( m => ( { from: { x: m.x, y: m.y },
                                             to: { x: m.x + exaggeration*m.delta.x, y: m.y + exaggeration*m.delta.y } } ) );
   let tilt = null;
   const t = (map.tier >= 2) ? map.tilts[filter] : map.patternOffsets[filter];
   if ( t !== undefined )
      tilt = { from: { x: c0.x, y: c0.y }, to: { x: c0.x + exaggeration*t.x, y: c0.y + exaggeration*t.y } };
   let centre = null;
   if ( map.tier >= 2 && t !== undefined && Math.abs( map.k1 ) > 0 )
   {
      const cx = c0.x - t.x/map.k1;
      const cy = c0.y - t.y/map.k1;
      if ( Math.abs( cx - c0.x ) <= 1.5*3*W && Math.abs( cy - c0.y ) <= 1.5*3*H )
         centre = { x: cx, y: cy };
   }
   const sources = MLROption( options, "sources", null );
   const crosses = (sources !== null) ? sources.map( s => ( { x: s.x, y: s.y } ) ) :
                   measurements.map( m => ( { x: m.x, y: m.y } ) );
   const caption = [ "Pattern-offset (telecentricity) map. Not image distortion." ];
   if ( map.tier <= 1 )
      caption.push( "Positions: " + map.count + " - too few positions for a model." );
   else
   {
      caption.push( "Positions: " + map.count + ", " + map.label + ", RMS residual " + map.rms.toFixed( 2 ) + " px." );
      caption.push( "k1 " + map.k1.toExponential( 3 ) + (map.k3Kept ? ", k3 " + map.k3.toExponential( 3 ) + " px^-2" : "") +
                    (t !== undefined ? ", tilt (" + t.x.toFixed( 1 ) + ", " + t.y.toFixed( 1 ) + ") px" : "") + "." );
   }
   caption.push( "Displacements exaggerated x" + exaggeration + "." );
   const scale = MLR_FIELD_GRID_LONG_SIDE/longSide;
   return {
      bitmap: { width: Math.round( W*scale ), height: Math.round( H*scale ), scale },
      reference: lines, displaced, arrows, tilt, crosses, centre, exaggeration, caption
   };
}

#endif   // __MLRFieldMap_js

// ----------------------------------------------------------------------------
// EOF MLRFieldMap.js - Released 2026-12-29
