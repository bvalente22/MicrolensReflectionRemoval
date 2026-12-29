// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRVaneLines.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.23
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Vane lines per reflection (milestone M10f; design 7.24, D81 to D88; R23).
 *
 * The vane shadow drawn by M10d is one two-ramp shape through the centre of
 * every disc. On a real master the shadow has Fresnel fringes, and in each
 * disc each arm (a half line from the disc's centre) lies a little to one
 * side of that line. This module measures both from the cells of the
 * interior stage, with no rendering of its own: MLRFitInterior() hands it,
 * per disc, the usable cells' pupil coordinates (u, v), the data D (the
 * stage's target less the lattice's other discs) and the model M0 without
 * vane shadows. In order (design 7.24, "Order and gates"):
 *
 *  1. offsets with the family (M10d's shadow), every measured arm;
 *  2. the Fresnel profile ( u0, wF, b ) at those offsets;
 *  3. offsets with the profile; 4. the profile again;
 *  5. the profile's gate: each disc left out of the profile's fit in turn,
 *     kept when it lowers that disc's residual to 0.90 of the family's;
 *  6. offsets a last time with the profile kept, and their even and odd
 *     halves;
 *  7. the offsets' gate per arm (R18's form); an arm that fails on F alone
 *     is drawn sharp at its offset (near its centre line), one that cannot
 *     be placed with the table blurred by the placed offsets' rms.
 *
 * Fewer than six measured arms, or the family kept with no arm placed:
 * nothing changes. The templates are then fitted once more with the lines
 * drawn, and kept only when the vane zone's residual does not rise
 * (MLRFitInterior()).
 */

#ifndef __MLRVaneLines_js
#define __MLRVaneLines_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"

#define MLR_VANE_LINES_ZONE          0.17     // radii either side of a line: the arm's table
#define MLR_VANE_LINES_CORE          0.085    // radii: the strip fitted
#define MLR_VANE_LINES_BESIDE        0.09     // radii: the level beside it from here to the zone's end
#define MLR_VANE_LINES_BIN           0.004    // radii: the bin across the line (at least half a cell)
#define MLR_VANE_LINES_SLICES        6        // slices of equal length along an arm
#define MLR_VANE_LINES_SLICE_FILL    0.6      // a slice is used when 60 % of the bins of each zone hold a cell
#define MLR_VANE_LINES_RHO_IN        0.06     // the cells from eps + 0.06 ...
#define MLR_VANE_LINES_RHO_OUT       0.94     // ... to 0.94 radii
#define MLR_VANE_LINES_SCAN_STEP     0.002    // radii: the offset scan's step
#define MLR_VANE_LINES_RANGE         0.05     // vaneOffsetRange
#define MLR_VANE_LINES_MAX           0.045    // vaneOffsetMax
#define MLR_VANE_LINES_AGREE         0.006    // vaneOffsetAgree: even and odd slices
#define MLR_VANE_LINES_MIN_ARMS      6        // vaneOffsetMinArms
#define MLR_VANE_LINES_MIN_F         9        // F >= max( 9, 3 x null F )
#define MLR_VANE_LINES_NULL_FACTOR   3
#define MLR_VANE_LINES_GATE          0.10     // vaneProfileGate
#define MLR_VANE_LINES_GATE_DISCS    3        // discs with a measured arm for the gate
#define MLR_VANE_LINES_FIT_EVALS     150      // the profile's fit
#define MLR_VANE_LINES_GATE_EVALS    60       // ... and each leave-one-out fit
#define MLR_VANE_LINES_WF_SPAN       0.25     // wF within +/- 25 % of the seed

var MLR_VANE_LINES_U0 = [ 0.03, 2 ];          // u0's bounds
var MLR_VANE_LINES_WF_FREE = [ 0.015, 0.09 ]; // wF's bounds without a seed, radii
var MLR_VANE_LINES_BLUR = [ 0, 0.04 ];        // b's bounds, radii

