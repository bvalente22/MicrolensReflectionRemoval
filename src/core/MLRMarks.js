// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRMarks.js - Released 2027-01-01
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
 * Marking the pattern by hand (milestone M10e; design 7.21, D44, D50 to
 * D58; R20): from the user's clicks on reflections to a geometry the
 * lattice fit can start from, the star the pattern belongs to, the outline
 * the marks imply (drawn with no fit and no image data, so that it follows
 * the pointer), and how far a fitted lattice lies from the marks.
 *
 *    g = MLRMarksGeometry( marks, context )
 *    c = MLRMarksStar( marks, pool, options )
 *    o = MLRMarksOutline( g, context )
 *    d = MLRMarksMoved( g, lattice )
 *
 * M11h (design 7.29, D143 to D145): an entry of rules 2 (context.rules)
 * takes the pattern's middle from a reference point when the marks do not
 * show it (MLRMarksReference(): the user's middle mark, the star's centre
 * ghost scaled by K, a saved offset scaled by K, the star), reads two marks
 * on one side of it as two rings, and fits one ring of a broadband image
 * from a start per s. Rules 1 (the context without the field) are M10e's,
 * bit for bit.
 *
 * Pure core code (no PJSR object, no image): the dialog only draws what
 * these return. Image coordinates throughout, pixel centres at integers.
 */

#ifndef __MLRMarks_js
#define __MLRMarks_js

#include "MLRForwardModel.js"

#define MLR_MARK_MAX               6        // markMax: marks per pattern
#define MLR_MARK_RING_MAX          6        // the rings a mark may be typed in
#define MLR_MARK_AXIS_TOL          12       // markAxisTol: degrees from an axis or a diagonal
#define MLR_MARK_RING_TOL          0.20     // markRingTol: marks of one ring
#define MLR_MARK_RATIO_TOL         0.10     // markRatioTol: a narrowband mark's ratio to its ring
#define MLR_MARK_SEED_LAMBDA_UM    0.62     // markSSeed = clamp( 0.62 um / native pitch, sRange )
#define MLR_MARK_S_SEED_DEFAULT    0.165    // markSSeed with no pitch (0.62 um over 3.76 um)
#define MLR_MARK_S_OUTLINE_TOL     0.25     // markSOutline: the marks' s when within 25 % of the seed
#define MLR_MARK_DISC_GUESS        0.075    // markDiscGuess: disc radius / K with no focal ratio
#define MLR_MARK_OUTLINE_POINTS    48       // markOutlinePoints: points per rim
#define MLR_MARK_OUTLINE_ORDERS    6        // the outline's highest Chebyshev order
#define MLR_MARK_WEAK_SIGMA        5        // markWeakSigma (D50)
#define MLR_MARK_WEAK_RATIO        3        // markWeakRatio (D50)
#define MLR_MARK_WEAK_MOVE         0.15     // markWeakMove: disc radii (D55)
#define MLR_MARK_WEAK_K            0.05     // markWeakK (D55)
#define MLR_MARK_CHECK_MOVE        0.5      // markCheckMove: disc radii, the "check the outline" line
#define MLR_MARK_SAME_K            1e-6     // markSameImage: relative K
#define MLR_MARK_SAME_CENTRE       0.01     // markSameImage: px
#define MLR_MARK_KEEP_K            0.01     // markKeepK: another image
#define MLR_MARK_KEEP_CENTRE       0.25     // markKeepCentre: disc radii, another image
#define MLR_MARK_S_MIN             0.10     // sRange when the context gives none
#define MLR_MARK_S_MAX             0.27
#define MLR_MARK_S_DEDUPE          0.004    // two starts closer than this in s are one
#define MLR_MARK_GHOST_BAND        0.15     // markGhostBand (D143): the ghost's factor is 1 within 15 %
#define MLR_MARK_REFERENCE_ROUNDS  3        // the rounds of K and the scaled reference point (D143)

// M11r (design 7.35, D231 to D236, D241, D242): the manual lattice
#define MLR_MANUAL_MAX             4        // manualMax: reflections per pattern
#define MLR_MANUAL_STEP            0.02     // manualStep: a size key, of the outer radius
#define MLR_MANUAL_HOLE_MIN        0.10     // the hole within 0.10 to 0.70 of the outer radius
#define MLR_MANUAL_HOLE_MAX        0.70
#define MLR_MANUAL_HOLE_DEFAULT    0.45     // D233: the hole with no profile or Telescope line
#define MLR_MANUAL_R_MIN           4        // the outer radius within 4 px to a third of the diagonal
#define MLR_MANUAL_RING_MAX        4        // the rings tried per reflection (D234)
#define MLR_MANUAL_SIGMA_POS       0.25     // disc radii: the distance misfit (D234)
#define MLR_MANUAL_SIGMA_SIZE      0.20     // ln: the drawn size against K/(2N)
#define MLR_MANUAL_SIGMA_SEED      0.35     // ln: broadband s against the seed
#define MLR_MANUAL_LOW             0.05     // per ring above 1: ties go to the lower ring
#define MLR_MANUAL_UNSURE          2        // the runner-up within this cost: unsure
#define MLR_MANUAL_N_MIN           2.8      // with no focal ratio, the size term is flat for f/2.8 to f/12
#define MLR_MANUAL_N_MAX           12
#define MLR_MANUAL_S_STEP          0.005    // broadband: the s grid of the ring rule
#define MLR_MANUAL_SIZE_NOTE       0.20     // D235: a drawn size this far from K/(2N) adds a line
#define MLR_MANUAL_START_GAP       2.2      // D233: the first size at most the distance / 2.2
#define MLR_MANUAL_START_S         0.20     // design 7.35: broadband starts within 20 % of the size's s
#define MLR_MANUAL_START_FEW       3        // ... never fewer than three
#define MLR_MANUAL_GHOST_MATCH_CENTRE 0.25  // D242: a measured edge within 0.25 drawn radii ...
#define MLR_MANUAL_GHOST_MATCH_RADIUS 0.20  // ... and 20 % in radius stands for the drawn ghost
#define MLR_MANUAL_GHOST_START     6        // D241: with no reflection, a sixth of the distance to the edge
#define MLR_MANUAL_GHOST_MIN       20       // ... at least 20 px
#define MLR_MANUAL_EPS_MIN         0.30     // D236: the reflector's hole, free over 0.30 to 0.60
#define MLR_MANUAL_EPS_MAX         0.60
#define MLR_MANUAL_EPS_SAME        0.005    // a hole still at the profile's value

/*
 * The broadband start grid of D53 (markSGrid): 0.10 to 0.26 in steps of
 * 0.02, and 0.27.
 */
var MLR_MARK_S_GRID = [ 0.10, 0.12, 0.14, 0.16, 0.18, 0.20, 0.22, 0.24, 0.26, 0.27 ];

/*
 * M11h: the reference points computed (marksRules1: none under rules 1).
 */
var s_MLRMarksCounters = { references: 0 };

function MLRMarksCounters()
{
   return s_MLRMarksCounters;
}

// ----------------------------------------------------------------------------
// Directions and rings
// ----------------------------------------------------------------------------

/*
 * The sensor axis or diagonal nearest the direction (dx, dy), as the unit
 * order step (um, un) (each -1, 0 or 1), with offDeg its angle from it;
 * null for a zero vector.
 */
function MLRMarksDirection( dx, dy )
{
   if ( dx === 0 && dy === 0 )
      return null;
   const a = Math.atan2( dy, dx )*180/Math.PI;
   const k = Math.round( a/45 );
   const off = Math.abs( a - 45*k );
   const t = ((k % 8) + 8) % 8;
   const steps = [ [ 1, 0 ], [ 1, 1 ], [ 0, 1 ], [ -1, 1 ], [ -1, 0 ], [ -1, -1 ], [ 0, -1 ], [ 1, -1 ] ];
   return { um: steps[t][0], un: steps[t][1], diagonal: (t % 2) === 1, offDeg: off };
}

