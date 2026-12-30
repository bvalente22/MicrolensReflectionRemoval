// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRVanes.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.33
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The support-vane shadows found in the reflections themselves (milestone
 * M10d, design 7.6 step 3a, D45; R19). Each lattice disc is an image of the
 * telescope pupil, so a spider's vanes cross every disc as thin dark lines
 * through its centre, at the same angles in every disc. When no telescope
 * profile gives the angles, they are searched here:
 *
 *    P_d( a, t )   per disc d, the sums of M^2, M D and D^2 over its cells
 *                  on the side of arm angle a (a half line from the pupil
 *                  centre, 0 to 360 degrees, step 0.5), binned by
 *                  t = rho sin( phi - a ), the distance from the arm's line
 *                  (pupil radii); D the disc's own light, M its plain model
 *    depth_d( a, t0 ) = < D/M > beside - < D/M > in the strip  (weights M^2)
 *    z_d( a )      the largest depth/sigma over the offsets t0 (free per
 *                  disc: a warped image, a wrong centre or a vane that
 *                  misses the centre move the shadow sideways)
 *    e_d( a )      each disc against its own null: its z over all the arm
 *                  angles, ( z_d - median )/( 1.4826 MAD ), clipped to +/- 6
 *                  (one disc, one vote: a spike or a trail crosses one disc
 *                  with a z in the hundreds)
 *    z( a )        the discs combined, weighted by what a unit shadow gives
 *                  them, against the curve over all angles (its own null)
 *
 * An arm is a local maximum of z( a ) at 3.5 or more seen in three discs; a
 * line two opposite arms (within 4 degrees) together at 7; at most two
 * lines, the strongest first, no two within 4 degrees of each other (D430).
 * Pure core code; nothing is drawn.
 *
 * M11j (design 7.30, D155): the option few, for a marked pattern with few
 * reflections in view. Two discs are searched where three are needed today;
 * with at most MLR_VANE_FEW_DISCS searched and fewer than two lines found,
 * an arm seen in two discs counts, a line (few) is one such arm or two
 * opposite ones, and a cross is two lines (few) at right angles (within
 * MLR_VANE_CROSS_TOLERANCE), or today's one line and a line (few) across
 * it. The cross is returned as seeds (few.cross); the vane rule settles and
 * gates it (MLRLatticeVaneRule()). Without the option nothing of it runs.
 *
 * D292 (design 7.39, owner 2026-12-24): MLRFindVanesBeside() looks for
 * shadows that pass beside the middle by the same distance in every disc;
 * the vane rule runs it where the search above ends with no shadows.
 */

#ifndef __MLRVanes_js
#define __MLRVanes_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"
#include "MLRRenderer.js"

#define MLR_VANE_STEP             0.5     // arm angle step, degrees
#define MLR_VANE_DT               0.005   // profile bin, pupil radii (at least 0.75 cell)
#define MLR_VANE_TMAX             0.25    // profile reach either side of an arm
#define MLR_VANE_STRIP            0.02    // strip half width (at least 1.5 cells)
#define MLR_VANE_GUARD            0.05    // beside: from the guard ...
#define MLR_VANE_SIDE             0.14    // ... to the side
#define MLR_VANE_OFFSET           0.06    // the strip's offset t0, free within +/- this
#define MLR_VANE_MARGIN           0.06    // cells from eps + margin to 1 - margin
#define MLR_VANE_MIN_CELLS        12      // cells in a strip
#define MLR_VANE_MIN_DISC_CELLS   150     // cells of a disc
#define MLR_VANE_ARM_Z            3.5
#define MLR_VANE_LINE_Z           7
#define MLR_VANE_MIN_DISCS        3       // an arm seen (e_d >= 2) in three discs
#define MLR_VANE_DISC_Z           2
#define MLR_VANE_DISC_CAP         6
#define MLR_VANE_OPPOSITE         4       // degrees
#define MLR_VANE_DEPTH_MIN        0.10
#define MLR_VANE_DEPTH_MAX        1.3
#define MLR_VANE_MAX_LINES        2
#define MLR_VANE_RUN              30      // an arm's angle: the centroid of z over its run above half the peak, to +/- 30 degrees
// M11j (design 7.30, D155): the search with few discs (option few)
#define MLR_VANE_FEW_DISCS        6       // the few rule applies when at most six discs were searched
#define MLR_VANE_FEW_MIN_DISCS    2       // an arm seen in two discs; two discs searched
#define MLR_VANE_CROSS_TOLERANCE  6       // two lines 90 +/- 6 degrees apart make a cross
// D292 (design 7.39): the lines beside the middle, radii unless stated
#define MLR_VANE_BESIDE_STEP      1.5     // line angle step, degrees
#define MLR_VANE_BESIDE_OFFSET    0.0125  // step of the distance from the middle (at least 0.6 cell)
#define MLR_VANE_BESIDE_MAX       0.125   // ... up to this
#define MLR_VANE_BESIDE_HALF      0.022   // strip half width (at least a cell)
#define MLR_VANE_BESIDE_GAP       0.018   // between the strip and its sides
#define MLR_VANE_BESIDE_SIDE      0.15    // the sides reach this far from the line
#define MLR_VANE_BESIDE_STRIP_CELLS 10
#define MLR_VANE_BESIDE_CLIP      4       // robust sigmas: a disc's cells, and one disc's vote
#define MLR_VANE_BESIDE_TURN      2.6     // degrees about a profile's angle
#define MLR_VANE_BESIDE_RIGHT     3.1     // degrees about a right angle
#define MLR_VANE_BESIDE_APART     30      // a profile's two lines at least this far apart, degrees
#define MLR_VANE_BESIDE_KNOWN_Z   5.5     // the cross at a profile's angles
#define MLR_VANE_BESIDE_Z         6       // ... and at any angle, with at least
#define MLR_VANE_BESIDE_DISCS     8       // this many discs
#define MLR_VANE_BESIDE_LINE_Z    2.5     // each line
#define MLR_VANE_BESIDE_DEPTH     0.08