/*
 * The arm tables (design 7.24, "The arm tables"). discs: [ { key, u, v, D,
 * M (Float64Arrays over the disc's usable cells) } ]; vanes: the lattice's
 * ({ anglesDeg }); geom: { epsilon, cell (radii) }. Returns { h, half, nb,
 * arms: [ { disc, arm, line, slices: [ { n, D, M } ], used: [ slice ],
 * measured } ] }.
 */
function MLRVaneArmTables( discs, vanes, geom )
{
   const lines = vanes.anglesDeg.length;
   const nx = [];
   const ny = [];
   // D292: the arms are measured from the lattice's shifted lines
   const beside = MLRVaneOffsets( vanes );
   for ( let k = 0; k < lines; ++k )
   {
      const a = vanes.anglesDeg[k]*Math.PI/180;
      nx.push( -Math.sin( a ) );
      ny.push( Math.cos( a ) );
   }
   const h = Math.max( MLR_VANE_LINES_BIN, 0.5*geom.cell );
   const half = Math.ceil( MLR_VANE_LINES_ZONE/h );
   const nb = 2*half + 1;
   const eps = (geom.epsilon > 0) ? geom.epsilon : 0;
   const arms = [];
   for ( const d of discs )
   {
      // the cells of each arm: across, along, D, M
      const per = [];
      for ( let a = 0; a < 2*lines; ++a )
         per.push( [] );
      for ( let c = 0; c < d.u.length; ++c )
      {
         const u = d.u[c];
         const v = d.v[c];
         const rho = Math.sqrt( u*u + v*v );
         if ( rho < eps + MLR_VANE_LINES_RHO_IN || rho > MLR_VANE_LINES_RHO_OUT )
            continue;
         let line = -1;
         let near = 0;
         let t = 0;
         for ( let k = 0; k < lines; ++k )
         {
            const tk = u*nx[k] + v*ny[k] - beside[k];
            if ( Math.abs( tk ) <= MLR_VANE_LINES_ZONE )
            {
               ++near;
               line = k;
               t = tk;
            }
         }
         if ( near !== 1 )
            continue;
         const along = u*ny[line] - v*nx[line];
         per[(along >= 0) ? 2*line : 2*line + 1].push( [ t, Math.abs( along ), d.D[c], d.M[c] ] );
      }
      // the slices cut the annulus along the arm, as R23 cut them (an arm
      // that the frame or the registration's fill cuts has fewer used
      // slices, not thinner ones)
      const aMin = eps + MLR_VANE_LINES_RHO_IN;
      const aMax = MLR_VANE_LINES_RHO_OUT;
      for ( let arm = 0; arm < 2*lines; ++arm )
      {
         const cells = per[arm];
         if ( cells.length === 0 )
            continue;
         const slices = [];
         for ( let j = 0; j < MLR_VANE_LINES_SLICES; ++j )
            slices.push( { n: new Float64Array( nb ), D: new Float64Array( nb ), M: new Float64Array( nb ) } );
         const span = Math.max( aMax - aMin, 1e-12 );
         for ( const c of cells )
         {
            const j = Math.min( MLR_VANE_LINES_SLICES - 1, Math.max( 0, Math.floor( MLR_VANE_LINES_SLICES*(c[1] - aMin)/span ) ) );
            const b = Math.round( c[0]/h ) + half;
            if ( b < 0 || b >= nb )
               continue;
            const s = slices[j];
            s.n[b] += 1;
            s.D[b] += c[2];
            s.M[b] += c[3];
         }
         const used = [];
         for ( let j = 0; j < MLR_VANE_LINES_SLICES; ++j )
         {
            const s = slices[j];
            for ( let b = 0; b < nb; ++b )
               if ( s.n[b] > 0 )
               {
                  s.D[b] /= s.n[b];
                  s.M[b] /= s.n[b];
               }
            // each zone at least 60 % filled: the strip, and beside it on each side
            let ok = true;
            for ( const [ lo, hi ] of [ [ -MLR_VANE_LINES_CORE, MLR_VANE_LINES_CORE ],
                                        [ -MLR_VANE_LINES_ZONE, -MLR_VANE_LINES_BESIDE ],
                                        [ MLR_VANE_LINES_BESIDE, MLR_VANE_LINES_ZONE ] ] )
            {
               let all = 0;
               let filled = 0;
               for ( let b = 0; b < nb; ++b )
               {
                  const t = (b - half)*h;
                  if ( t < lo - 1e-12 || t > hi + 1e-12 )
                     continue;
                  ++all;
                  if ( s.n[b] > 0 )
                     ++filled;
               }
               if ( all === 0 || filled < MLR_VANE_LINES_SLICE_FILL*all )
                  ok = false;
            }
            if ( ok )
               used.push( j );
         }
         arms.push( { disc: d.key, arm, line: arm >> 1, slices, used, measured: used.length >= 2 } );
      }
   }
   return { h, half, nb, arms };
}