/*
 * The angle of a line (not a direction) from the nearest sensor axis or
 * diagonal, in degrees (0 to 22.5), and whether that is a diagonal.
 */
function MLRMarksLineOff( dx, dy )
{
   let a = Math.atan2( dy, dx )*180/Math.PI;
   a = ((a % 180) + 180) % 180;
   const k = Math.round( a/45 );
   return { offDeg: Math.abs( a - 45*k ), diagonal: (k % 2) === 1 };
}

/*
 * t( q ) = s sqrt( q )/sqrt( 1 - q s^2 ): the on-axis ladder radius of an
 * order with m^2 + n^2 = q, over K (NaN when it does not propagate).
 */
function MLRMarksT( q, s )
{
   const d = 1 - q*s*s;
   return (d > 0) ? s*Math.sqrt( q )/Math.sqrt( d ) : NaN;
}

/*
 * K by least squares over labelled marks at a grating sine s:
 * K = sum r_i t_i / sum t_i^2 (design 7.21, rule 4). NaN when no label.
 */
function MLRMarksK( labels, s )
{
   let rt = 0;
   let tt = 0;
   for ( const l of labels )
   {
      if ( l.problem !== null )
         continue;
      const t = MLRMarksT( l.m*l.m + l.n*l.n, s );
      if ( !(t > 0) )
         return NaN;
      rt += l.radius*t;
      tt += t*t;
   }
   return (tt > 0) ? rt/tt : NaN;
}

/*
 * The closed form of design 7.21 rule 5 for two rings: s from the ratio
 * rho = r_b/r_a of rings with q_a < q_b; NaN when there is none.
 */
function MLRMarksSFromRatio( rho, qa, qb )
{
   if ( !(rho > 1) || !(qb > qa) )
      return NaN;
   const s2 = (rho*rho - qb/qa)/(qb*(rho*rho - 1));
   return (s2 > 0 && s2*qb < 1) ? Math.sqrt( s2 ) : NaN;
}

/*
 * markSSeed: clamp( 0.62 um / native pitch, sRange ).
 */
function MLRMarksSeedS( pitchUm, sRange )
{
   const r = MLRMarksSRange( sRange );
   const s = (pitchUm > 0) ? MLR_MARK_SEED_LAMBDA_UM/pitchUm : MLR_MARK_S_SEED_DEFAULT;
   return Math.max( r[0], Math.min( r[1], s ) );
}

function MLRMarksSRange( sRange )
{
   return (Array.isArray( sRange ) && sRange.length === 2 && sRange[0] > 0 && sRange[1] > sRange[0]) ?
          sRange : [ MLR_MARK_S_MIN, MLR_MARK_S_MAX ];
}

/*
 * The labels of the marks under a centre (design 7.21 rules 1 and 3):
 * [ { m, n, ring, typed, radius, offDeg, problem } ] in mark order. s: the
 * filter's grating sine, or 0 (broadband: a ring is any whose ratio can
 * equal the measured one over sRange; of several, the one whose s is
 * nearest sSeed).
 */
function MLRMarksLabels( marks, centre, s, sRange, sSeed )
{
   const out = marks.map( mk =>
   {
      const dx = mk.x - centre.x;
      const dy = mk.y - centre.y;
      const d = MLRMarksDirection( dx, dy );
      const radius = Math.hypot( dx, dy );
      const typed = mk.ring > 0;
      if ( d === null || d.offDeg > MLR_MARK_AXIS_TOL )
         return { m: 0, n: 0, ring: typed ? mk.ring : 0, typed, radius, offDeg: (d !== null) ? d.offDeg : 0,
                  um: 0, un: 0, diagonal: false, problem: "offAxis" };
      return { m: 0, n: 0, ring: typed ? mk.ring : 0, typed, radius, offDeg: d.offDeg, um: d.um, un: d.un,
               diagonal: d.diagonal, problem: null };
   } );
   const Q = ( l, k ) => (l.diagonal ? 2 : 1)*k*k;
   const good = out.filter( l => l.problem === null );
   if ( good.length > 0 )
   {
      // the reference ring: the smallest automatic radius and the marks of
      // its kind within markRingTol of it, in the ring a typed one of them
      // gives, else ring 1; with every mark typed, the first typed
      const auto = good.filter( l => !l.typed );
      let ref = null;
      if ( auto.length > 0 )
      {
         let r0 = auto[0];
         for ( const l of auto )
            if ( l.radius < r0.radius )
               r0 = l;
         const group = good.filter( l => l.diagonal === r0.diagonal && Math.abs( l.radius/r0.radius - 1 ) <= MLR_MARK_RING_TOL );
         const typedIn = group.find( l => l.typed );
         const ring = (typedIn !== undefined) ? typedIn.ring : 1;
         let sum = 0;
         for ( const l of group )
         {
            if ( !l.typed )
               l.ring = ring;
            sum += l.radius;
         }
         ref = { radius: sum/group.length, q: Q( r0, ring ) };
      }
      else
      {
         const t0 = good[0];
         ref = { radius: t0.radius, q: Q( t0, t0.ring ) };
      }
      const range = MLRMarksSRange( sRange );
      for ( const l of good )
      {
         if ( l.ring > 0 )
            continue;
         const rho = l.radius/ref.radius;
         let best = 0;
         let bestScore = Infinity;
         for ( let k = 1; k <= MLR_MARK_RING_MAX; ++k )
         {
            const q = Q( l, k );
            if ( s > 0 )
            {
               const pred = MLRMarksT( q, s )/MLRMarksT( ref.q, s );
               const err = Math.abs( rho/pred - 1 );
               const tol = (q === ref.q) ? MLR_MARK_RING_TOL : MLR_MARK_RATIO_TOL;
               if ( pred > 0 && err <= tol && err < bestScore )
               {
                  best = k;
                  bestScore = err;
               }
            }
            else
            {
               if ( q === ref.q )
               {
                  const err = Math.abs( rho - 1 );
                  if ( err <= MLR_MARK_RING_TOL && err < bestScore )
                  {
                     best = k;
                     bestScore = err;
                  }
                  continue;
               }
               // the ratio this ring gives over sRange (monotonic in s),
               // widened by markRatioTol
               const lo = MLRMarksT( q, range[0] )/MLRMarksT( ref.q, range[0] );
               const hi = MLRMarksT( q, range[1] )/MLRMarksT( ref.q, range[1] );
               const a = Math.min( lo, hi )*(1 - MLR_MARK_RATIO_TOL);
               const b = Math.max( lo, hi )*(1 + MLR_MARK_RATIO_TOL);
               if ( !(hi === hi) || !(lo === lo) || rho < a || rho > b )
                  continue;
               const sk = (q > ref.q) ? MLRMarksSFromRatio( rho, ref.q, q ) : MLRMarksSFromRatio( 1/rho, q, ref.q );
               const score = (sk === sk) ? Math.abs( sk - sSeed ) : 1;
               if ( score < bestScore )
               {
                  best = k;
                  bestScore = score;
               }
            }
         }
         if ( best > 0 )
            l.ring = best;
         else
            l.problem = "noRing";
      }
   }
   for ( const l of out )
      if ( l.problem === null )
      {
         l.m = l.um*l.ring;
         l.n = l.un*l.ring;
      }
   // two marks on one order cannot both be right
   for ( let i = 0; i < out.length; ++i )
      for ( let j = i + 1; j < out.length; ++j )
         if ( out[i].problem === null && out[j].problem === null && out[i].m === out[j].m && out[i].n === out[j].n )
            out[j].problem = "noRing";
   return out.map( l => ( { m: l.m, n: l.n, ring: l.ring, typed: l.typed, radius: l.radius, offDeg: l.offDeg, problem: l.problem } ) );
}

// ----------------------------------------------------------------------------
// The geometry
// ----------------------------------------------------------------------------

/*
 * The star's reach about a pattern centre (markStarReach, the association
 * radius of design 7.7 step 3): offsetBound |c - c0| + tiltBound K + floor.
 */