function MLRVaneFold( d )
{
   return ((d % 360) + 360) % 360;
}

function MLRVaneApart( a, b )
{
   return Math.abs( MLRVaneFold( a - b + 180 ) - 180 );
}

/*
 * M11j: the angle between two lines (degrees, any range), 0 to 90.
 */
function MLRVaneLineApart( a, b )
{
   const d = (((a - b) % 180) + 180) % 180;
   return Math.min( d, 180 - d );
}

/*
 * The discs of a lattice as the search reads them: per order with a class
 * amplitude above 0, its cells (renderer capture, the plain disc) with the
 * pupil radius rho, the image azimuth phi (degrees), the model M = A x the
 * disc and D = M + r (r: the residual of the vane-free solve).
 *
 * tile: the grid's tile; star, geometry: the renderer's (no vanes, no
 * interior); classes: [ { orders } ]; amplitudes: per class; usable( q ):
 * true for a cell the search may use. Returns [ { label, m, n, eps, cells:
 * { rho, phi, M, D } } ].
 */
function MLRVaneDiscs( tile, star, geometry, classes, amplitudes, r, usable, buf )
{
   const g = Object.assign( {}, geometry, { vanes: null, interior: null, align: null } );
   const discs = [];
   for ( let c = 0; c < classes.length; ++c )
   {
      const A = amplitudes[c];
      if ( !(A > 0) )
         continue;
      for ( const [ m, n ] of classes[c].orders )
      {
         const cells = MLRRenderOrderCells( tile, star, g, m, n, buf );
         if ( cells.q.length === 0 )
            continue;
         const u = MLROrderDirection( m, n, 1, 0, 0, g.phi );
         const len = Math.hypot( u.a, u.b );
         const dx = (len > 0) ? u.a/len : 1;
         const dy = (len > 0) ? u.b/len : 0;
         const rho = [];
         const phi = [];
         const M = [];
         const D = [];
         for ( let t = 0; t < cells.q.length; ++t )
         {
            const q = cells.q[t];
            if ( !usable( q ) )
               continue;
            const ci = cells.ct[t]*dx - cells.st[t]*dy;
            const si = cells.st[t]*dx + cells.ct[t]*dy;
            const model = A*cells.E[t];
            rho.push( cells.rho[t] );
            phi.push( Math.atan2( si, ci )*180/Math.PI );
            M.push( model );
            D.push( model + r[q] );
         }
         discs.push( { label: "(" + m + "," + n + ")", m, n, eps: (g.epsilon > 0) ? g.epsilon : 0,
                       cells: { rho, phi, M, D } } );
      }
   }
   return discs;
}

/*
 * The cross profiles of one disc over all arm angles.
 */
function MLRVaneSinogram( disc, o )
{
   const na = Math.round( 360/o.step );
   const nt = 2*Math.round( o.tMax/o.dt ) + 1;
   const half = (nt - 1)/2;
   const MM = new Float64Array( na*nt );
   const MD = new Float64Array( na*nt );
   const DD = new Float64Array( na*nt );
   const N = new Float64Array( na*nt );
   const cs = disc.cells;
   const lo = (disc.eps > 0) ? disc.eps + o.margin : 0.15;
   const hi = 1 - o.margin;
   let used = 0;
   for ( let t = 0; t < cs.rho.length; ++t )
   {
      const rho = cs.rho[t];
      const M = cs.M[t];
      if ( !(M > 0) || rho < lo || rho > hi )
         continue;
      ++used;
      const D = cs.D[t];
      const phi = cs.phi[t];
      const reach = Math.asin( Math.min( 1, o.tMax/rho ) )*180/Math.PI;
      const k0 = Math.ceil( (phi - reach)/o.step );
      const k1 = Math.floor( (phi + reach)/o.step );
      for ( let k = k0; k <= k1; ++k )
      {
         const d = rho*Math.sin( (phi - k*o.step)*Math.PI/180 );
         const b = Math.round( d/o.dt ) + half;
         if ( b < 0 || b >= nt )
            continue;
         const at = (((k % na) + na) % na)*nt + b;
         MM[at] += M*M;
         MD[at] += M*D;
         DD[at] += D*D;
         N[at] += 1;
      }
   }
   return { na, nt, half, MM, MD, DD, N, used };
}

/*
 * The strip statistic of one profile (arm index a) at offset bin tb:
 * { depth, variance } or null.
 */