/*
 * chi^2 of an arm's strip (|t| <= 0.085) for the shadow P (a vane table)
 * moved by t0, over the given slices, each slice's level beside the strip
 * (0.09 <= |t| <= 0.17) taken out by a weighted line in t. { chi2, bins }.
 */
function MLRVaneArmChi2( tables, arm, slices, table, t0 )
{
   const h = tables.h;
   const half = tables.half;
   const nb = tables.nb;
   let chi2 = 0;
   let bins = 0;
   const P = t => MLRVaneTableAt( table, Math.abs( t ) );
   for ( const j of slices )
   {
      const s = arm.slices[j];
      let S0 = 0;
      let S1 = 0;
      let S2 = 0;
      let Sy = 0;
      let Sty = 0;
      for ( let b = 0; b < nb; ++b )
      {
         const w = s.n[b];
         if ( !(w > 0) )
            continue;
         const t = (b - half)*h;
         const at = Math.abs( t );
         if ( at < MLR_VANE_LINES_BESIDE - 1e-12 || at > MLR_VANE_LINES_ZONE + 1e-12 )
            continue;
         const r = s.D[b] - s.M[b]*P( t - t0 );
         S0 += w;
         S1 += w*t;
         S2 += w*t*t;
         Sy += w*r;
         Sty += w*t*r;
      }
      if ( !(S0 > 0) )
         continue;
      const det = S0*S2 - S1*S1;
      let c = Sy/S0;
      let e = 0;
      if ( det > 1e-18*S0*S0 )
      {
         c = (S2*Sy - S1*Sty)/det;
         e = (S0*Sty - S1*Sy)/det;
      }
      for ( let b = 0; b < nb; ++b )
      {
         const w = s.n[b];
         if ( !(w > 0) )
            continue;
         const t = (b - half)*h;
         if ( Math.abs( t ) > MLR_VANE_LINES_CORE + 1e-12 )
            continue;
         const r = s.D[b] - s.M[b]*P( t - t0 ) - (c + e*t);
         chi2 += w*r*r;
         ++bins;
      }
   }
   return { chi2, bins };
}

/*
 * The offset of one arm over the given slices for table (design 7.24, "The
 * offsets"): the scan over +/- range in steps of 0.002 radii, refined by a
 * parabola. { t0, sigma, chi2, bins } (sigma Infinity at the scan's end or
 * without curvature).
 */
function MLRVaneArmOffset( tables, arm, slices, table, range )
{
   const step = MLR_VANE_LINES_SCAN_STEP;
   const K = Math.round( range/step );
   const values = new Float64Array( 2*K + 1 );
   let best = 0;
   let bins = 0;
   for ( let k = -K; k <= K; ++k )
   {
      const r = MLRVaneArmChi2( tables, arm, slices, table, k*step );
      values[k + K] = r.chi2;
      bins = r.bins;
      if ( r.chi2 < values[best] )
         best = k + K;
   }
   const tk = (best - K)*step;
   if ( best === 0 || best === 2*K || bins < 3 )
      return { t0: tk, sigma: Infinity, chi2: values[best], bins };
   const cm = values[best - 1];
   const c0 = values[best];
   const cp = values[best + 1];
   const curv = cm + cp - 2*c0;
   if ( !(curv > 0) )
      return { t0: tk, sigma: Infinity, chi2: c0, bins };
   const shift = -step*(cp - cm)/(2*curv);
   const chi2 = Math.max( 0, c0 - (cp - cm)*(cp - cm)/(8*curv) );
   const second = curv/(step*step);
   const nu = Math.max( 1, bins - 1 );
   return { t0: tk + shift, sigma: Math.sqrt( 2*chi2/(nu*second) ), chi2, bins };
}