function MLRMarksReach( centre, K, context )
{
   const c0 = context.sensorCentre || { x: (context.width - 1)/2, y: (context.height - 1)/2 };
   const ob = (context.offsetBound >= 0) ? context.offsetBound : 0.06;
   const tb = (context.tiltBound >= 0) ? context.tiltBound : 0.03;
   const floor = (context.reachFloor >= 0) ? context.reachFloor : 10;
   return ob*Math.hypot( centre.x - c0.x, centre.y - c0.y ) + tb*((K > 0) ? K : 0) + floor;
}

/*
 * A rough K about a candidate centre, every mark taken as ring 1 (an axis
 * or a diagonal disc), for the star's reach before the rings are known.
 */
function MLRMarksKEstimate( centre, marks, s )
{
   let sum = 0;
   let k = 0;
   for ( const mk of marks )
   {
      const d = MLRMarksDirection( mk.x - centre.x, mk.y - centre.y );
      if ( d === null )
         continue;
      const t = MLRMarksT( d.diagonal ? 2 : 1, s );
      if ( t > 0 )
      {
         sum += Math.hypot( mk.x - centre.x, mk.y - centre.y )/t;
         ++k;
      }
   }
   return (k > 0) ? sum/k : 0;
}

/*
 * The centres a pair of marks can give (design 7.21 rule 2): [ { x, y,
 * from } ]: the midpoint of an opposite pair (a joining line on an axis or
 * a diagonal); for a diagonal line also the two corners of neighbours
 * (x of one, y of the other). [] when the line is on neither.
 */
function MLRMarksPairCentres( a, b )
{
   const line = MLRMarksLineOff( b.x - a.x, b.y - a.y );
   if ( line.offDeg > MLR_MARK_AXIS_TOL )
      return [];
   const out = [ { x: (a.x + b.x)/2, y: (a.y + b.y)/2, from: "pair" } ];
   if ( line.diagonal )
   {
      out.push( { x: a.x, y: b.y, from: "corner" } );
      out.push( { x: b.x, y: a.y, from: "corner" } );
   }
   return out;
}

/*
 * From marks to a geometry (design 7.21, "From marks to a geometry"; D52,
 * D53).
 *
 * marks    [ { x, y, ring } ]: image px, in click order; ring 0 = automatic,
 *          1 to 6 = typed. At most MLR_MARK_MAX are used.
 * context  { star: { x, y } | null (the chosen star), s (the filter's
 *          grating sine; 0: broadband or the filter unknown), pitchUm,
 *          sRange, focalRatio, obstruction, obstructionUnknown, width,
 *          height, sensorCentre, tiltBound, offsetBound, reachFloor }
 *
 * Returns { status: "empty" | "one" | "needCentre" | "needRing" |
 * "inconsistent" | "ready", centre: { x, y, from } | null, labels, K, s,
 * sFrom: "filter" | "marks" | "seed", sMarks, starts: [ { K, s } ],
 * discRadius, discFrom: "focalRatio" | "guess", starReach, starInReach,
 * canFit, broadband }.
 */
function MLRMarksGeometry( marks, context )
{
   const ctx = context || {};
   if ( ctx.rules !== 2 )
      return MLRMarksGeometryAt( marks, ctx, null );
   // rules 2 (D143): the reference point at factor 1, then scaled by the K
   // the marks give about it, in up to three rounds
   let ref = MLRMarksReference( ctx, NaN );
   let g = MLRMarksGeometryAt( marks, ctx, ref );
   for ( let round = 0; round < MLR_MARK_REFERENCE_ROUNDS; ++round )
   {
      if ( ref === null || (ref.from !== "ghost" && ref.from !== "saved") || !(g.K > 0) )
         break;
      const next = MLRMarksReference( ctx, g.K );
      if ( next.x === ref.x && next.y === ref.y )
         break;
      ref = next;
      g = MLRMarksGeometryAt( marks, ctx, ref );
   }
   return g;
}

/*
 * M11h (design 7.29, D143): where the pattern's middle is taken to be when
 * the marks do not show it, at a K (NaN before K is known: factor 1).
 *
 * context  { star: { x, y } | null, middle: { x, y } | null (the user's
 *          middle mark), ghost: { cx, cy, R0 } | null (the zero-order edge
 *          of the star's ghost measurement), patternOffset, patternOffsetAny
 *          ({ x, y, K }: a saved offset of the pattern's centre from its
 *          star, this filter's, else another filter's), focalRatio,
 *          ghostBand (markGhostBand; Infinity: the factor always 1) }
 *
 * Returns { x, y, from: "middle" | "ghost" | "saved" | "star", factor }, or
 * null with no middle mark and no star. The ghost's offset from the star is
 * scaled by K/K_g, K_g = 2 N R0, with the factor 1 within markGhostBand of
 * 1, with no focal ratio and with no K; a saved offset by K/K_saved.
 */
function MLRMarksReference( context, K )
{
   ++s_MLRMarksCounters.references;
   const ctx = context || {};
   const middle = (ctx.middle !== null && ctx.middle !== undefined) ? ctx.middle : null;
   if ( middle !== null )
      return { x: middle.x, y: middle.y, from: "middle", factor: 1 };
   const star = (ctx.star !== null && ctx.star !== undefined) ? ctx.star : null;
   if ( star === null )
      return null;
   const ghost = (ctx.ghost !== null && ctx.ghost !== undefined) ? ctx.ghost : null;
   if ( ghost !== null )
   {
      // M11r (D243): the run's own focal ratio scales the ghost, never the
      // one a drawn size gives (referenceFocalRatio, when set)
      const N = (ctx.referenceFocalRatio !== undefined) ? ctx.referenceFocalRatio : ctx.focalRatio;
      let f = 1;
      if ( N > 0 && K > 0 && ghost.R0 > 0 )
      {
         const q = K/(2*N*ghost.R0);
         const band = (ctx.ghostBand >= 0) ? ctx.ghostBand : MLR_MARK_GHOST_BAND;
         if ( Math.abs( q - 1 ) > band )
            f = q;
      }
      return { x: star.x + f*(ghost.cx - star.x), y: star.y + f*(ghost.cy - star.y), from: "ghost", factor: f };
   }
   const saved = (ctx.patternOffset !== null && ctx.patternOffset !== undefined) ? ctx.patternOffset :
                 ((ctx.patternOffsetAny !== null && ctx.patternOffsetAny !== undefined) ? ctx.patternOffsetAny : null);
   if ( saved !== null )
   {
      const f = (K > 0 && saved.K > 0) ? K/saved.K : 1;
      return { x: star.x + f*saved.x, y: star.y + f*saved.y, from: "saved", factor: f };
   }
   return { x: star.x, y: star.y, from: "star", factor: 1 };
}

/*
 * The geometry about a reference point (null: rules 1, M10e's rules with
 * the star).
 */