function MLRVaneStrip( sg, a, tb, o )
{
   const row = a*sg.nt;
   const ws = Math.max( 0, Math.round( o.strip/o.dt - 0.5 ) );
   const g = Math.round( o.guard/o.dt );
   const sd = Math.round( o.side/o.dt );
   let sMM = 0;
   let sMD = 0;
   let nS = 0;
   let bMM = 0;
   let bMD = 0;
   let bDD = 0;
   let nB = 0;
   for ( let k = -sd; k <= sd; ++k )
   {
      const b = tb + k;
      if ( b < 0 || b >= sg.nt )
         continue;
      const ak = Math.abs( k );
      if ( ak <= ws )
      {
         sMM += sg.MM[row + b];
         sMD += sg.MD[row + b];
         nS += sg.N[row + b];
      }
      else if ( ak > g )
      {
         bMM += sg.MM[row + b];
         bMD += sg.MD[row + b];
         bDD += sg.DD[row + b];
         nB += sg.N[row + b];
      }
   }
   if ( nS < o.minCells || nB < 3*o.minCells || !(sMM > 0) || !(bMM > 0) )
      return null;
   const beside = bMD/bMM;
   const strip = sMD/sMM;
   const s2 = Math.max( 0, bDD - beside*beside*bMM )/Math.max( 1, nB - 1 );
   const variance = s2*(1/sMM + 1/bMM);
   return (variance > 0) ? { depth: beside - strip, variance } : null;
}

/*
 * The search (design 7.6 step 3a). discs: MLRVaneDiscs(); cellRadii: one
 * grid cell in disc radii (the bins and the strip are never finer).
 * Returns { lines: [ { deg (0 to 180), z, depth } ] (the strongest first, at
 * most two), triple ([ arms ] of a three-vane spider, or null), arms,
 * anglesDeg (of the lines), zMax, discs (used), reason }. M11j: with the
 * option few (false) also few (MLRVaneFewRule()); two discs are then
 * searched where today's answer is "too few discs to search (2)".
 */