/*
 * The Fresnel table of a profile on the stage's grid.
 */
function MLRVaneLinesTable( p, cell )
{
   return MLRVaneTable( { u0: p[0], wF: p[1], blur: p[2] }, cell, 0, 0 );
}

/*
 * The profile ( u0, wF, b ) fitted on arms at their offsets (Nelder-Mead on
 * the sum of the arms' chi^2, the bounds held by clamping). Returns the
 * clamped parameters (Float64Array).
 */
function MLRVaneLinesFitProfile( tables, arms, offsets, start, bounds, cell, evaluations )
{
   const Clamp = p => Float64Array.from( [
      Math.min( bounds.u0[1], Math.max( bounds.u0[0], p[0] ) ),
      Math.min( bounds.wF[1], Math.max( bounds.wF[0], p[1] ) ),
      Math.min( bounds.b[1], Math.max( bounds.b[0], p[2] ) ) ] );
   const F = p =>
   {
      MLRHeartbeat( "interior" );
      const c = Clamp( p );
      const table = MLRVaneLinesTable( c, cell );
      let s = 0;
      for ( const a of arms )
         s += MLRVaneArmChi2( tables, a, a.used, table, offsets.get( a ) ).chi2;
      // outside the bounds: the clamped value plus a penalty, so the simplex returns
      let out = 0;
      for ( let k = 0; k < 3; ++k )
         out += Math.abs( p[k] - c[k] );
      return s*(1 + 10*out);
   };
   const r = MLRNelderMeadMinimize( F, Float64Array.from( start ), {
      maxEvaluations: evaluations, step: [ 0.1, 0.1*start[1], 0.004 ], fTolerance: 1e-12, xTolerance: 1e-6 } );
   return Clamp( r.x );
}

/*
 * The vane lines of one lattice (design 7.24, steps 1 to 8).
 *
 * discs: [ { key, u, v, D, M, shift: [ per line, radii ] } ] (shift: the
 * alignment's translation along each line's normal, added to a stored
 * offset; D292: offsets are measured from the lattice's shifted lines);
 * vanes: the lattice's fitted vanes; geom: { epsilon, cell (the
 * grid's cell in disc radii), ramp (the family's edge ramp in radii), wF0
 * (MLRFresnelScale()/discRadius, or NaN), radiusPx (for the report) }; options: vaneProfile ("auto";
 * "family"; "fresnel"), vaneOffsets (true), vaneProfileGate, vaneOffsetRange,
 * vaneOffsetMax, vaneOffsetAgree, vaneOffsetMinArms.
 * Returns { vaneLines (null: nothing changes), report }.
 */