function MLRMarksGeometryAt( marks, ctx, reference )
{
   const rules2 = ctx.rules === 2;
   const list = (marks || []).slice( 0, MLR_MARK_MAX ).map( mk => ( { x: mk.x, y: mk.y, ring: (mk.ring > 0) ? mk.ring : 0 } ) );
   const star0 = (ctx.star !== null && ctx.star !== undefined) ? ctx.star : null;
   // rules 2: the reference point in the star's place (D143)
   const star = rules2 ? reference : star0;
   const broadband = !(ctx.s > 0);
   const sRange = MLRMarksSRange( ctx.sRange );
   const sSeed = MLRMarksSeedS( ctx.pitchUm, sRange );
   const out = { status: "empty", centre: null, labels: [], K: NaN, s: broadband ? sSeed : ctx.s,
                 sFrom: broadband ? "seed" : "filter", sMarks: NaN, starts: [], discRadius: NaN, discFrom: "guess",
                 starReach: NaN, starInReach: false, canFit: false, broadband };
   if ( rules2 )
   {
      out.rules = 2;
      out.reference = reference;
      out.oneRing = false;
   }
   if ( list.length === 0 )
      return out;

   // the centre (rule 2)
   const Labelled = c => MLRMarksLabels( list, c, broadband ? 0 : ctx.s, sRange, sSeed );
   const Clean = labels => labels.every( l => l.problem === null );
   let centre = null;
   let labels = null;
   let undecided = false;
   // rules 2: the user's middle mark wins; the pair rules are not tried
   if ( rules2 && star !== null && star.from === "middle" )
   {
      centre = { x: star.x, y: star.y, from: "middle" };
      labels = Labelled( centre );
   }
   if ( list.length >= 2 && centre === null )
   {
      const sEst = broadband ? sSeed : ctx.s;
      const reachOf = ( c, pair ) => MLRMarksReach( c, MLRMarksKEstimate( c, pair, sEst ), ctx );
      for ( let i = 0; i < list.length && centre === null; ++i )
         for ( let j = i + 1; j < list.length && centre === null; ++j )
         {
            let cands = MLRMarksPairCentres( list[i], list[j] );
            if ( cands.length === 0 )
               continue;
            if ( star !== null )
            {
               // the star decides between the midpoint and the corners
               const pair = [ list[i], list[j] ];
               const near = cands.filter( c => Math.hypot( c.x - star.x, c.y - star.y ) <= reachOf( c, pair ) );
               if ( near.length > 0 )
               {
                  near.sort( ( p, q ) => Math.hypot( p.x - star.x, p.y - star.y ) - Math.hypot( q.x - star.x, q.y - star.y ) );
                  cands = near;
               }
               else
               {
                  // rules 2 (D144): two marks on one side of the reference
                  // point, in two rings, are rings and not an opposite pair
                  if ( rules2 )
                  {
                     const lr = Labelled( star );
                     if ( lr[i].problem === null && lr[j].problem === null && lr[i].ring !== lr[j].ring &&
                          Math.sign( lr[i].m ) === Math.sign( lr[j].m ) && Math.sign( lr[i].n ) === Math.sign( lr[j].n ) )
                        continue;
                  }
                  if ( cands.length > 1 )
                     cands = [ cands[0] ];
               }
            }
            else if ( cands.length > 1 && list.length === 2 )
            {
               // a diagonal pair with no star: opposite or neighbours?
               undecided = true;
               continue;
            }
            for ( const c of cands )
            {
               const l = Labelled( c );
               if ( Clean( l ) )
               {
                  centre = c;
                  labels = l;
                  break;
               }
            }
         }
      // several opposite pairs: the mean of their midpoints
      if ( centre !== null && centre.from === "pair" )
      {
         let sx = 0;
         let sy = 0;
         let k = 0;
         for ( let i = 0; i < list.length; ++i )
            for ( let j = i + 1; j < list.length; ++j )
               if ( labels[i].m === -labels[j].m && labels[i].n === -labels[j].n )
               {
                  sx += (list[i].x + list[j].x)/2;
                  sy += (list[i].y + list[j].y)/2;
                  ++k;
               }
         if ( k > 1 )
         {
            const c = { x: sx/k, y: sy/k, from: "pair" };
            const l = Labelled( c );
            if ( Clean( l ) )
            {
               centre = c;
               labels = l;
            }
         }
      }
   }
   if ( centre === null && star !== null )
   {
      centre = { x: star.x, y: star.y, from: rules2 ? star.from : "star" };
      labels = Labelled( centre );
   }
   if ( centre === null )
   {
      // no centre: the labels say only whether each mark could be one
      out.labels = list.map( mk => ( { m: 0, n: 0, ring: mk.ring, typed: mk.ring > 0, radius: NaN, offDeg: 0, problem: null } ) );
      out.status = (list.length === 1) ? "one" : "needCentre";
      return out;
   }
   out.centre = centre;
   out.labels = labels;

   // K, and s for broadband (rules 4 and 5)
   const good = labels.filter( l => l.problem === null );
   const qs = Array.from( new Set( good.map( l => l.m*l.m + l.n*l.n ) ) ).sort( ( a, b ) => a - b );
   if ( !broadband )
   {
      out.K = MLRMarksK( labels, ctx.s );
      if ( out.K > 0 )
         out.starts = [ { K: out.K, s: ctx.s } ];
   }
   else
   {
      if ( qs.length >= 2 )
      {
         const Mean = q =>
         {
            const r = good.filter( l => l.m*l.m + l.n*l.n === q ).map( l => l.radius );
            return r.reduce( ( a, b ) => a + b, 0 )/r.length;
         };
         const qa = qs[0];
         const qb = qs[qs.length - 1];
         const sm = MLRMarksSFromRatio( Mean( qb )/Mean( qa ), qa, qb );
         if ( sm >= sRange[0] && sm <= sRange[1] )
            out.sMarks = sm;
         // the starts (D53): the marks' s, the seed, the grid; each with
         // its own K by the least squares at its s
         const values = [];
         for ( const v of [ out.sMarks, sSeed ].concat( MLR_MARK_S_GRID ) )
            if ( v === v && v >= sRange[0] - 1e-9 && v <= sRange[1] + 1e-9 &&
                 !values.some( w => Math.abs( w - v ) < MLR_MARK_S_DEDUPE ) )
               values.push( v );
         for ( const v of values )
         {
            const K = MLRMarksK( labels, v );
            if ( K > 0 )
               out.starts.push( { K, s: v } );
         }
      }
      // rules 2 (D145): one ring about a reference point: a start per s
      // of D53's list (the seed and the grid), each K from the marked ring
      if ( rules2 && qs.length === 1 && star !== null && labels.every( l => l.problem === null ) )
      {
         const values = [];
         for ( const v of [ sSeed ].concat( MLR_MARK_S_GRID ) )
            if ( v >= sRange[0] - 1e-9 && v <= sRange[1] + 1e-9 && !values.some( w => Math.abs( w - v ) < MLR_MARK_S_DEDUPE ) )
               values.push( v );
         for ( const v of values )
         {
            const K = MLRMarksK( labels, v );
            if ( K > 0 )
               out.starts.push( { K, s: v } );
         }
         out.oneRing = out.starts.length > 0;
      }
      // the outline's s (markSOutline)
      out.s = (out.sMarks === out.sMarks && Math.abs( out.sMarks/sSeed - 1 ) <= MLR_MARK_S_OUTLINE_TOL) ? out.sMarks : sSeed;
      out.sFrom = (out.s === out.sMarks) ? "marks" : "seed";
      out.K = MLRMarksK( labels, out.s );
   }

   // the disc (rule 6)
   if ( out.K > 0 )
   {
      if ( ctx.focalRatio > 0 )
      {
         out.discRadius = out.K/(2*ctx.focalRatio);
         out.discFrom = "focalRatio";
      }
      else
         out.discRadius = MLR_MARK_DISC_GUESS*out.K;
      out.starReach = MLRMarksReach( centre, out.K, ctx );
      out.starInReach = star0 !== null && Math.hypot( star0.x - centre.x, star0.y - centre.y ) <= out.starReach;
   }

   // the status (rule 7); rules 2: one ring of a broadband image is ready
   if ( out.oneRing === true )
      out.status = "ready";
   else if ( list.length === 1 )
      out.status = "one";
   else if ( labels.some( l => l.problem !== null ) )
      out.status = "inconsistent";
   else if ( broadband && qs.length < 2 )
      out.status = "needRing";
   else
      out.status = "ready";
   out.canFit = (out.status === "ready" || (out.status === "one" && !broadband && star !== null && labels[0].problem === null)) &&
                out.K > 0 && out.starts.length > 0;
   return out;
}

// ----------------------------------------------------------------------------
// The star
// ----------------------------------------------------------------------------