function MLRFindVanes( discs, cellRadii, options )
{
   const few = MLROption( options, "few", false ) === true;
   const o = {
      step: MLROption( options, "step", MLR_VANE_STEP ), dt: MLR_VANE_DT, tMax: MLR_VANE_TMAX, strip: MLR_VANE_STRIP,
      guard: MLR_VANE_GUARD, side: MLR_VANE_SIDE, offsetMax: MLR_VANE_OFFSET, margin: MLR_VANE_MARGIN,
      minCells: MLR_VANE_MIN_CELLS, minDiscCells: MLR_VANE_MIN_DISC_CELLS };
   // bins never finer than 3/4 of a cell (finer ones alias with the grid),
   // the strip never narrower than a cell and a half
   if ( cellRadii > 0 )
   {
      o.dt = Math.max( o.dt, 0.75*cellRadii );
      o.strip = Math.max( o.strip, 1.5*cellRadii );
      o.guard = Math.max( o.guard, o.strip + 2*o.dt );
   }
   const out = { lines: [], triple: null, arms: [], anglesDeg: [], zMax: 0, discs: 0, reason: "" };
   const grams = [];
   for ( const disc of discs )
   {
      const sg = MLRVaneSinogram( disc, o );
      if ( sg.used >= o.minDiscCells )
         grams.push( sg );
   }
   out.discs = grams.length;
   if ( grams.length < (few ? MLR_VANE_FEW_MIN_DISCS : MLR_VANE_MIN_DISCS) )
   {
      out.reason = "too few discs to search (" + grams.length + ")";
      if ( few )
         out.few = MLRVaneFewRule( out, [], null );
      return out;
   }
   const na = Math.round( 360/o.step );
   const no = Math.round( o.offsetMax/o.dt );
   // per disc and arm angle: the best strip over the offsets
   const Z = [];
   const DEP = [];
   for ( const sg of grams )
   {
      MLRHeartbeat( "vanes" );
      const z = new Float64Array( na ).fill( NaN );
      const dep = new Float64Array( na ).fill( NaN );
      for ( let a = 0; a < na; ++a )
      {
         let bestZ = -Infinity;
         let best = null;
         for ( let k = -no; k <= no; ++k )
         {
            const st = MLRVaneStrip( sg, a, sg.half + k, o );
            if ( st === null )
               continue;
            const zz = st.depth/Math.sqrt( st.variance );
            if ( zz > bestZ )
            {
               bestZ = zz;
               best = st;
            }
         }
         if ( best !== null )
         {
            z[a] = bestZ;
            dep[a] = best.depth;
         }
      }
      Z.push( z );
      DEP.push( dep );
   }
   // each disc against its own null, weighted by what a unit shadow gives it
   const S = [];
   const E = Z.map( ( z, d ) =>
   {
      const v = Array.from( z ).filter( x => x === x );
      if ( v.length < 10 )
      {
         S.push( 0 );
         return new Float64Array( na ).fill( NaN );
      }
      const m = MLRMedian( v );
      const sd = Math.max( 1e-12, 1.4826*MLRMedian( v.map( x => Math.abs( x - m ) ) ) );
      const inv = [];
      for ( let a = 0; a < na; ++a )
         if ( z[a] === z[a] && z[a] !== 0 && DEP[d][a] !== 0 && DEP[d][a] === DEP[d][a] )
            inv.push( Math.abs( z[a]/DEP[d][a] ) );
      S.push( (inv.length > 0) ? MLRMedian( inv )/sd : 0 );
      return Float64Array.from( z, x => (x === x) ? (x - m)/sd : NaN );
   } );
   const sMax = Math.max( 1e-12, ...S );
   const value = new Float64Array( na ).fill( NaN );
   const depth = new Float64Array( na ).fill( NaN );
   const seen = new Float64Array( na );
   for ( let a = 0; a < na; ++a )
   {
      let sum = 0;
      let sw2 = 0;
      let pos = 0;
      const ds = [];
      for ( let d = 0; d < E.length; ++d )
         if ( E[d][a] === E[d][a] )
         {
            const w = S[d]/sMax;
            sum += w*Math.max( -MLR_VANE_DISC_CAP, Math.min( MLR_VANE_DISC_CAP, E[d][a] ) );
            sw2 += w*w;
            if ( E[d][a] >= MLR_VANE_DISC_Z )
               ++pos;
            ds.push( DEP[d][a] );
         }
      if ( sw2 > 0 )
      {
         value[a] = sum/Math.sqrt( sw2 );
         seen[a] = pos;
         depth[a] = MLRMedian( ds );
      }
   }
   const valid = Array.from( value ).filter( v => v === v );
   if ( valid.length < 10 )
   {
      out.reason = "no usable profile";
      if ( few )
         out.few = MLRVaneFewRule( out, [], null );
      return out;
   }
   const med = MLRMedian( valid );
   const mad = Math.max( 1e-12, 1.4826*MLRMedian( valid.map( v => Math.abs( v - med ) ) ) );
   const dMed = MLRMedian( Array.from( depth ).filter( v => v === v ) );
   const z = Float64Array.from( value, v => (v === v) ? (v - med)/mad : NaN );
   // arms: local maxima within +/- 4 degrees, at the centroid of the run
   // above half the peak (a free offset and the clip make it a plateau)
   const win = Math.max( 1, Math.round( 4/o.step ) );
   const arms = [];
   for ( let b = 0; b < na; ++b )
   {
      const zb = z[b];
      if ( zb > out.zMax )
         out.zMax = zb;
      if ( !(zb >= MLR_VANE_ARM_Z) )
         continue;
      let top = true;
      for ( let k = -win; k <= win && top; ++k )
      {
         const v = z[((b + k) % na + na) % na];
         if ( k !== 0 && v === v && (v > zb || (v === zb && k < 0)) )
            top = false;
      }
      if ( !top )
         continue;
      // the whole run above half the peak: the per-disc clip makes a strong
      // arm a plateau many degrees wide, whose first bin is the maximum
      let m0 = 0;
      let m1 = 0;
      for ( const dir of [ -1, 1 ] )
         for ( let k = (dir < 0) ? -1 : 0; Math.abs( k ) <= Math.round( MLR_VANE_RUN/o.step ); k += dir )
         {
            const v = z[((b + k) % na + na) % na];
            if ( !(v >= 0.5*zb) )
               break;
            m0 += v;
            m1 += v*k;
         }
      arms.push( { deg: MLRVaneFold( (b + ((m0 > 0) ? m1/m0 : 0))*o.step ), z: zb, depth: depth[b] - dMed, seen: seen[b] } );
   }
   arms.sort( ( p, q ) => q.z - p.z );
   out.arms = arms;
   // lines: two opposite arms
   const good = a => a.seen >= MLR_VANE_MIN_DISCS;
   const taken = new Set();
   // M11j: the discs that show each line (for the few rule's sentence)
   const lineSeen = few ? new Map() : null;
   for ( let i = 0; i < arms.length; ++i )
   {
      if ( taken.has( i ) || !good( arms[i] ) )
         continue;
      let partner = -1;
      for ( let j = 0; j < arms.length; ++j )
         if ( j !== i && !taken.has( j ) && good( arms[j] ) && MLRVaneApart( arms[i].deg + 180, arms[j].deg ) <= MLR_VANE_OPPOSITE &&
              (partner < 0 || arms[j].z > arms[partner].z) )
            partner = j;
      if ( partner < 0 )
         continue;
      const a = arms[i];
      const b = arms[partner];
      const zl = Math.hypot( a.z, b.z );
      const dl = 0.5*(a.depth + b.depth);
      if ( !(zl >= MLR_VANE_LINE_Z) || dl < MLR_VANE_DEPTH_MIN || dl > MLR_VANE_DEPTH_MAX )
         continue;
      taken.add( i );
      taken.add( partner );
      const a0 = a.deg;
      let b0 = MLRVaneFold( b.deg + 180 );
      if ( b0 - a0 > 180 )
         b0 -= 360;
      if ( a0 - b0 > 180 )
         b0 += 360;
      const line = { deg: MLRVaneFold( 0.5*(a0 + b0) ) % 180, z: zl, depth: dl };
      // the same line again (D430): where the shadow lies at another angle in
      // some of the discs, an arm's plateau has two maxima farther apart than
      // the window, and both stand in the list, at the same centroid
      if ( out.lines.some( l => MLRVaneLineApart( l.deg, line.deg ) <= MLR_VANE_OPPOSITE ) )
         continue;
      out.lines.push( line );
      if ( lineSeen !== null )
         lineSeen.set( line, Math.min( a.seen, b.seen ) );
   }
   out.lines.sort( ( p, q ) => q.z - p.z );
   out.lines = out.lines.slice( 0, MLR_VANE_MAX_LINES );
   // a three-vane spider: three arms 120 degrees apart, none opposite
   const single = arms.filter( ( a, i ) => !taken.has( i ) && good( a ) && a.depth >= MLR_VANE_DEPTH_MIN && a.depth <= MLR_VANE_DEPTH_MAX );
   for ( const a of single )
   {
      const b = single.find( x => MLRVaneApart( x.deg, a.deg + 120 ) <= MLR_VANE_OPPOSITE );
      const c = single.find( x => MLRVaneApart( x.deg, a.deg + 240 ) <= MLR_VANE_OPPOSITE );
      if ( b !== undefined && c !== undefined && Math.hypot( a.z, b.z, c.z ) >= MLR_VANE_LINE_Z*Math.sqrt( 1.5 ) )
      {
         out.triple = [ a, b, c ];
         break;
      }
   }
   out.anglesDeg = out.lines.map( l => l.deg );
   if ( out.lines.length === 0 )
      out.reason = (out.triple !== null) ? "three vanes found (not drawn)" :
                   ((arms.length === 0) ? "no arm above z " + MLR_VANE_ARM_Z :
                    ((arms[0].z < MLR_VANE_LINE_Z) ? "strongest arm z " + arms[0].z.toFixed( 1 ) + " below " + MLR_VANE_LINE_Z :
                                                     "no opposite pair passes"));
   if ( few )
      out.few = MLRVaneFewRule( out, arms, lineSeen );
   return out;
}