function MLRFitVaneLines( discs, vanes, geom, options )
{
   const mode = MLROption( options, "vaneProfile", "auto" );
   const useOffsets = MLROption( options, "vaneOffsets", true ) !== false;
   const gate = MLROption( options, "vaneProfileGate", MLR_VANE_LINES_GATE );
   const range = MLROption( options, "vaneOffsetRange", MLR_VANE_LINES_RANGE );
   const maxOffset = MLROption( options, "vaneOffsetMax", MLR_VANE_LINES_MAX );
   const agree = MLROption( options, "vaneOffsetAgree", MLR_VANE_LINES_AGREE );
   const minArms = MLROption( options, "vaneOffsetMinArms", MLR_VANE_LINES_MIN_ARMS );
   const report = { arms: 0, measured: 0, placed: 0, near: 0, nullF: NaN, minPx: NaN, maxPx: NaN, rmsPx: NaN, xFresnel: NaN,
                    xFamily: NaN, gain: NaN, kept: false, profileKept: false, reason: "", perArm: [], u0: NaN, wF: NaN,
                    blur: NaN, wFSeed: geom.wF0 };
   const tables = MLRVaneArmTables( discs, vanes, geom );
   const measured = tables.arms.filter( a => a.measured );
   report.arms = tables.arms.length;
   report.measured = measured.length;
   if ( measured.length < minArms )
   {
      report.reason = "fewer than " + minArms + " arms can be measured (" + measured.length + ")";
      return { vaneLines: null, report };
   }
   const family = MLRVaneFamilyTable( vanes, geom.ramp );
   const Offsets = ( table, slicesOf ) =>
   {
      const m = new Map();
      for ( const a of measured )
      {
         MLRHeartbeat( "interior" );
         m.set( a, useOffsets ? MLRVaneArmOffset( tables, a, slicesOf( a ), table, range ) : { t0: 0, sigma: Infinity, chi2: 0, bins: 0 } );
      }
      return m;
   };
   const T0 = m =>
   {
      const t = new Map();
      for ( const [ a, r ] of m )
         t.set( a, r.t0 );
      return t;
   };
   const seeded = geom.wF0 > 0;
   const bounds = { u0: MLR_VANE_LINES_U0,
                    wF: seeded ? [ (1 - MLR_VANE_LINES_WF_SPAN)*geom.wF0, (1 + MLR_VANE_LINES_WF_SPAN)*geom.wF0 ] : MLR_VANE_LINES_WF_FREE,
                    b: MLR_VANE_LINES_BLUR };
   const start = [ 0.3, seeded ? geom.wF0 : 0.045, 0.01 ];
   // 1. offsets with the family
   let off = Offsets( family, a => a.used );
   let profile = null;
   let table = family;
   if ( mode !== "family" )
   {
      // 2. to 4.: the profile, the offsets with it, the profile again
      let p = MLRVaneLinesFitProfile( tables, measured, T0( off ), start, bounds, geom.cell, MLR_VANE_LINES_FIT_EVALS );
      off = Offsets( MLRVaneLinesTable( p, geom.cell ), a => a.used );
      p = MLRVaneLinesFitProfile( tables, measured, T0( off ), p, bounds, geom.cell, MLR_VANE_LINES_FIT_EVALS );
      report.u0 = p[0];
      report.wF = p[1];
      report.blur = p[2];
      // 5. the profile's gate: each disc left out of the profile's fit
      let keep = mode === "fresnel";
      if ( mode === "auto" )
      {
         const keys = Array.from( new Set( measured.map( a => a.disc ) ) );
         let xF = 0;
         let xG = 0;
         const t0 = T0( off );
         for ( const key of keys )
         {
            const own = measured.filter( a => a.disc === key );
            const rest = measured.filter( a => a.disc !== key );
            const q = MLRVaneLinesFitProfile( tables, rest, t0, p, bounds, geom.cell, MLR_VANE_LINES_GATE_EVALS );
            const tq = MLRVaneLinesTable( q, geom.cell );
            for ( const a of own )
            {
               xF += MLRVaneArmChi2( tables, a, a.used, tq, t0.get( a ) ).chi2;
               xG += MLRVaneArmChi2( tables, a, a.used, family, t0.get( a ) ).chi2;
            }
         }
         report.xFresnel = xF;
         report.xFamily = xG;
         report.gain = (xG > 0) ? 1 - xF/xG : NaN;
         keep = keys.length >= MLR_VANE_LINES_GATE_DISCS && xF <= (1 - gate)*xG;
      }
      if ( keep )
      {
         profile = { kind: "fresnel", u0: p[0], wF: p[1], blur: p[2], wFSeed: seeded ? geom.wF0 : NaN };
         table = MLRVaneLinesTable( p, geom.cell );
      }
   }
   report.profileKept = profile !== null;
   // 6. the offsets a last time, with the even and odd halves of the slices
   off = Offsets( table, a => a.used );
   const even = Offsets( table, a => a.used.filter( ( s, k ) => k%2 === 0 ) );
   const odd = Offsets( table, a => a.used.filter( ( s, k ) => k%2 === 1 ) );
   // 7. the offsets' gate
   const ratios = [];
   for ( const a of measured )
   {
      const e = even.get( a );
      const o = odd.get( a );
      const v = e.sigma*e.sigma + o.sigma*o.sigma;
      if ( Number.isFinite( v ) && v > 0 )
         ratios.push( (e.t0 - o.t0)*(e.t0 - o.t0)/v );
   }
   ratios.sort( ( x, y ) => x - y );
   const nullF = (ratios.length > 0) ? ratios[Math.floor( (ratios.length - 1)/2 )] : Infinity;
   report.nullF = nullF;
   const limit = Math.max( MLR_VANE_LINES_MIN_F, MLR_VANE_LINES_NULL_FACTOR*nullF );
   const offsets = {};
   const placed = {};
   for ( const d of discs )
   {
      offsets[d.key] = new Array( 2*vanes.anglesDeg.length ).fill( 0 );
      placed[d.key] = new Array( 2*vanes.anglesDeg.length ).fill( false );
   }
   const kept = [];
   for ( const a of measured )
   {
      const r = off.get( a );
      const e = even.get( a );
      const o = odd.get( a );
      const F = (r.sigma > 0 && Number.isFinite( r.sigma )) ? (r.t0/r.sigma)*(r.t0/r.sigma) : 0;
      let why = "";
      if ( !useOffsets )
         why = "offsets off";
      else if ( !(F >= limit) )
         why = "F " + F.toFixed( 1 ) + " < " + limit.toFixed( 1 );
      else if ( !(Math.abs( e.t0 - o.t0 ) <= agree) )
         why = "halves differ by " + Math.abs( e.t0 - o.t0 ).toFixed( 4 );
      else if ( !(Math.abs( r.t0 ) <= maxOffset) )
         why = "offset " + r.t0.toFixed( 4 ) + " beyond " + maxOffset;
      const ok = why === "";
      // M10f as built (R23, second run): an arm that fails on F alone (a
      // finite error, its halves agree, within range) is measured to lie
      // near its centre line; it is drawn sharp at its offset, not with the
      // blurred table (on the H-alpha master six such arms kept their bright
      // lines blurred: flank 12.1 %, drawn sharp 10.1 %)
      const near = !ok && useOffsets && Number.isFinite( r.sigma ) && r.sigma > 0 && Math.abs( e.t0 - o.t0 ) <= agree &&
                   Math.abs( r.t0 ) <= maxOffset;
      report.perArm.push( { order: a.disc, arm: a.arm, t0: r.t0, sigma: r.sigma, t0e: e.t0, t0o: o.t0, F, slices: a.used.length,
                            placed: ok, near, why } );
      if ( !ok && !near )
         continue;
      const d = discs.find( q => q.key === a.disc );
      offsets[a.disc][a.arm] = r.t0 + ((d.shift !== undefined) ? d.shift[a.line] : 0);
      placed[a.disc][a.arm] = true;
      if ( ok )
         kept.push( r.t0 );
      else
         ++report.near;
   }
   report.placed = kept.length;
   if ( kept.length > 0 )
   {
      const R = (geom.radiusPx > 0) ? geom.radiusPx : 1;
      report.minPx = R*Math.min( ...kept );
      report.maxPx = R*Math.max( ...kept );
      report.rmsPx = R*Math.sqrt( kept.reduce( ( s, t ) => s + t*t, 0 )/kept.length );
   }
   // 8. nothing to change
   if ( profile === null && kept.length === 0 )
   {
      report.reason = "the shadows lie on the centre lines and the fitted profile does not gain";
      return { vaneLines: null, report };
   }
   const blurUnplaced = (profile !== null && kept.length > 0) ? Math.sqrt( kept.reduce( ( s, t ) => s + t*t, 0 )/kept.length ) : 0;
   return { vaneLines: { profile, offsets, placed, blurUnplaced, report }, report };
}

#endif   // __MLRVaneLines_js

// ----------------------------------------------------------------------------
// EOF MLRVaneLines.js - Released 2026-12-29
// ----------------------------------------------------------------------------