/*
 * The star a pattern belongs to (design 7.21, "The star"; D56).
 *
 * pool     [ { x, y, id, kind: "source" | "star" | "spikes" | "residue",
 *          estimated, brightness } ]: the result's sources, then the bright
 *          stars the detection measured
 * options  { clicked: index into pool | -1, selected: index | -1 (the
 *          source selected when marking began), context (of
 *          MLRMarksGeometry, without star) }
 *
 * Returns { index (into pool, or -1), star: { x, y } | null (a measured
 * star the fit may use), starBy: "click" | "auto" }. An estimated source
 * and a residue patch name the source but are not a star. Under rules 2
 * (context.rules), several marks with no star in reach of their centres
 * take the star of one mark (the selected source, else the brightest).
 * Under rules 2 that one mark's star is taken only from an entry that can
 * be a star (2026-12-03): an estimated source (a marked pattern's own
 * source once its estimate has moved it to the pattern centre, as on a
 * warped master) gave no star, so the marks lost their star and with it
 * the centre ghost (D143); selected, it gives way to the brightest star.
 * An estimated source in reach of the marks' centre still names the
 * pattern's own source (a starless pattern: no star). Under rules 1 the
 * pick is M10e's.
 */
function MLRMarksStar( marks, pool, options )
{
   const o = options || {};
   const p = pool || [];
   const AsStar = k => (k >= 0 && p[k].estimated !== true && p[k].kind !== "residue") ? { x: p[k].x, y: p[k].y } : null;
   if ( o.clicked >= 0 && o.clicked < p.length )
      return { index: o.clicked, star: AsStar( o.clicked ), starBy: "click" };
   const list = marks || [];
   if ( list.length === 0 )
      return { index: -1, star: null, starBy: "auto" };
   const rules2 = o.context !== undefined && o.context !== null && o.context.rules === 2;
   // (rules 2: only an entry that can be a star)
   const Can = k => !rules2 || AsStar( k ) !== null;
   const Single = () =>
   {
      let k = (o.selected >= 0 && o.selected < p.length && Can( o.selected )) ? o.selected : -1;
      if ( k < 0 )
         for ( let i = 0; i < p.length; ++i )
            if ( Can( i ) && (k < 0 || (p[i].brightness || 0) > (p[k].brightness || 0)) )
               k = i;
      return { index: k, star: (k >= 0) ? AsStar( k ) : null, starBy: "auto" };
   };
   if ( list.length === 1 )
      return Single();
   // the marks' own centre, or the centres their first pair can give
   const ctx = Object.assign( {}, o.context || {}, { star: null } );
   const g = MLRMarksGeometry( list, ctx );
   let cands = [];
   if ( g.centre !== null )
      cands = [ g.centre ];
   else
      for ( let i = 0; i < list.length && cands.length === 0; ++i )
         for ( let j = i + 1; j < list.length && cands.length === 0; ++j )
            cands = MLRMarksPairCentres( list[i], list[j] );
   let best = -1;
   let bestD = Infinity;
   const sEst = (ctx.s > 0) ? ctx.s : MLRMarksSeedS( ctx.pitchUm, ctx.sRange );
   for ( const c of cands )
   {
      // K is not known before the centre is: the reach at the marks' scale
      const reach = MLRMarksReach( c, (g.K > 0) ? g.K : MLRMarksKEstimate( c, list, sEst ), ctx );
      for ( let i = 0; i < p.length; ++i )
      {
         const d = Math.hypot( p[i].x - c.x, p[i].y - c.y );
         if ( d <= reach && d < bestD )
         {
            best = i;
            bestD = d;
         }
      }
   }
   // M11h (design 7.29, D144): under rules 2 marks with no star in reach of
   // their centres (two on one side) belong to the star one mark would take
   if ( best < 0 && ctx.rules === 2 )
      return Single();
   return { index: best, star: (best >= 0) ? AsStar( best ) : null, starBy: "auto" };
}

// ----------------------------------------------------------------------------
// The outline
// ----------------------------------------------------------------------------

/*
 * The pattern the marks imply, as polylines (design 7.21, "The outline
 * while marking"): for every order (m,n) != (0,0) up to Chebyshev order 6
 * whose disc reaches the frame, its rim as MLR_MARK_OUTLINE_POINTS points
 * of the pupil edge through the plate map, and its hole's rim when the
 * obstruction is known. The ladder axis is the star when there is one,
 * else the centre.
 *
 * geometry  MLRMarksGeometry()'s result (with K and a centre); context its
 *           context (star, width, height, obstruction, obstructionUnknown).
 * Returns { rims: [ { m, n, marked, dashed, points: [ x0, y0, x1, ... ],
 *           hole: [ ... ] | null } ], dashedDisc } or null when there is no
 *           K or no centre.
 */
function MLRMarksOutline( geometry, context )
{
   const g = geometry;
   const ctx = context || {};
   if ( g === null || g.centre === null || !(g.K > 0) || !(g.discRadius > 0) || !(g.s > 0) )
      return null;
   const star = (ctx.star !== null && ctx.star !== undefined) ? ctx.star : g.centre;
   const ax = MLRStarForPatternCentre( star.x, star.y, g.centre.x, g.centre.y, g.K );
   // M11r (D238): the manual lattice draws the outline at the drawn size
   // and hole (outlineDisc, outlineHole: hole / size), dashed while a ring
   // is not sure (outlineDashed)
   const drawn = ctx.outlineDisc > 0;
   const disc = drawn ? ctx.outlineDisc : g.discRadius;
   const NA = disc/Math.sqrt( disc*disc + g.K*g.K );
   const geom = { K: g.K, s: g.s, NA, latticeNA: NA, phi: 0, band: 0 };
   const W = (ctx.width > 0) ? ctx.width : 1;
   const H = (ctx.height > 0) ? ctx.height : 1;
   const maxOrder = MLRAutoMaxOrder( geom, ax, W, H, MLR_MARK_OUTLINE_ORDERS );
   const eps = drawn ? ((ctx.outlineHole > 0) ? ctx.outlineHole : 0) :
               ((ctx.obstructionUnknown === true || !(ctx.obstruction > 0)) ? 0 : ctx.obstruction);
   const marked = {};
   for ( const l of g.labels )
      if ( l.problem === null )
         marked[l.m + "," + l.n] = true;
   // broadband before a second ring: every ring but the marked one rests
   // on the seed s
   const qs = new Set( g.labels.filter( l => l.problem === null ).map( l => l.m*l.m + l.n*l.n ) );
   const guessS = g.broadband && qs.size < 2 && !drawn;
   const dashedDisc = drawn ? ctx.outlineDashed === true : g.discFrom === "guess";
   const rims = [];
   const xMin = -0.5;
   const yMin = -0.5;
   const xMax = W - 0.5;
   const yMax = H - 0.5;
   for ( let m = -maxOrder; m <= maxOrder; ++m )
      for ( let n = -maxOrder; n <= maxOrder; ++n )
      {
         if ( m === 0 && n === 0 )
            continue;
         const d = MLROrderDirection( m, n, g.s, ax.a0, ax.b0, 0 );
         if ( !d.propagates )
            continue;
         const Rim = f =>
         {
            const pts = [];
            for ( let k = 0; k <= MLR_MARK_OUTLINE_POINTS; ++k )
            {
               const t = 2*Math.PI*k/MLR_MARK_OUTLINE_POINTS;
               const p = MLRPlateMap( d.a + f*NA*Math.cos( t ), d.b + f*NA*Math.sin( t ), g.K );
               if ( p === null )
                  return null;
               pts.push( star.x + p.x, star.y + p.y );
            }
            return pts;
         };
         const points = Rim( 1 );
         if ( points === null )
            continue;
         let inside = false;
         let x0 = Infinity;
         let x1 = -Infinity;
         let y0 = Infinity;
         let y1 = -Infinity;
         for ( let k = 0; k < points.length; k += 2 )
         {
            x0 = Math.min( x0, points[k] );
            x1 = Math.max( x1, points[k] );
            y0 = Math.min( y0, points[k + 1] );
            y1 = Math.max( y1, points[k + 1] );
         }
         inside = x1 >= xMin && x0 <= xMax && y1 >= yMin && y0 <= yMax;
         if ( !inside )
            continue;
         const key = m + "," + n;
         rims.push( { m, n, marked: marked[key] === true, dashed: dashedDisc || (guessS && !qs.has( m*m + n*n )),
                      points, hole: (eps > 0) ? Rim( eps ) : null } );
      }
   return { rims, dashedDisc, maxOrder };
}