/*
 * M11j (design 7.30, D155): the lines of the few rule from the arms of a
 * search: arms at MLR_VANE_ARM_Z or more seen in MLR_VANE_FEW_MIN_DISCS
 * discs with a depth within the bounds of a line; a line (few) is one arm,
 * or two opposite within MLR_VANE_OPPOSITE (their mean angle, z the root of
 * the squares). The strongest first: [ { deg (0 to 180), z, depth, arms
 * (1 or 2), seen (discs) } ].
 */
function MLRVaneFewLines( arms )
{
   const ok = arms.filter( a => a.z >= MLR_VANE_ARM_Z && a.seen >= MLR_VANE_FEW_MIN_DISCS &&
                                a.depth >= MLR_VANE_DEPTH_MIN && a.depth <= MLR_VANE_DEPTH_MAX );
   const taken = new Set();
   const lines = [];
   for ( let i = 0; i < ok.length; ++i )
   {
      if ( taken.has( i ) )
         continue;
      taken.add( i );
      const a = ok[i];
      let partner = -1;
      for ( let j = i + 1; j < ok.length; ++j )
         if ( !taken.has( j ) && MLRVaneApart( a.deg + 180, ok[j].deg ) <= MLR_VANE_OPPOSITE &&
              (partner < 0 || ok[j].z > ok[partner].z) )
            partner = j;
      if ( partner >= 0 )
      {
         taken.add( partner );
         const b = ok[partner];
         const a0 = a.deg;
         let b0 = MLRVaneFold( b.deg + 180 );
         if ( b0 - a0 > 180 )
            b0 -= 360;
         if ( a0 - b0 > 180 )
            b0 += 360;
         lines.push( { deg: MLRVaneFold( 0.5*(a0 + b0) ) % 180, z: Math.hypot( a.z, b.z ), depth: 0.5*(a.depth + b.depth),
                       arms: 2, seen: Math.min( a.seen, b.seen ) } );
      }
      else
         lines.push( { deg: MLRVaneFold( a.deg ) % 180, z: a.z, depth: a.depth, arms: 1, seen: a.seen } );
   }
   lines.sort( ( p, q ) => q.z - p.z );
   return lines;
}

/*
 * M11j (design 7.30, D155): the few rule on a search's result out (its
 * lines, triple and discs as computed today) and its arms; lineSeen: the
 * discs that show each of today's lines (a Map), or null. Returns { discs,
 * arms (seen in two discs or more), lines (few), cross ([ a, b ] degrees, or
 * null), crossLines ([ { deg, z, seen } ] x 2, or null), z (the cross's
 * lines together), completes (today's one line completed), code, how }.
 * code: "cross", "completed", "tooFew" (under two discs searched),
 * "noProfile" (no usable profile),
 * "tooMany" (more than MLR_VANE_FEW_DISCS), "twoLines" (today found two:
 * not reached), "triple" (today's three vanes stand), "noArm" (no arm in
 * two discs), "line" (one line, nothing across it), "notRight" (lines, none
 * at right angles).
 */