// ----------------------------------------------------------------------------
// The guard
// ----------------------------------------------------------------------------

/*
 * How far a fitted lattice lies from the marks (design 7.21, "The guard";
 * D55): per labelled mark, the distance to the fitted centre of its order
 * (the nearest copy's), in px and in fitted disc radii; the most of them;
 * and the relative change of K. { marks: [ { m, n, px, radii } ], maxPx,
 * maxRadii, dK }.
 *
 * M11h (design 7.29, D147): under rules 2 the change of K is taken against
 * the K of the start the fit chose (lattice.scan.peak), not the outline's.
 */
function MLRMarksMoved( geometry, marks, lattice )
{
   const L = lattice;
   const geom = MLRLatticeGeometry( L );
   const copies = MLRLatticeCopyCentres( L.patternCentre.x, L.patternCentre.y, L.copies ) ||
                  [ { cx: L.patternCentre.x, cy: L.patternCentre.y } ];
   const sx = (L.star !== undefined && L.star !== null) ? L.star.x : L.patternCentre.x;
   const sy = (L.star !== undefined && L.star !== null) ? L.star.y : L.patternCentre.y;
   const chosen = (geometry.rules === 2 && L.scan !== undefined && L.scan !== null && L.scan.peak !== undefined &&
                   L.scan.peak !== null && L.scan.peak.K > 0) ? L.scan.peak.K : NaN;
   const K0 = (chosen > 0) ? chosen : geometry.K;
   const out = { marks: [], maxPx: 0, maxRadii: 0, dK: (K0 > 0) ? L.K/K0 - 1 : NaN };
   geometry.labels.forEach( ( l, k ) =>
   {
      if ( l.problem !== null || k >= marks.length )
         return;
      let best = Infinity;
      for ( const c of copies )
      {
         const st = MLRStarForPatternCentre( sx, sy, c.cx, c.cy, L.K );
         const p = MLROrderPosition( l.m, l.n, geom, st.a0, st.b0 );
         if ( p === null )
            continue;
         best = Math.min( best, Math.hypot( sx + p.x - marks[k].x, sy + p.y - marks[k].y ) );
      }
      if ( best < Infinity )
      {
         const radii = best/L.discRadius;
         out.marks.push( { m: l.m, n: l.n, px: best, radii } );
         out.maxPx = Math.max( out.maxPx, best );
         out.maxRadii = Math.max( out.maxRadii, radii );
      }
   } );
   return out;
}

/*
 * The guard's verdict (D50, D55): weak (under 5 sigma, or a turned pattern
 * less than 3 times worse) and whether the fit stands ("fit") or the
 * marks' geometry is kept ("marks"); check: the "check the outline" line.
 */
function MLRMarksGuard( moved, sumSigma, ratio )
{
   const weak = !(sumSigma >= MLR_MARK_WEAK_SIGMA) || !(ratio >= MLR_MARK_WEAK_RATIO);
   const far = moved.maxRadii > MLR_MARK_WEAK_MOVE || Math.abs( moved.dK ) > MLR_MARK_WEAK_K;
   return { weak, far, kept: (weak && far) ? "marks" : "fit", check: moved.maxRadii > MLR_MARK_CHECK_MOVE };
}

// ----------------------------------------------------------------------------
// M11r: the manual lattice (design 7.35, D229 to D236, D241, D242; R42)
// ----------------------------------------------------------------------------

/*
 * The ring of each drawn reflection from the distances and the drawn sizes
 * together (D234): every ring vector over 1 to MLR_MANUAL_RING_MAX with
 * distinct orders and the set rings held, and on broadband every s of
 * sRange in steps of MLR_MANUAL_S_STEP; K by least squares; the cost is the
 * distance misfit (sigma 0.25 R) + the size against K/(2N) (sigma 0.20 in
 * the log; flat for f/2.8 to f/12 with no focal ratio) + broadband s
 * against the seed (sigma 0.35) + 0.05 per ring above 1. R is the
 * geometric mean of the drawn reflections' radii (never the ghost's).
 *
 * reflections  [ { x, y, R, ring } ]: image px; ring 0 = automatic, 1 to
 *              MLR_MANUAL_RING_MAX = set in the Ring box
 * context      { centre: { x, y } (the reference point of D143), s (the
 *              filter's grating sine; 0: broadband), sRange, sSeed,
 *              focalRatio (0: none) }
 *
 * Returns { rings: [ k ] (0 for a reflection with a problem), s, K, cost,
 * margin (the runner-up's cost less the winner's; Infinity with one
 * candidate), unsure (margin under MLR_MANUAL_UNSURE), problems: [ null |
 * "offAxis" ], Rbar, sizeRatio (Rbar over K/(2N), NaN with no focal ratio),
 * evaluations }. With no reflection without a problem: rings all 0, K NaN.
 */
function MLRManualRings( reflections, context )
{
   const ctx = context || {};
   const list = reflections || [];
   const centre = (ctx.centre !== null && ctx.centre !== undefined) ? ctx.centre : { x: 0, y: 0 };
   const N = (ctx.focalRatio > 0) ? ctx.focalRatio : 0;
   const broadband = !(ctx.s > 0);
   const out = { rings: list.map( () => 0 ), s: broadband ? NaN : ctx.s, K: NaN, cost: NaN, margin: Infinity, unsure: false,
                 problems: list.map( () => null ), Rbar: NaN, sizeRatio: NaN, evaluations: 0 };
   const d = [];
   list.forEach( ( p, i ) =>
   {
      const dir = MLRMarksDirection( p.x - centre.x, p.y - centre.y );
      if ( dir === null || dir.offDeg > MLR_MARK_AXIS_TOL || !(p.R > 0) )
      {
         out.problems[i] = "offAxis";
         return;
      }
      d.push( { i, r: Math.hypot( p.x - centre.x, p.y - centre.y ), R: p.R, dir,
                ring: (p.ring >= 1 && p.ring <= MLR_MANUAL_RING_MAX) ? p.ring : 0 } );
   } );
   const n = d.length;
   if ( n === 0 )
      return out;
   let lnR = 0;
   for ( const p of d )
      lnR += Math.log( p.R );
   const Rbar = Math.exp( lnR/n );
   out.Rbar = Rbar;
   const sRange = MLRMarksSRange( ctx.sRange );
   const sSeed = (ctx.sSeed > 0) ? ctx.sSeed : MLRMarksSeedS( ctx.pitchUm, sRange );
   const sList = [];
   if ( !broadband )
      sList.push( ctx.s );
   else
      for ( let k = 0; sRange[0] + k*MLR_MANUAL_S_STEP <= sRange[1] + 1e-9; ++k )
         sList.push( sRange[0] + k*MLR_MANUAL_S_STEP );
   const sigPos = MLR_MANUAL_SIGMA_POS*Rbar;
   let best = null;
   let second = Infinity;
   const k = d.map( p => (p.ring > 0) ? p.ring : 1 );
   const free = d.map( p => p.ring === 0 );
   for ( ;; )
   {
      // distinct orders: two reflections in one direction need two rings
      let dup = false;
      for ( let i = 0; i < n && !dup; ++i )
         for ( let j = i + 1; j < n && !dup; ++j )
            if ( k[i] === k[j] && d[i].dir.um === d[j].dir.um && d[i].dir.un === d[j].dir.un )
               dup = true;
      if ( !dup )
      {
         let cand = null;
         for ( const sv of sList )
         {
            ++out.evaluations;
            let rt = 0;
            let tt = 0;
            const t = new Array( n );
            let bad = false;
            for ( let i = 0; i < n; ++i )
            {
               t[i] = MLRMarksT( (d[i].dir.diagonal ? 2 : 1)*k[i]*k[i], sv );
               if ( !(t[i] > 0) )
               {
                  bad = true;
                  break;
               }
               rt += d[i].r*t[i];
               tt += t[i]*t[i];
            }
            if ( bad )
               continue;
            const K = rt/tt;
            let cost = 0;
            for ( let i = 0; i < n; ++i )
            {
               const e = (d[i].r - K*t[i])/sigPos;
               cost += e*e;
            }
            if ( N > 0 )
            {
               const e = Math.log( Rbar/(K/(2*N)) )/MLR_MANUAL_SIGMA_SIZE;
               cost += e*e;
            }
            else
            {
               const Neff = K/(2*Rbar);
               if ( Neff < MLR_MANUAL_N_MIN )
                  cost += Math.pow( Math.log( MLR_MANUAL_N_MIN/Neff )/MLR_MANUAL_SIGMA_SIZE, 2 );
               if ( Neff > MLR_MANUAL_N_MAX )
                  cost += Math.pow( Math.log( Neff/MLR_MANUAL_N_MAX )/MLR_MANUAL_SIGMA_SIZE, 2 );
            }
            if ( broadband )
               cost += Math.pow( Math.log( sv/sSeed )/MLR_MANUAL_SIGMA_SEED, 2 );
            for ( let i = 0; i < n; ++i )
               cost += MLR_MANUAL_LOW*(k[i] - 1);
            if ( cand === null || cost < cand.cost )
               cand = { rings: k.slice(), s: sv, K, cost };
         }
         if ( cand !== null )
         {
            if ( best === null || cand.cost < best.cost )
            {
               if ( best !== null )
                  second = Math.min( second, best.cost );
               best = cand;
            }
            else
               second = Math.min( second, cand.cost );
         }
      }
      // the next ring vector (the set rings held)
      let i = 0;
      while ( i < n && (!free[i] || k[i] === MLR_MANUAL_RING_MAX) )
      {
         if ( free[i] )
            k[i] = 1;
         ++i;
      }
      if ( i === n )
         break;
      ++k[i];
   }
   if ( best === null )
   {
      for ( const p of d )
         out.problems[p.i] = "noRing";
      return out;
   }
   d.forEach( ( p, j ) =>
   {
      out.rings[p.i] = best.rings[j];
   } );
   out.s = best.s;
   out.K = best.K;
   out.cost = best.cost;
   out.margin = second - best.cost;
   out.unsure = out.margin < MLR_MANUAL_UNSURE;
   out.sizeRatio = (N > 0) ? Rbar/(best.K/(2*N)) : NaN;
   return out;
}

/*
 * The starting circle of a new reflection or of the ghost (D233, D241):
 * { R, hole } in image px.
 *
 * kind     "reflection" or "ghost"
 * context  { click: { x, y } (the reflection's click), star: { x, y } |
 *          null, reflections: [ { R, hole } ] drawn before, optic
 *          ("refractor" | "reflector"), hole (the profile's or the
 *          Telescope line's obstruction, or 0), s, sRange, pitchUm,
 *          focalRatio, width, height }
 *
 * A reflection: the one drawn before's size and hole; the first: K/(2N)
 * with K from the click's distance to the star as ring 1 (at the filter's
 * s; broadband the seed's), at most the distance / 2.2; with no focal
 * ratio 0.075 K. A ghost: the mean drawn reflection's size (D182: the
 * lattice's own zero order has the disc's size); with none, a sixth of the
 * star's distance to the nearer image edge, at least 20 px. The hole: the
 * context's ratio, else 0.45; 0 for a refractor.
 */
function MLRManualStartSize( kind, context )
{
   const ctx = context || {};
   const reflections = ctx.reflections || [];
   const reflector = ctx.optic !== "refractor";
   const ratio = (ctx.hole > 0) ? Math.min( Math.max( ctx.hole, MLR_MANUAL_HOLE_MIN ), MLR_MANUAL_HOLE_MAX ) :
                 MLR_MANUAL_HOLE_DEFAULT;
   const W = (ctx.width > 0) ? ctx.width : 1;
   const H = (ctx.height > 0) ? ctx.height : 1;
   const Clamp = R => Math.min( Math.max( R, MLR_MANUAL_R_MIN ), Math.max( MLR_MANUAL_R_MIN, Math.hypot( W, H )/3 ) );
   const star = (ctx.star !== null && ctx.star !== undefined) ? ctx.star : null;
   let R;
   if ( kind === "ghost" )
   {
      if ( reflections.length > 0 )
      {
         let sum = 0;
         for ( const q of reflections )
            sum += q.R;
         R = sum/reflections.length;
      }
      else
      {
         const at = (star !== null) ? star : { x: (W - 1)/2, y: (H - 1)/2 };
         const edge = Math.min( at.x + 0.5, W - 0.5 - at.x, at.y + 0.5, H - 0.5 - at.y );
         R = Math.max( MLR_MANUAL_GHOST_MIN, edge/MLR_MANUAL_GHOST_START );
      }
   }
   else if ( reflections.length > 0 )
   {
      const last = reflections[reflections.length - 1];
      R = last.R;
      if ( reflector && last.R > 0 && last.hole > 0 )
         return { R: Clamp( R ), hole: Clamp( R )*last.hole/last.R };
   }
   else
   {
      const click = (ctx.click !== null && ctx.click !== undefined) ? ctx.click : null;
      const dist = (click !== null && star !== null) ? Math.hypot( click.x - star.x, click.y - star.y ) : 0;
      const dir = (click !== null && star !== null) ? MLRMarksDirection( click.x - star.x, click.y - star.y ) : null;
      if ( dist > 0 )
      {
         const s = (ctx.s > 0) ? ctx.s : MLRMarksSeedS( ctx.pitchUm, ctx.sRange );
         const t = MLRMarksT( (dir !== null && dir.diagonal) ? 2 : 1, s );
         const K = (t > 0) ? dist/t : 0;
         R = (ctx.focalRatio > 0) ? K/(2*ctx.focalRatio) : MLR_MARK_DISC_GUESS*K;
         R = Math.min( R, dist/MLR_MANUAL_START_GAP );
      }
      else
         R = Math.max( MLR_MANUAL_GHOST_MIN, 0.05*H );
   }
   R = Clamp( R );
   return { R, hole: reflector ? ratio*R : 0 };
}

/*
 * One press of a size key (D232): which "size" (the outer radius) or
 * "hole"; dir +1 or -1; ctrl: exactly 1 px. The size steps by
 * max( 1, round( 0.02 R ) ) and keeps hole / R; it stays within 4 px to a
 * third of the image's diagonal. The hole steps by the same amount of the
 * outer radius and stays within 0.10 R to 0.70 R; a refractor's (0) does
 * not change. Returns { R, hole }.
 */
function MLRManualStep( circle, which, dir, ctrl, context )
{
   const ctx = context || {};
   const R = circle.R;
   const hole = (circle.hole > 0) ? circle.hole : 0;
   const step = ctrl ? 1 : Math.max( 1, Math.round( MLR_MANUAL_STEP*R ) );
   const sign = (dir < 0) ? -1 : 1;
   if ( which === "hole" )
   {
      if ( !(hole > 0) )
         return { R, hole: 0 };
      return { R, hole: Math.min( Math.max( hole + sign*step, MLR_MANUAL_HOLE_MIN*R ), MLR_MANUAL_HOLE_MAX*R ) };
   }
   const W = (ctx.width > 0) ? ctx.width : Infinity;
   const H = (ctx.height > 0) ? ctx.height : Infinity;
   const Rmax = Math.max( MLR_MANUAL_R_MIN, Math.hypot( W, H )/3 );
   const R2 = Math.min( Math.max( R + sign*step, MLR_MANUAL_R_MIN ), Rmax );
   return { R: R2, hole: (hole > 0) ? hole*R2/R : 0 };
}