function MLRVaneFewRule( out, arms, lineSeen )
{
   const few = { discs: out.discs, arms: 0, lines: [], cross: null, crossLines: null, z: 0, completes: false, code: "", how: "" };
   if ( out.discs < MLR_VANE_FEW_MIN_DISCS || out.reason === "no usable profile" )
   {
      few.code = (out.discs < MLR_VANE_FEW_MIN_DISCS) ? "tooFew" : "noProfile";
      few.how = out.reason;
      return few;
   }
   if ( out.discs > MLR_VANE_FEW_DISCS )
   {
      few.code = "tooMany";
      few.how = out.discs + " discs searched (the rule for few reflections takes at most " + MLR_VANE_FEW_DISCS + ")";
      return few;
   }
   if ( out.lines.length >= 2 )
   {
      few.code = "twoLines";
      few.how = "two lines found as today";
      return few;
   }
   if ( out.triple !== null && out.lines.length === 0 )
   {
      few.code = "triple";
      few.how = out.reason;
      return few;
   }
   few.arms = arms.filter( a => a.seen >= MLR_VANE_FEW_MIN_DISCS ).length;
   const lines = MLRVaneFewLines( arms );
   few.lines = lines;
   if ( out.lines.length === 1 )
   {
      // today's one line: completed by a line (few) across it
      const t = out.lines[0];
      let pick = null;
      for ( const l of lines )
         if ( Math.abs( MLRVaneLineApart( l.deg, t.deg ) - 90 ) <= MLR_VANE_CROSS_TOLERANCE && (pick === null || l.z > pick.z) )
            pick = l;
      if ( pick === null )
      {
         few.code = "line";
         few.how = "today's line at " + t.deg.toFixed( 1 ) + " degrees has no line across it";
         return few;
      }
      const seen = (lineSeen !== null && lineSeen.has( t )) ? lineSeen.get( t ) : MLR_VANE_MIN_DISCS;
      few.cross = [ t.deg, pick.deg ];
      few.crossLines = [ { deg: t.deg, z: t.z, seen }, { deg: pick.deg, z: pick.z, seen: pick.seen } ];
      few.z = Math.hypot( t.z, pick.z );
      few.completes = true;
      few.code = "completed";
      few.how = "today's line at " + t.deg.toFixed( 1 ) + " and a line across it at " + pick.deg.toFixed( 1 ) + " (z " +
                pick.z.toFixed( 1 ) + ", seen in " + pick.seen + " discs)";
      return few;
   }
   let best = null;
   for ( let i = 0; i < lines.length; ++i )
      for ( let j = i + 1; j < lines.length; ++j )
      {
         const off = Math.abs( MLRVaneLineApart( lines[i].deg, lines[j].deg ) - 90 );
         const z = Math.hypot( lines[i].z, lines[j].z );
         if ( off <= MLR_VANE_CROSS_TOLERANCE && (best === null || z > best.z) )
            best = { i, j, z, off };
      }
   if ( best === null )
   {
      few.code = (lines.length === 0) ? "noArm" : ((lines.length === 1) ? "line" : "notRight");
      few.how = (lines.length === 0) ? "no arm seen in " + MLR_VANE_FEW_MIN_DISCS + " discs" :
                ((lines.length === 1) ? "one line at " + lines[0].deg.toFixed( 1 ) + " degrees, nothing across it" :
                                        lines.length + " lines, none 90 +/- " + MLR_VANE_CROSS_TOLERANCE + " degrees from another");
      return few;
   }
   const a = lines[best.i];
   const b = lines[best.j];
   few.cross = [ a.deg, b.deg ];
   few.crossLines = [ { deg: a.deg, z: a.z, seen: a.seen }, { deg: b.deg, z: b.z, seen: b.seen } ];
   few.z = best.z;
   few.code = "cross";
   few.how = "a cross: two lines " + (90 - best.off).toFixed( 1 ) + " degrees apart, together z " + best.z.toFixed( 1 );
   return few;
}

// ----------------------------------------------------------------------------
// D292 (design 7.39): shadows beside the middle of the discs
// ----------------------------------------------------------------------------

/*
 * The map of one disc: for every line angle a (0 to 180 degrees, step
 * MLR_VANE_BESIDE_STEP) and every distance p of the line from the disc's
 * middle (radii, along the normal ( -sin a, cos a )), how much darker the
 * strip along the whole line (both arms) is than its two sides, over its
 * error. The two sides count alike, each with its own mean, so a slope
 * across the line is no shadow. Cells whose D/M is beyond MLR_VANE_BESIDE_CLIP
 * robust sigmas (a star, a trail) are left out. Returns { z, depth (Float64Arrays,
 * angles x offsets, NaN where a side or the strip has too few cells) } or
 * null with fewer than MLR_VANE_MIN_DISC_CELLS cells.
 */
function MLRVaneBesideMap( disc, angles, offsets, o )
{
   const cs = disc.cells;
   const lo = ((disc.eps > 0) ? disc.eps : 0) + MLR_VANE_MARGIN;
   const hi = 1 - MLR_VANE_MARGIN;
   const at = [];
   const ratio = [];
   for ( let t = 0; t < cs.rho.length; ++t )
      if ( cs.M[t] > 0 && cs.rho[t] > lo && cs.rho[t] < hi )
      {
         at.push( t );
         ratio.push( cs.D[t]/cs.M[t] );
      }
   if ( at.length < MLR_VANE_MIN_DISC_CELLS )
      return null;
   const middle = MLRMedian( ratio );
   const spread = MLR_VANE_BESIDE_CLIP*1.4826*MLRMAD( ratio, middle );
   const kept = at.filter( ( t, k ) => Math.abs( ratio[k] - middle ) < spread );
   const n = kept.length;
   const u = new Float64Array( n );
   const v = new Float64Array( n );
   const MM = new Float64Array( n );
   const MD = new Float64Array( n );
   const DD = new Float64Array( n );
   for ( let k = 0; k < n; ++k )
   {
      const t = kept[k];
      const f = cs.phi[t]*Math.PI/180;
      u[k] = cs.rho[t]*Math.cos( f );
      v[k] = cs.rho[t]*Math.sin( f );
      MM[k] = cs.M[t]*cs.M[t];
      MD[k] = cs.M[t]*cs.D[t];
      DD[k] = cs.D[t]*cs.D[t];
   }
   const nb = Math.round( (MLR_VANE_BESIDE_MAX + MLR_VANE_BESIDE_SIDE)/o.bin );
   const width = 2*nb + 1;
   const reach = Math.round( MLR_VANE_BESIDE_SIDE/o.bin );
   const size = angles.length*offsets.length;
   const z = new Float64Array( size ).fill( NaN );
   const depth = new Float64Array( size ).fill( NaN );
   const a = new Float64Array( width );
   const b = new Float64Array( width );
   const c = new Float64Array( width );
   const N = new Float64Array( width );
   for ( let i = 0; i < angles.length; ++i )
   {
      const t = angles[i]*Math.PI/180;
      const nx = -Math.sin( t );
      const ny = Math.cos( t );
      a.fill( 0 );
      b.fill( 0 );
      c.fill( 0 );
      N.fill( 0 );
      for ( let k = 0; k < n; ++k )
      {
         const w = Math.round( (u[k]*nx + v[k]*ny)/o.bin ) + nb;
         if ( w < 0 || w >= width )
            continue;
         a[w] += MM[k];
         b[w] += MD[k];
         c[w] += DD[k];
         N[w] += 1;
      }
      for ( let j = 0; j < offsets.length; ++j )
      {
         const w0 = Math.round( offsets[j]/o.bin ) + nb;
         let sMM = 0;
         let sMD = 0;
         let sN = 0;
         const side = [ [ 0, 0, 0 ], [ 0, 0, 0 ] ];
         let sDD = 0;
         for ( let w = Math.max( 0, w0 - reach ); w <= Math.min( width - 1, w0 + reach ); ++w )
         {
            const d = Math.abs( w - w0 )*o.bin;
            if ( d <= o.half )
            {
               sMM += a[w];
               sMD += b[w];
               sN += N[w];
            }
            else if ( d >= o.half + MLR_VANE_BESIDE_GAP )
            {
               const q = side[(w < w0) ? 0 : 1];
               q[0] += a[w];
               q[1] += b[w];
               q[2] += N[w];
               sDD += c[w];
            }
         }
         const [ l, r ] = side;
         if ( sN < MLR_VANE_BESIDE_STRIP_CELLS || l[2] < MLR_VANE_MIN_CELLS || r[2] < MLR_VANE_MIN_CELLS )
            continue;
         const both = (l[1] + r[1])/(l[0] + r[0]);
         const variance = Math.max( 1e-30, (sDD - both*both*(l[0] + r[0]))/(l[2] + r[2] - 1) );
         const e = 0.5*(l[1]/l[0] + r[1]/r[0]) - sMD/sMM;
         z[i*offsets.length + j] = e/Math.sqrt( variance*(1/sMM + 0.25/l[0] + 0.25/r[0]) );
         depth[i*offsets.length + j] = e;
      }
   }
   return { z, depth };
}

/*
 * D292: the vane shadows where MLRFindVanes() does not look: straight lines
 * that pass beside the middle of every disc, at the same angle and by the
 * same distance in all of them (the spider and the mirror's edge do not lie
 * at one distance from the sensor, so off the axis the spider's shadow
 * slides against the disc). The shared distance is what makes a shadow
 * detectable that no single disc shows: every disc's map
 * (MLRVaneBesideMap()) is set against its own median and spread, clipped to
 * +/- MLR_VANE_BESIDE_CLIP (one disc, one vote) and summed with the weights
 * of the discs' sensitivities; the summed map is set against its own median
 * and spread. A spider is a cross: two lines, each at its best distance.
 *
 * known: the angles of a telescope profile ([ a, b ], each good to
 * MLR_VANE_BESIDE_TURN degrees) or null: any two lines at right angles
 * (within MLR_VANE_BESIDE_RIGHT).
 * Returns { found, z (the two lines together, ( z1 + z2 )/sqrt( 2 )), need,
 * lines ([ { deg, p, z, depth, seen (discs at MLR_VANE_DISC_Z or more) } ]),
 * discs, known, reason }.
 *
 * The limits are from maps of the owner's stacks with every disc turned by
 * its own random angle (design 7.39): at known angles 3 false crosses in
 * 6000, down to three discs; at any angle none in 2000 with nine discs or
 * more, but one in a hundred with six or fewer.
 */