/*
 * The adjust entry of a manual lattice (D229, rules 3), from what was drawn:
 * state { star: { x, y }, starBy ("click" | "placed"), reflections: [ { x,
 * y, R, hole, ring, ringBy ("auto" | "user") } ], ghost: { x, y, R, hole }
 * | null, optic, vanes, middle: { x, y } | null }. The marks hold each
 * reflection's centre and its ring as worked out.
 */
function MLRManualEntry( state )
{
   const st = state || {};
   const refl = st.reflections || [];
   const entry = {
      marks: refl.map( q => [ q.x, q.y, (q.ring > 0) ? q.ring : 0 ] ),
      star: (st.star !== null && st.star !== undefined) ? [ st.star.x, st.star.y ] : null,
      starBy: (st.starBy === "placed") ? "placed" : "click",
      fit: null,
      rules: 3,
      sizes: refl.map( q => [ q.R, (q.hole > 0) ? q.hole : 0 ] ),
      ringBy: refl.map( q => (q.ringBy === "user") ? "user" : "auto" ),
      optic: (st.optic === "refractor") ? "refractor" : "reflector",
      vanes: st.vanes === true
   };
   if ( st.ghost !== null && st.ghost !== undefined )
      entry.ghost = [ st.ghost.x, st.ghost.y, st.ghost.R, (st.ghost.hole > 0) ? st.ghost.hole : 0 ];
   if ( st.middle !== null && st.middle !== undefined )
      entry.middle = [ st.middle.x, st.middle.y ];
   return entry;
}

/*
 * What to draw for any marked entry (question 120): { star, starBy,
 * reflections: [ { x, y, R, hole, ring, ringBy } ], ghost, optic, vanes,
 * middle }. An entry of rules 3 gives what was drawn. An entry of rules 1
 * or 2 gives a circle on each mark at the fitted disc radius and hole
 * (fitted: { R, epsilon, labels: [ [ m, n ] ] } of its lattice; else the
 * entry's fingerprint, else a size of fallback.R), its rings as typed or
 * fitted, no ghost, and the optic of fallback.optic.
 */
function MLRManualFromEntry( entry, fitted, fallback )
{
   const e = entry || {};
   const fb = fallback || {};
   const out = { star: (Array.isArray( e.star ) ? { x: e.star[0], y: e.star[1] } : null),
                 starBy: (e.starBy === "placed") ? "placed" : "click", reflections: [], ghost: null,
                 optic: (fb.optic === "refractor") ? "refractor" : "reflector", vanes: fb.vanes !== false, middle: null };
   if ( Array.isArray( e.middle ) )
      out.middle = { x: e.middle[0], y: e.middle[1] };
   if ( e.rules === 3 )
   {
      out.optic = (e.optic === "refractor") ? "refractor" : "reflector";
      out.vanes = e.vanes === true;
      out.reflections = e.marks.map( ( m, i ) => ( { x: m[0], y: m[1], R: e.sizes[i][0], hole: e.sizes[i][1], ring: m[2],
                                                     ringBy: (e.ringBy[i] === "user") ? "user" : "auto" } ) );
      if ( Array.isArray( e.ghost ) )
         out.ghost = { x: e.ghost[0], y: e.ghost[1], R: e.ghost[2], hole: e.ghost[3] };
      return out;
   }
   const f = fitted || {};
   const R = (f.R > 0) ? f.R : ((e.fit !== null && e.fit !== undefined && e.fit.R > 0) ? e.fit.R : ((fb.R > 0) ? fb.R : 20));
   const eps = (out.optic === "refractor") ? 0 : ((f.epsilon > 0) ? f.epsilon : ((fb.hole > 0) ? fb.hole : MLR_MANUAL_HOLE_DEFAULT));
   const labels = Array.isArray( f.labels ) ? f.labels : [];
   out.reflections = (e.marks || []).map( ( m, i ) =>
   {
      const typed = m[2] > 0;
      const l = labels[i];
      const fittedRing = (Array.isArray( l ) && (l[0] !== 0 || l[1] !== 0)) ? Math.max( Math.abs( l[0] ), Math.abs( l[1] ) ) : 0;
      const ring = typed ? m[2] : fittedRing;
      return { x: m[0], y: m[1], R, hole: eps*R, ring: Math.min( ring, MLR_MANUAL_RING_MAX ),
               ringBy: (typed && m[2] <= MLR_MANUAL_RING_MAX) ? "user" : "auto" };
   } );
   return out;
}

/*
 * The measured ghost edge that stands for the drawn ghost (D242): among
 * edges ([ { cx, cy, R0, z } ]), those whose centre lies within 0.25 drawn
 * radii of the drawn centre and whose radius is within 20 % of the drawn
 * one; of them the highest z. drawn { x, y, R }. Returns the edge or null.
 */
function MLRManualGhostMatch( edges, drawn )
{
   if ( drawn === null || drawn === undefined || !(drawn.R > 0) )
      return null;
   let best = null;
   for ( const e of (edges || []) )
   {
      if ( e === null || e === undefined || e.isGhost === false || !(e.R0 > 0) )
         continue;
      if ( Math.hypot( e.cx - drawn.x, e.cy - drawn.y ) > MLR_MANUAL_GHOST_MATCH_CENTRE*drawn.R )
         continue;
      if ( Math.abs( e.R0/drawn.R - 1 ) > MLR_MANUAL_GHOST_MATCH_RADIUS )
         continue;
      if ( best === null || e.z > best.z )
         best = e;
   }
   return best;
}

/*
 * The starts of a manual lattice on broadband (design 7.35, "From the entry
 * to the fit"): with the focal ratio known, only those whose s is within
 * 20 % of sSize (the s that the distances and the drawn sizes give), and
 * never fewer than three (the nearest in s). starts: [ { K, s } ].
 */
function MLRManualStarts( starts, sSize )
{
   if ( !(sSize > 0) || starts.length <= MLR_MANUAL_START_FEW )
      return starts.slice();
   const near = starts.filter( st => Math.abs( st.s/sSize - 1 ) <= MLR_MANUAL_START_S );
   if ( near.length >= MLR_MANUAL_START_FEW )
      return near;
   const order = starts.map( ( st, i ) => ( { i, d: Math.abs( Math.log( st.s/sSize ) ) } ) ).sort( ( a, b ) => (a.d - b.d) || (a.i - b.i) );
   const keep = order.slice( 0, MLR_MANUAL_START_FEW ).map( o => o.i ).sort( ( a, b ) => a - b );
   return keep.map( i => starts[i] );
}

/*
 * The reflector's hole for the fit (D236): the mean drawn hole / size, held
 * to 0.30 to 0.60, and the range the fit may move it in: [ 0.30, 0.60 ]
 * (range "free") unless every hole is still the profile's value
 * (profileHole, within 0.005: the fit's own +/- 0.06, range null).
 * Returns { obstruction, range | null, fromProfile }.
 */
function MLRManualHole( sizes, profileHole )
{
   let sum = 0;
   let n = 0;
   let same = profileHole > 0;
   for ( const q of (sizes || []) )
      if ( q[0] > 0 )
      {
         const r = (q[1] > 0) ? q[1]/q[0] : 0;
         sum += r;
         ++n;
         if ( !(Math.abs( r - profileHole ) <= MLR_MANUAL_EPS_SAME) )
            same = false;
      }
   const mean = (n > 0) ? sum/n : MLR_MANUAL_HOLE_DEFAULT;
   const eps = Math.min( Math.max( mean, MLR_MANUAL_EPS_MIN ), MLR_MANUAL_EPS_MAX );
   if ( same && n > 0 )
      return { obstruction: profileHole, range: null, fromProfile: true };
   return { obstruction: eps, range: [ MLR_MANUAL_EPS_MIN, MLR_MANUAL_EPS_MAX ], fromProfile: false };
}

#endif   // __MLRMarks_js

// ----------------------------------------------------------------------------
// EOF MLRMarks.js - Released 2027-01-01