function MLRFindVanesBeside( discs, cellRadii, known )
{
   const cell = (cellRadii > 0) ? cellRadii : 0;
   const step = Math.max( MLR_VANE_BESIDE_OFFSET, 0.6*cell );
   const o = { bin: step/2, half: Math.max( MLR_VANE_BESIDE_HALF, cell ) };
   const out = { found: false, z: 0, need: (known !== null) ? MLR_VANE_BESIDE_KNOWN_Z : MLR_VANE_BESIDE_Z, lines: [], discs: 0,
                 known: known !== null, reason: "" };
   if ( known !== null && (known.length !== 2 || MLRVaneLineApart( known[0], known[1] ) < MLR_VANE_BESIDE_APART) )
   {
      out.reason = "the search beside the middle needs two vane angles " + MLR_VANE_BESIDE_APART + " degrees apart";
      return out;
   }
   const angles = [];
   for ( let i = 0; i < Math.round( 180/MLR_VANE_BESIDE_STEP ); ++i )
      angles.push( i*MLR_VANE_BESIDE_STEP );
   const offsets = [];
   const np = Math.round( MLR_VANE_BESIDE_MAX/step );
   for ( let j = -np; j <= np; ++j )
      offsets.push( j*step );
   const size = angles.length*offsets.length;
   const Valid = list => Array.from( list ).filter( x => x === x );
   const maps = [];
   for ( const disc of discs )
   {
      MLRHeartbeat( "vanes" );
      const m = MLRVaneBesideMap( disc, angles, offsets, o );
      if ( m === null )
         continue;
      const g = Valid( m.z );
      if ( g.length < 100 )
         continue;
      const middle = MLRMedian( g );
      const spread = Math.max( 1e-12, 1.4826*MLRMAD( g, middle ) );
      const inverse = [];
      for ( let k = 0; k < size; ++k )
         if ( m.z[k] === m.z[k] && m.depth[k] !== 0 )
            inverse.push( Math.abs( m.z[k]/m.depth[k] ) );
      maps.push( { z: Float64Array.from( m.z, x => Math.max( -MLR_VANE_BESIDE_CLIP, Math.min( MLR_VANE_BESIDE_CLIP, (x - middle)/spread ) ) ),
                   depth: m.depth, w: (inverse.length > 0) ? MLRMedian( inverse )/spread : 0 } );
   }
   out.discs = maps.length;
   if ( maps.length < ((known !== null) ? MLR_VANE_MIN_DISCS : MLR_VANE_BESIDE_DISCS) )
   {
      out.reason = "too few discs to search (" + maps.length + ")";
      return out;
   }
   const wMax = Math.max( 1e-12, ...maps.map( m => m.w ) );
   const sum = new Float64Array( size ).fill( NaN );
   for ( let k = 0; k < size; ++k )
   {
      let s = 0;
      let q = 0;
      let count = 0;
      for ( const m of maps )
         if ( m.z[k] === m.z[k] )
         {
            const w = m.w/wMax;
            s += Math.sqrt( w )*m.z[k];
            q += w;
            ++count;
         }
      if ( q > 0 && count >= 2 )
         sum[k] = s/Math.sqrt( q );
   }
   const all = Valid( sum );
   if ( all.length < 100 )
   {
      out.reason = "no usable profile";
      return out;
   }
   const middle = MLRMedian( all );
   const spread = Math.max( 1e-12, 1.4826*MLRMAD( all, middle ) );
   // each angle's best distance
   const best = angles.map( ( deg, i ) =>
   {
      let b = { z: -Infinity, k: -1 };
      for ( let j = 0; j < offsets.length; ++j )
      {
         const z = (sum[i*offsets.length + j] - middle)/spread;
         if ( z > b.z )
            b = { z, k: i*offsets.length + j };
      }
      return b;
   } );
   const Near = ( deg, tolerance ) =>
   {
      let pick = -1;
      for ( let i = 0; i < angles.length; ++i )
         if ( MLRVaneLineApart( angles[i], deg ) <= tolerance && (pick < 0 || best[i].z > best[pick].z) )
            pick = i;
      return pick;
   };
   let pair = null;
   if ( known !== null )
      pair = [ Near( known[0], MLR_VANE_BESIDE_TURN ), Near( known[1], MLR_VANE_BESIDE_TURN ) ];
   else
      for ( let i = 0; angles[i] < 90; ++i )
      {
         const j = Near( angles[i] + 90, MLR_VANE_BESIDE_RIGHT );
         if ( pair === null || best[i].z + best[j].z > best[pair[0]].z + best[pair[1]].z )
            pair = [ i, j ];
      }
   out.lines = pair.map( i =>
   {
      const k = best[i].k;
      const depths = maps.map( m => m.depth[k] ).filter( x => x === x );
      return { deg: angles[i], p: offsets[k%offsets.length], z: best[i].z, depth: (depths.length > 0) ? MLRMedian( depths ) : 0,
               seen: maps.filter( m => m.z[k] >= MLR_VANE_DISC_Z ).length };
   } );
   out.z = (out.lines[0].z + out.lines[1].z)/Math.SQRT2;
   const weak = (out.lines[0].z < out.lines[1].z) ? out.lines[0] : out.lines[1];
   if ( !(out.z >= out.need) )
      out.reason = "the two lines beside the middle together at z " + out.z.toFixed( 1 ) + ", below " + out.need;
   else if ( !(weak.z >= MLR_VANE_BESIDE_LINE_Z) )
      out.reason = "the line at " + weak.deg.toFixed( 1 ) + " degrees alone at z " + weak.z.toFixed( 1 ) + ", below " + MLR_VANE_BESIDE_LINE_Z;
   else if ( !out.lines.every( l => l.depth >= MLR_VANE_BESIDE_DEPTH && l.depth <= MLR_VANE_DEPTH_MAX ) )
      out.reason = "the depth of a line is outside " + MLR_VANE_BESIDE_DEPTH + " to " + MLR_VANE_DEPTH_MAX;
   out.found = out.reason === "";
   return out;
}

#endif   // __MLRVanes_js

// ----------------------------------------------------------------------------
// EOF MLRVanes.js - Released 2026-12-30
