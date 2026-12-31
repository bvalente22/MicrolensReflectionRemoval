// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRRenderer.js - Released 2026-12-31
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
 * Rasteriser of the forward model (design sections 4.1 and 7.6): filled and
 * annular (obstructed) pupil discs with antialiased, optionally softened
 * edges; the zero-order ghost disc; the lattice basis images, one per order
 * class; and the sum over the passband.
 *
 * Tiles. A tile is { x0, y0, width, height, scale }: width x height pixels of
 * a grid reduced by scale, whose top-left pixel is (x0, y0) on that grid.
 * Reduced pixel (x0 + i, y0 + j) stands for the block of scale x scale
 * full-resolution pixels starting at ((x0 + i) scale, (y0 + j) scale), so its
 * centre in full-resolution coordinates (pixel centres at integers) is
 *
 *    X = (x0 + i) scale + (scale - 1)/2,   Y = (y0 + j) scale + (scale - 1)/2.
 *
 * scale 1 is the full-resolution grid. Images are Float32Array, row-major,
 * width x height. Star positions are full-resolution coordinates.
 *
 * Values. A rendered disc has unit height inside (surface brightness, so a
 * fitted amplitude is the disc step in image units, design section 7.5).
 * The value of a reduced pixel approximates the mean of the full-resolution
 * model over its block, so that the sum of a reduced image times scale^2 is
 * the full-resolution flux.
 *
 * Edges. Each pixel's signed distance to the disc edge is taken to first
 * order from the pupil radius rho (in units of NA) and its gradient in pixel
 * space: d = (rho - 1)/|grad rho|. The edge is a linear ramp of full width
 * W = sqrt( scale^2 + edgeWidth^2 ) full-resolution pixels centred on the
 * edge. For edgeWidth 0 and scale 1 that is the 1-pixel box coverage of a
 * straight edge (antialiasing); a block of scale pixels widens it to scale;
 * edgeWidth adds the fitted softening in quadrature. A linear ramp centred
 * on the edge keeps the area of a disc of radius R to a relative W^2/(12 R^2).
 * An obstructed pupil subtracts the ramped hole disc (rho = epsilon) from the
 * ramped outer disc, which conserves flux in the same way.
 *
 * Pupil terms added in M6 (design section 4.4), lattice orders only:
 *
 * - Spider-vane shadows: dark straight lines through the pupil centre at the
 *   vane angles (image coordinates, degrees from +x towards +y, so fixed
 *   relative to the sensor), each of full width vanes.width x the pupil
 *   diameter. A line through the centre gives two opposite vane arms, so
 *   angles 40 and 129.5 draw four shadows. The shadow edges are ramped like
 *   the disc edge, with the pupil-space ramp width |grad rho| W. Profile
 *   across a vane (design revision 6, R7): a core of that width darkened by
 *   vanes.depth (default 1, a full shadow), and bright flanks of the same
 *   width on both sides, raised by vanes.flank (default 0). vanes.mode
 *   "mask" draws instead a full shadow over the whole strip (core and
 *   flanks): the vane strips are left out of the fit and the removal.
 *   vanes.shift { x, y } (design 7.39, D292), in disc radii along the image
 *   axes, moves the lines' crossing off the pupil centre, by the same amount
 *   in every disc of the lattice (MLRVaneOffsets()); absent or zero, the
 *   lines run through it.
 * - Brightness gradient: the factor max( 0, 1 + g u ), u the pupil
 *   coordinate (units of NA) along the outward direction of the order, which
 *   is the grating direction R(phi) (m, n) from the pattern centre. An
 *   empirical term (design section 4.4); g < 0 brightens the half that
 *   faces the star. One g per order class (MLRClassGradient()).
 * - Band shape: geometry.bandShape "gaussian" weights the passband samples
 *   (MLRPassbandSamples()).
 *
 * Sparse basis (M6): MLRRenderLatticeBasisSparse() returns each class image
 * as its non-zero pixels only, for the lattice fit.
 *
 * Pupil terms of M9b (design revision 8.1, sections 4.4 and 4.7), lattice
 * orders only, drawn by MLRRenderDiscGeneral() when a geometry has any of
 * them (MLRGeometryHasPupilTerms()); without them the paths above are
 * unchanged bit for bit: the edge profile (blur, the tail tau exp( d/L ),
 * its own hole-edge width), the cos^4 factor gamma^4( x )/gamma^4( order ),
 * and the reflector-tilt term K [ (ar.t) t - ar |t|^2/2 ] (tiltShare f or a
 * measured tiltVector).
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRRenderer_js
#define __MLRRenderer_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"

/*
 * Points on the pupil edge used to find a disc's bounding box.
 */
#define MLR_BBOX_EDGE_SAMPLES    128
#define MLR_GHOST_PROFILE_SAMPLES 65     // the rho samples of a ghost's radial profile table (design 7.13 stage D)
#define MLR_REFLECTION_RIM_SIGMA  1     // M11n (design 7.31, D188): the rim band's width in drawn edge widths
#define MLR_REFLECTION_RIM_MIN_PX 2     // M11n (D188): and at least 2 px

// ----------------------------------------------------------------------------
// Tiles
// ----------------------------------------------------------------------------

/*
 * Creates a tile descriptor. scale defaults to 1.
 */
function MLRNewTile( x0, y0, width, height, scale )
{
   const t = { x0: x0 || 0, y0: y0 || 0, width, height, scale: (scale > 0) ? scale : 1 };
   if ( !(t.width > 0) || !(t.height > 0) || Math.floor( t.width ) !== t.width || Math.floor( t.height ) !== t.height )
      throw new Error( "MLRNewTile(): width and height must be positive integers" );
   return t;
}

/*
 * Full-resolution coordinate of the centre of tile column i (or row j, with
 * y0): (x0 + i) scale + (scale - 1)/2.
 */
function MLRTileCentre( origin, index, scale )
{
   return (origin + index)*scale + (scale - 1)/2;
}

/*
 * Adds amplitude x image to out, element by element. Returns out.
 */
function MLRAddScaled( out, image, amplitude )
{
   const n = out.length;
   for ( let k = 0; k < n; ++k )
      out[k] += amplitude*image[k];
   return out;
}

// ----------------------------------------------------------------------------
// Pupil profile
// ----------------------------------------------------------------------------

/*
 * Interior value of the pupil profile at pupil radius rho (units of NA).
 * profile null: uniform (1). Otherwise an array-like of n >= 2 samples of
 * P at rho = k/(n - 1), k = 0 ... n - 1, linearly interpolated; rho is
 * clamped to [0, 1]. The edges themselves come from MLRPupilEdgeCoverage().
 */
function MLRPupilProfile( rho, profile )
{
   if ( profile === undefined || profile === null )
      return 1;
   const n = profile.length;
   const t = Math.min( Math.max( rho, 0 ), 1 )*(n - 1);
   const k = Math.min( Math.floor( t ), n - 2 );
   const f = t - k;
   return profile[k] + f*(profile[k + 1] - profile[k]);
}

/*
 * Edge coverage of a pupil disc, from the pupil radius rho, its pixel-space
 * gradient magnitude g (per full-resolution pixel), the obstruction epsilon
 * and the ramp width W (full-resolution pixels): the ramped outer disc
 * (rho <= 1) minus the ramped hole (rho <= epsilon), in [0, 1].
 *
 * reach (M11d, design 7.26, D108; optional): the room beyond the ramp,
 * { outer, hole }, the factors (>= 1) that stretch the dark side of each
 * edge: outside the disc the outer ramp is s_outer times as long, inside the
 * hole the hole's ramp s_hole times; the lit side is unchanged. Without it
 * the coverage is the one above, bit for bit.
 */
function MLRPupilEdgeCoverage( rho, g, epsilon, W, reach )
{
   const so = (reach !== undefined && reach !== null && reach.outer > 1) ? reach.outer : 1;
   const sh = (reach !== undefined && reach !== null && reach.hole > 1) ? reach.hole : 1;
   let outer = (so !== 1 && rho > 1) ? 0.5 - (rho - 1)/(g*W*so) : 0.5 - (rho - 1)/(g*W);
   outer = (outer < 0) ? 0 : ((outer > 1) ? 1 : outer);
   if ( !(epsilon > 0) )
      return outer;
   let hole = (sh !== 1 && rho < epsilon) ? 0.5 - (rho - epsilon)/(g*W*sh) : 0.5 - (rho - epsilon)/(g*W);
   hole = (hole < 0) ? 0 : ((hole > 1) ? 1 : hole);
   const v = outer - hole;
   return (v > 0) ? v : 0;
}

// ----------------------------------------------------------------------------
// Interior templates (M10b, research R15)
// ----------------------------------------------------------------------------

/*
 * The brightness inside a lattice disc as a template in pupil coordinates
 * (R15: the light inside a disc has steps that a ramp cannot draw, and they
 * are the same for every disc of an order class). rho is the pupil radius
 * (units of NA) and psi the pupil azimuth measured from the order's
 * outward direction, given as ct = cos psi and st = sin psi:
 *
 *    T( rho, psi ) = sum_k B_k( rho ) ( c[k][0]
 *                    + sum_h=1..H ( c[k][2h - 1] cos h psi + c[k][2h] sin h psi ) )
 *
 * B_k are linear hats at rho0 + k step, k = 0 ... count - 1 (rho is clamped
 * to the first and last knot), and c[k][t] = tpl.coef[k (2H + 1) + t].
 * tpl.mirror turns psi the other way (the mirror half of an order class).
 * A template carries the shape only: the class amplitude multiplies it, as
 * it multiplies the ramp it replaces. The result is not clamped.
 *
 * tpl: { rho0, step, count (>= 2), harmonics H, coef: Float64Array of
 * count (2H + 1), mirror }; and D306 (design 7.45) centre: [ x, y ], the
 * point rho and psi are measured from in place of the disc's middle (pupil
 * radii, x along the order's outward direction); and D311 (design 7.46)
 * radial, a profile about the disc's middle that multiplies it
 * (MLRRadialValue()); and D433 (design 7.94) map (MLRNewMap()).
 */
function MLRInteriorValue( tpl, rho, ct, st )
{
   // D311: the pattern's own profile from the hole's edge to the outer edge
   // (radial is taken: MLRInterior.js marks its rings-only template with it)
   let along = (tpl.profile !== undefined) ? MLRRadialValue( tpl.profile, rho ) : 1;
   // D433: what the reflection has of its own
   if ( tpl.map !== undefined )
      along *= MLRMapFactor( tpl.map, rho, ct, st );
   if ( tpl.centre !== undefined )
   {
      const x = rho*ct - tpl.centre[0];
      const y = rho*st - tpl.centre[1];
      rho = Math.sqrt( x*x + y*y );
      ct = (rho > 0) ? x/rho : 1;
      st = (rho > 0) ? y/rho : 0;
   }
   const H = tpl.harmonics;
   const stride = 2*H + 1;
   let t = (rho - tpl.rho0)/tpl.step;
   if ( !(t > 0) )
      t = 0;
   else if ( t > tpl.count - 1 )
      t = tpl.count - 1;
   let k = Math.floor( t );
   if ( k > tpl.count - 2 )
      k = tpl.count - 2;
   const w = t - k;
   const a = tpl.coef;
   const p0 = k*stride;
   const p1 = p0 + stride;
   let v0 = a[p0];
   let v1 = a[p1];
   const s = tpl.mirror ? -st : st;
   let ch = 1;
   let sh = 0;
   for ( let h = 1; h <= H; ++h )
   {
      const cn = ch*ct - sh*s;
      sh = sh*ct + ch*s;
      ch = cn;
      v0 += a[p0 + 2*h - 1]*ch + a[p0 + 2*h]*sh;
      v1 += a[p1 + 2*h - 1]*ch + a[p1 + 2*h]*sh;
   }
   return along*(v0 + w*(v1 - v0));
}

/*
 * D311 (design 7.46): the value of a donut's radial profile (a template's
 * profile) at the pupil radius rho: radial = { from, step, v } (knots at from + k step, linear
 * between them, the first and the last value beyond them).
 */
function MLRRadialValue( radial, rho )
{
   const v = radial.v;
   const t = (rho - radial.from)/radial.step;
   if ( !(t > 0) )
      return v[0];
   if ( t >= v.length - 1 )
      return v[v.length - 1];
   const k = Math.floor( t );
   return v[k] + (t - k)*(v[k + 1] - v[k]);
}

/*
 * D433 (design 7.94): the map of one reflection: how much brighter than its
 * light, its edges, the profile and the vanes' shadows make it a reflection is
 * at each point, as a share ( 0: as they do ). Two parts, added: on rings about its
 * middle, a mean and MLR_MAP_HARMONICS harmonics of the direction, linear between
 * the rings, which lie close at the hole's edge and the outer one; and across each
 * arm of the vanes, from -MLR_MAP_ARM to MLR_MAP_ARM radii of its line, linear along the
 * arm. The values are in the order of the rings ( per ring the mean, then cos and sin
 * of each harmonic, about the order's outward direction ), then of the arms ( per
 * line the one along ( c, s ), then the other; per arm across it; per point there
 * at the hole's edge, then at the outer one ).
 */
#define MLR_MAP_HARMONICS        5
#define MLR_MAP_FINE             0.02    // radii: between the rings within
#define MLR_MAP_EDGE             0.08    // so far of the hole's edge
#define MLR_MAP_FROM             0.78    // and from here
#define MLR_MAP_TO               1.1     // to here
#define MLR_MAP_COARSE           0.06    // and elsewhere
#define MLR_MAP_ARM              0.075   // radii, to each side of an arm's line
#define MLR_MAP_ACROSS           11      // points there
#define MLR_MAP_ARM_MARGIN       0.035   // radii: an arm's part goes on so far past the two edges
#define MLR_MAP_TERMS            64      // the most values that share in a point

/*
 * The rings of a map for a hole of eps radii ( 0: none ): { zones: [ { from, step,
 * first (its first ring's number), n (steps) } ], count, from }.
 */
function MLRMapRings( eps )
{
   const zones = [];
   let count = 0;
   const Zone = ( from, to, step ) =>
   {
      const n = Math.max( 1, Math.round( (to - from)/step ) );
      zones.push( { from, step: (to - from)/n, first: count, n } );
      count += n;
   };
   let at = 0;
   if ( eps > 0 )
   {
      at = Math.min( MLR_MAP_FROM, eps + MLR_MAP_EDGE );
      Zone( Math.max( 0, eps - MLR_MAP_EDGE ), at, MLR_MAP_FINE );
   }
   if ( MLR_MAP_FROM - at > 1e-6 )
      Zone( at, MLR_MAP_FROM, MLR_MAP_COARSE );
   Zone( MLR_MAP_FROM, MLR_MAP_TO, MLR_MAP_FINE );
   return { zones, count: count + 1, from: zones[0].from };
}

/*
 * How many values a map has for a hole of eps radii and so many lines of vanes.
 */
function MLRMapCount( eps, lines )
{
   return MLRMapRings( eps ).count*(2*MLR_MAP_HARMONICS + 1) + lines*4*MLR_MAP_ACROSS;
}

/*
 * A map: values (shares), eps (the hole's edge, radii), lines: [ { c, s (the
 * direction of a line of vanes from the order's outward direction), p (its
 * distance from the middle) } ].
 */
function MLRNewMap( eps, lines, values )
{
   return { eps, rings: MLRMapRings( eps ), lines, values };
}

/*
 * The values of a map that share in the point at rho radii in the direction (
 * ct, st ) from the order's outward one: their numbers in col, how much of each in
 * val; returns how many ( at most MLR_MAP_TERMS ).
 */
function MLRMapTerms( map, rho, ct, st, col, val )
{
   const zones = map.rings.zones;
   if ( !(rho >= map.rings.from) || rho >= MLR_MAP_TO )
      return 0;
   let z = 0;
   while ( z + 1 < zones.length && rho >= zones[z + 1].from )
      ++z;
   const t = (rho - zones[z].from)/zones[z].step;
   const k = Math.min( zones[z].n - 1, Math.floor( t ) );
   const w = t - k;
   const S = 2*MLR_MAP_HARMONICS + 1;
   const at = (zones[z].first + k)*S;
   let n = 0;
   let x = 1;
   let y = 0;
   for ( let q = 0; q < S; ++q )
   {
      let v = x;
      if ( q > 0 )
      {
         if ( q % 2 === 1 )
         {
            const c = x*ct - y*st;
            y = y*ct + x*st;
            x = c;
            v = x;
         }
         else
            v = y;
      }
      col[n] = at + q;
      val[n++] = (1 - w)*v;
      col[n] = at + S + q;
      val[n++] = w*v;
   }
   if ( map.lines.length > 0 && rho > map.eps - MLR_MAP_ARM_MARGIN && rho < 1 + MLR_MAP_ARM_MARGIN )
   {
      const along = Math.min( 1, Math.max( 0, (rho - map.eps)/(1 - map.eps) ) );
      const first = map.rings.count*S;
      for ( let l = 0; l < map.lines.length; ++l )
      {
         const line = map.lines[l];
         const u = (rho*(st*line.c - ct*line.s) - line.p + MLR_MAP_ARM)*(MLR_MAP_ACROSS - 1)/(2*MLR_MAP_ARM);
         if ( !(u >= 0) || u >= MLR_MAP_ACROSS - 1 )
            continue;
         const i = Math.floor( u );
         const a = first + ((2*l + ((ct*line.c + st*line.s >= 0) ? 0 : 1))*MLR_MAP_ACROSS + i)*2;
         for ( let q = 0; q < 2; ++q )
         {
            const g = (q === 0) ? 1 - u + i : u - i;
            col[n] = a + 2*q;
            val[n++] = g*(1 - along);
            col[n] = a + 2*q + 1;
            val[n++] = g*along;
         }
      }
   }
   return n;
}

/*
 * What a map multiplies the light by at a point ( MLRMapTerms() ), never below 0.
 */
var s_MLRMapCol = new Int32Array( MLR_MAP_TERMS );
var s_MLRMapVal = new Float64Array( MLR_MAP_TERMS );

function MLRMapFactor( map, rho, ct, st )
{
   const n = MLRMapTerms( map, rho, ct, st, s_MLRMapCol, s_MLRMapVal );
   let f = 1;
   for ( let k = 0; k < n; ++k )
      f += s_MLRMapVal[k]*map.values[s_MLRMapCol[k]];
   return (f > 0) ? f : 0;
}

/*
 * The interior factor of a pixel for a disc renderer: the template of
 * interior { tpl, dx, dy } (dx, dy: the order's outward unit direction in
 * pupil space) at the pupil offset (da, db) of the pixel and dist = |(da,
 * db)|.
 */
function MLRInteriorFactor( interior, da, db, dist, NA )
{
   if ( !(dist > 0) )
      return MLRInteriorValue( interior.tpl, 0, 1, 0 );
   const ct = (da*interior.dx + db*interior.dy)/dist;
   const st = (db*interior.dx - da*interior.dy)/dist;
   return MLRInteriorValue( interior.tpl, dist/NA, ct, st );
}

/*
 * D113: the value of a rings table at the pupil radius rho and the image
 * azimuth phi of the pupil offset (cp = cos phi, sp = sin phi): linear
 * between the bins' centres (rho0 + k step) and between the sectors'
 * middles, periodic in phi; 0 outside the bins. table: { rho0, step, count,
 * sectors, values: Float32Array( sectors x count ) }.
 */
function MLRRingValue( table, rho, cp, sp )
{
   let t = (rho - table.rho0)/table.step;
   if ( !(t >= 0) || t > table.count - 1 )
      return 0;
   let k = Math.floor( t );
   if ( k > table.count - 2 )
      k = table.count - 2;
   const w = t - k;
   const S = table.sectors;
   let a = Math.atan2( sp, cp );
   if ( a < 0 )
      a += 2*Math.PI;
   let u = a*S/(2*Math.PI) - 0.5;
   let j0 = Math.floor( u );
   const fw = u - j0;
   j0 = (j0 + S) % S;
   const j1 = (j0 + 1) % S;
   const V = table.values;
   const n = table.count;
   const v0 = V[j0*n + k] + w*(V[j0*n + k + 1] - V[j0*n + k]);
   const v1 = V[j1*n + k] + w*(V[j1*n + k + 1] - V[j1*n + k]);
   return v0 + fw*(v1 - v0);
}

/*
 * M11d (design 7.26, D113): a disc pixel with its table and its own rings
 * (interior.rings, MLRRingValue()): with c the value before the interior
 * factor (coverage x vane shadows x the cos^4 factor) and cov the edge
 * coverage, max( 0, c T + ( c/cov ) min( 1, 2 cov ) ring ): the rings sit
 * inside the disc's amplitude and under its vane shadows, at full strength
 * on the lit side of an edge and fading to nothing across its dark side.
 */
function MLRInteriorRingsPixel( interior, c, cov, da, db, dist, NA )
{
   const T = MLRInteriorFactor( interior, da, db, dist, NA );
   const ring = (dist > 0) ? MLRRingValue( interior.rings, dist/NA, da/dist, db/dist ) : MLRRingValue( interior.rings, 0, 1, 0 );
   const v = c*T + (c/cov)*Math.min( 1, 2*cov )*ring;
   return (v > 0) ? v : 0;
}

/*
 * The capture mode of a template (the fit of MLRInterior.js): instead of
 * drawing, the renderer hands each pixel it would draw to
 * interior.tpl.capture( q, w, rho, ct, st ): the tile index, the value the
 * pixel would get without an interior (weight x coverage x vanes x the
 * pupil terms), and its pupil coordinates. Returns 0 (nothing is drawn).
 */
function MLRInteriorCapture( interior, q, w, da, db, dist, NA )
{
   if ( !(dist > 0) )
      interior.tpl.capture( q, w, 0, 1, 0 );
   else
      interior.tpl.capture( q, w, dist/NA, (da*interior.dx + db*interior.dy)/dist, (db*interior.dx - da*interior.dy)/dist );
   return 0;
}

/*
 * D32 (M10b, warped images): the edge alignment of one disc, as the factor
 * that moves its pupil offset (da, db) radially, so that the disc's own
 * edges, measured at radii 1 + dOut( psi ) and eps + dHole( psi ), land on
 * the model's 1 and eps. align: { outer, hole: Fourier coefficients in
 * pupil radii, [ c0, c1, s1, c2, s2 ] of the image-axis azimuth psi; eps }.
 * Linear between the edges, a scale inside the hole (or the disc), a shift
 * outside. Edges, vanes, the template and the profile all follow.
 */
function MLRAlignFactor( align, da, db, NA )
{
   const dist = Math.sqrt( da*da + db*db );
   if ( !(dist > 0) )
      return 1;
   const rho = dist/NA;
   const cp = da/dist;
   const sp = db/dist;
   const c2 = cp*cp - sp*sp;
   const s2 = 2*sp*cp;
   const o = align.outer;
   const rOut = 1 + o[0] + o[1]*cp + o[2]*sp + o[3]*c2 + o[4]*s2;
   const eps = align.eps;
   let r;
   if ( rho >= rOut )
      r = rho - rOut + 1;
   else if ( eps > 0 )
   {
      const h = align.hole;
      const rIn = eps + h[0] + h[1]*cp + h[2]*sp + h[3]*c2 + h[4]*s2;
      r = (rho <= rIn) ? rho*eps/rIn : eps + (rho - rIn)*(1 - eps)/(rOut - rIn);
   }
   else
      r = rho/rOut;
   return r/rho;
}

/*
 * M10c (design 7.20, "The four controls"): the factor P of one reflection's
 * own terms at the pupil offset (da, db): ( u, v ) = ( da, db )/NA, scaled
 * back to rho = 1 past the rim so that P does not grow in the edge tail.
 * own: { sx, sy, bowl, axx, axy, epsilon } (MLRAdjustReflectionTerms()).
 * M11n (design 7.31, D188): with rim (not 0) and rimSigma (pupil radii),
 * P times the rim band 1 + rim exp( -1/2 ((rho - 1)/rimSigma)^2 ), floored
 * at 0, rho taken before the clamp (the pupil radius after the alignment);
 * without rim P is computed as before, bit for bit.
 */
function MLROwnFactor( own, da, db, NA )
{
   let u = da/NA;
   let v = db/NA;
   let r2 = u*u + v*v;
   let band = 1;
   if ( own.rim !== undefined && own.rim !== 0 )
   {
      // past 8 sigma the band is 1 to 1e-14: not computed there
      const lo = 1 - 8*own.rimSigma;
      const hi = 1 + 8*own.rimSigma;
      if ( r2 < hi*hi && (lo <= 0 || r2 > lo*lo) )
      {
         const z = (Math.sqrt( r2 ) - 1)/own.rimSigma;
         band = 1 + own.rim*Math.exp( -0.5*z*z );
         if ( !(band > 0) )
            band = 0;
      }
   }
   if ( r2 > 1 )
   {
      const k = 1/Math.sqrt( r2 );
      u *= k;
      v *= k;
      r2 = 1;
   }
   const e2 = (own.epsilon > 0) ? own.epsilon*own.epsilon : 0;
   const P = 1 + own.sx*u + own.sy*v + own.bowl*(2*r2 - 1 - e2)/(1 - e2) + own.axx*(u*u - v*v) + 2*own.axy*u*v;
   return (band === 1) ? P : P*band;
}

/*
 * M11n (design 7.31, D189, D191): an alignment record (D32) for one
 * reflection: fitted (the fit's record of the order, or null) with this
 * reflection's own values added: edge (disc radii) on outer[0], Hole moved
 * (hx, hy image px) as the hole's first harmonic hx/R, hy/R. The move's
 * length is held to half the annulus's width, (1 - eps) R/2. D309 (design
 * 7.45): hs, Hole size (disc radii, absent: 0), on hole[0], so that the hole
 * keeps a tenth of the radius and the ring a fifth. A new record { tx, ty,
 * outer, hole }; the fitted one is not changed.
 */
function MLRAlignWithOwn( fitted, edge, hx, hy, R, eps, hs )
{
   const outer = (fitted !== null && fitted !== undefined) ? Array.from( fitted.outer ) : [ 0, 0, 0, 0, 0 ];
   const hole = (fitted !== null && fitted !== undefined) ? Array.from( fitted.hole ) : [ 0, 0, 0, 0, 0 ];
   outer[0] += edge;
   let x = hx;
   let y = hy;
   const length = Math.hypot( x, y );
   const most = 0.5*(1 - ((eps > 0) ? eps : 0))*R;
   if ( length > most )
   {
      x *= most/length;
      y *= most/length;
   }
   if ( R > 0 )
   {
      hole[1] += x/R;
      hole[2] += y/R;
   }
   if ( hs !== undefined && hs !== 0 && eps > 0 )
      hole[0] = Math.max( Math.min( 0, 0.1 - eps ), Math.min( Math.max( 0, 0.8 + outer[0] - eps ), hole[0] + hs ) );
   return { tx: (fitted !== null && fitted !== undefined) ? fitted.tx : 0, ty: (fitted !== null && fitted !== undefined) ? fitted.ty : 0,
            outer, hole };
}

/*
 * M11n (design 7.31, D188 to D191): one reflection's edge values put into
 * the options o of MLRRenderOrder() for order (m,n) of geometry. t: its
 * terms (MLRAdjustReflectionTerms(); nothing is done unless t.edges).
 * Soft edge in quadrature on o.edgeWidth, and on a fitted hole-edge width
 * (holeEdgeWidth); the rim on o.own (MLROwnFactor()); Outer edge, Hole
 * size and Hole moved as the order's alignment (align: MLRAlignWithOwn() on the fitted
 * record). parts: { soft, rim, align } (each true when absent; the outline
 * and the geometry-only renders take the alignment alone). Returns o.
 */
function MLRReflectionEdgeOptions( o, t, geometry, m, n, parts )
{
   if ( t === null || t === undefined || t.edges !== true )
      return o;
   const R = geometry.R0;
   if ( !(R > 0) )
      return o;
   const Part = name => parts === undefined || parts === null || parts[name] !== false;
   if ( Part( "soft" ) && t.soft > 0 )
   {
      const s = t.soft*R;
      const w = (o.edgeWidth > 0) ? o.edgeWidth : 0;
      o.edgeWidth = Math.sqrt( w*w + s*s );
      if ( geometry.holeEdgeWidth >= 0 )
         o.holeEdgeWidth = Math.sqrt( geometry.holeEdgeWidth*geometry.holeEdgeWidth + s*s );
   }
   if ( Part( "rim" ) && t.rim !== 0 )
      o.own = Object.assign( (o.own !== undefined && o.own !== null) ? Object.assign( {}, o.own ) :
                             { sx: 0, sy: 0, bowl: 0, axx: 0, axy: 0, epsilon: geometry.epsilon },
                             { rim: t.rim,
                               rimSigma: Math.max( MLR_REFLECTION_RIM_SIGMA*((o.edgeWidth > 0) ? o.edgeWidth : 0),
                                                   MLR_REFLECTION_RIM_MIN_PX )/R } );
   if ( Part( "align" ) && (t.edge !== 0 || t.hx !== 0 || t.hy !== 0 || (t.hs !== undefined && t.hs !== 0)) )
      o.align = MLRAlignWithOwn( MLRAlignOf( geometry, m, n ), t.edge, t.hx, t.hy, R, geometry.epsilon, t.hs );
   return o;
}

/*
 * The alignment of order (m,n) in geometry.align ({ "m,n": { tx, ty (px),
 * outer, hole (pupil radii) } }), or null.
 */
function MLRAlignOf( geometry, m, n )
{
   const align = geometry.align;
   if ( align === undefined || align === null )
      return null;
   const a = align[m + "," + n];
   return (a !== undefined && a !== null) ? a : null;
}

// ----------------------------------------------------------------------------
// M10f (design 7.24): vane lines per disc and arm
// ----------------------------------------------------------------------------

var MLR_VANE_TABLE_CACHE = new WeakMap();

/*
 * MLRVaneTable() kept per profile object for each cell, softening and blur
 * drawn (the table is the same for every order and every render at them).
 */
function MLRVaneTableCached( profile, cell, soften, extra )
{
   let tables = MLR_VANE_TABLE_CACHE.get( profile );
   if ( tables === undefined )
   {
      tables = new Map();
      MLR_VANE_TABLE_CACHE.set( profile, tables );
   }
   const key = cell.toPrecision( 9 ) + "|" + soften.toPrecision( 9 ) + "|" + extra.toPrecision( 9 );
   let t = tables.get( key );
   if ( t === undefined )
   {
      t = MLRVaneTable( profile, cell, soften, extra );
      tables.set( key, t );
   }
   return t;
}

/*
 * The vane lines of order (m,n) as its disc renderer reads them (design
 * 7.24, "Rendering"): { t0 (radii, per arm: 2q where the coordinate along
 * line q is >= 0, 2q + 1 where it is < 0), placed, table, wide, strength,
 * stretch }, or null (M10d's shadow on the centre lines). vanes: as drawn
 * (the controls applied); al: the order's alignment or null, whose
 * translation is taken out of the stored offsets (D85); edgeWidth: px.
 */
function MLRVaneLinesOf( geometry, vanes, m, n, tile, edgeWidth, al, NA )
{
   const vl = geometry.vaneLines;
   if ( vl === undefined || vl === null || vanes === null || vanes.mode === "mask" || !(vanes.width > 0) )
      return null;
   const lines = vanes.anglesDeg.length;
   const key = m + "," + n;
   const offsets = (vl.offsets !== undefined && vl.offsets !== null) ? vl.offsets[key] : undefined;
   const placed = (vl.placed !== undefined && vl.placed !== null) ? vl.placed[key] : undefined;
   const R = geometry.K*NA;
   const t0 = new Float64Array( 2*lines );
   const beside = MLRVaneOffsets( vanes );
   const on = [];
   for ( let q = 0; q < lines; ++q )
   {
      const a = vanes.anglesDeg[q]*Math.PI/180;
      const shift = (al !== null) ? (-al.tx*Math.sin( a ) + al.ty*Math.cos( a ))/R : 0;
      for ( const arm of [ 2*q, 2*q + 1 ] )
      {
         const use = offsets !== undefined && placed !== undefined && placed[arm] === true && arm < offsets.length;
         // (D292: the offsets are measured from the shifted line)
         t0[arm] = beside[q] + (use ? offsets[arm] - shift : 0);
         on.push( use );
      }
   }
   const cell = tile.scale/R;
   if ( vl.profile !== undefined && vl.profile !== null )
   {
      const soften = (vl.soften > 0) ? vl.soften : 0;
      const table = MLRVaneTableCached( vl.profile, cell, soften, 0 );
      const wide = (vl.blurUnplaced > 0) ? MLRVaneTableCached( vl.profile, cell, soften, vl.blurUnplaced ) : table;
      return { t0, placed: on, table, wide, strength: (vl.strength >= 0) ? vl.strength : 1,
               stretch: (vl.stretch > 0) ? vl.stretch : 1 };
   }
   // the family (the controls are in vanes) with the disc edge's ramp
   const W = Math.sqrt( tile.scale*tile.scale + edgeWidth*edgeWidth );
   const table = MLRVaneFamilyTable( vanes, W/R );
   return { t0, placed: on, table, wide: table, strength: 1, stretch: 1 };
}

/*
 * D294 (design 7.40): the lines of a vane description whose blur keeps the
 * shadow's light, on a disc of radius R px drawn with edges edgeWidth px
 * wide: the family's table on the (shifted) lines, in the form
 * MLRVaneLinesOf() gives a lattice's. The last table is kept: every disc of
 * a pattern asks for the same one, and on a coarse grid it costs more than
 * the disc.
 */
var s_MLRVaneBlurTable = null;

function MLRVaneBlurLines( vanes, tile, R, edgeWidth )
{
   const p = MLRVaneOffsets( vanes );
   const t0 = new Float64Array( 2*p.length );
   const placed = [];
   for ( let q = 0; q < p.length; ++q )
   {
      t0[2*q] = p[q];
      t0[2*q + 1] = p[q];
      placed.push( true, true );
   }
   const w = Math.sqrt( tile.scale*tile.scale + edgeWidth*edgeWidth )/R;
   const last = s_MLRVaneBlurTable;
   let table;
   if ( last !== null && last.w === w && last.width === vanes.width && last.depth === vanes.depth && last.flank === vanes.flank &&
        last.blur === vanes.blur )
      table = last.table;
   else
   {
      table = MLRVaneFamilyTable( vanes, w );
      s_MLRVaneBlurTable = { w, width: vanes.width, depth: vanes.depth, flank: vanes.flank, blur: vanes.blur, table };
   }
   return { t0, placed, table, wide: table, strength: 1, stretch: 1 };
}

/*
 * The factor of the vane lines on a disc pixel at pupil offset (u, v) (in
 * disc radii along the image axes): the product over the lines of
 * 1 + strength ( T( d/stretch ) - 1 ), d the distance from the pixel's arm's
 * own line, T its table (the blurred one for an arm that is not placed).
 */
function MLRVaneLinesFactor( vl, vaneNx, vaneNy, count, u, v )
{
   let f = 1;
   for ( let q = 0; q < count; ++q )
   {
      const along = u*vaneNy[q] - v*vaneNx[q];
      const arm = (along >= 0) ? 2*q : 2*q + 1;
      let d = u*vaneNx[q] + v*vaneNy[q] - vl.t0[arm];
      if ( d < 0 )
         d = -d;
      const x = d/vl.stretch;
      const table = vl.placed[arm] ? vl.table : vl.wide;
      if ( x >= table.end )
         continue;
      const g = 1 + vl.strength*(MLRVaneTableAt( table, x ) - 1);
      if ( !(g > 0) )
         return 0;
      f *= g;
   }
   return f;
}

/*
 * The template of order (m,n) in geometry.interior ({ orders: { "m,n":
 * template } }), or null (the ramp).
 */
function MLRInteriorTemplateOf( geometry, m, n )
{
   const interior = geometry.interior;
   if ( interior === undefined || interior === null || interior.orders === undefined )
      return null;
   const t = interior.orders[m + "," + n];
   return (t !== undefined && t !== null) ? t : null;
}

/*
 * A template equal to a linear ramp 1 + g rho cos psi (the M9b interior of
 * a class with gradient g) on count knots from rho0 by step: the fallback
 * and the test of the template path (it renders as the ramp does).
 */
function MLRInteriorFromRamp( g, rho0, step, count, harmonics )
{
   const H = (harmonics > 0) ? harmonics : 1;
   const stride = 2*H + 1;
   const coef = new Float64Array( count*stride );
   for ( let k = 0; k < count; ++k )
   {
      coef[k*stride] = 1;
      coef[k*stride + 1] = g*(rho0 + k*step);
   }
   return { rho0, step, count, harmonics: H, coef, mirror: false };
}

// ----------------------------------------------------------------------------
// Discs
// ----------------------------------------------------------------------------

/*
 * Full-resolution bounding box of the disc of pupil radius NA about the
 * direction (ca, cb), relative to the star: { minX, maxX, minY, maxY }, or
 * null when part of its edge does not propagate (the box is then unbounded).
 */
var s_MLRBoxCos = null;
var s_MLRBoxSin = null;

function MLRDiscBoundingBox( K, NA, ca, cb )
{
   let minX = Infinity;
   let maxX = -Infinity;
   let minY = Infinity;
   let maxY = -Infinity;
   // the edge directions, computed once (M7, for speed: the same values)
   if ( s_MLRBoxCos === null )
   {
      s_MLRBoxCos = new Float64Array( MLR_BBOX_EDGE_SAMPLES );
      s_MLRBoxSin = new Float64Array( MLR_BBOX_EDGE_SAMPLES );
      for ( let k = 0; k < MLR_BBOX_EDGE_SAMPLES; ++k )
      {
         const t = 2*Math.PI*k/MLR_BBOX_EDGE_SAMPLES;
         s_MLRBoxCos[k] = Math.cos( t );
         s_MLRBoxSin[k] = Math.sin( t );
      }
   }
   const cosT = s_MLRBoxCos;
   const sinT = s_MLRBoxSin;
   // the plate map of MLRPlateMap(), inlined (no allocation per point)
   for ( let k = 0; k < MLR_BBOX_EDGE_SAMPLES; ++k )
   {
      const a = ca + NA*cosT[k];
      const b = cb + NA*sinT[k];
      const g2 = 1 - a*a - b*b;
      if ( !(g2 > 0) )
         return null;
      const f = K/Math.sqrt( g2 );
      const x = f*a;
      const y = f*b;
      if ( x < minX )
         minX = x;
      if ( x > maxX )
         maxX = x;
      if ( y < minY )
         minY = y;
      if ( y > maxY )
         maxY = y;
   }
   return { minX, maxX, minY, maxY };
}

/*
 * Adds weight x disc to out (a Float32Array of the tile size) for the pupil
 * disc of radius NA about the direction (ca, cb), returned by a reflector of
 * plate constant K, for a star at full-resolution (star.x, star.y).
 *
 * options: epsilon (central obstruction, 0), edgeWidth (full-resolution
 *          pixels, 0), profile (pupil profile table or null),
 *          vanes ({ anglesDeg[], width } or null), gradient (g, 0) and
 *          gradientDirection ({ x, y } unit vector in pupil space) of the
 *          pupil terms in the file header, rangeOut (an object that receives
 *          the tile range { i0, i1, j0, j1 } that was scanned), reach (M11d:
 *          the room beyond the ramp of MLRPupilEdgeCoverage(), { outer,
 *          hole }, or null; the vane shadows' own edges are not stretched).
 * Returns the number of pixels touched.
 */
function MLRRenderDiscInto( out, tile, star, K, NA, ca, cb, weight, options )
{
   MLRHeartbeat();
   const epsilon = MLROption( options, "epsilon", 0 );
   const edgeWidth = MLROption( options, "edgeWidth", 0 );
   const profile = MLROption( options, "profile", null );
   const vanes = MLROption( options, "vanes", null );
   // M10f (design 7.24): the order's vane lines (MLRVaneLinesOf()), or null
   let vaneLines = MLROption( options, "vaneLines", null );
   const gradient = MLROption( options, "gradient", 0 );
   const direction = MLROption( options, "gradientDirection", null );
   // M10b: an interior template replaces the profile and the ramp
   const interior = MLROption( options, "interior", null );
   // D32: the disc's edge alignment (warped images)
   const align = MLROption( options, "align", null );
   // M10c: the reflection's own slope and shape (design 7.20)
   const own = MLROption( options, "own", null );
   const alignMargin = (align !== null) ? align.marginPx : 0;
   const rangeOut = MLROption( options, "rangeOut", null );
   // M11d (design 7.26, D108): the dark side of each edge stretched
   const room = MLROption( options, "reach", null );
   const roomOut = (room !== null && room.outer > 1) ? room.outer : 1;
   const roomHole = (room !== null && room.hole > 1) ? room.hole : 1;
   const warp = MLROption( options, "kappa", null );
   const hasKappa = warp !== null && warp.k !== 0;
   // the pupil terms of M9b (edge tail, hole-edge width, cos^4, reflector
   // tilt) take a path of their own, so this one is unchanged bit for bit
   const general = MLROption( options, "general", null );
   // D294: a shadow whose blur keeps its light is drawn from its table, on
   // every path below
   if ( vaneLines === null && vanes !== null && vanes.width > 0 && vanes.mode !== "mask" && MLRVaneBlurKept( vanes ) )
   {
      vaneLines = MLRVaneBlurLines( vanes, tile, K*NA, edgeWidth );
      options = Object.assign( {}, options, { vaneLines } );
   }
   if ( general !== null )
      return MLRRenderDiscGeneral( out, tile, star, K, NA, ca, cb, weight, options, general, hasKappa ? warp : null );
   if ( hasKappa )
      return MLRRenderDiscWarped( out, tile, star, K, NA, ca, cb, weight, options, warp );
   const scale = tile.scale;
   const W = Math.sqrt( scale*scale + edgeWidth*edgeWidth );
   const xs = star.x;
   const ys = star.y;
   const K2 = K*K;

   // vane lines as unit normals (pupil space) and the half-width in rho units
   let vaneCount = 0;
   let vaneHalf = 0;
   let vaneCore = 0;
   let vaneDepth = 1;
   let vaneFlank = 0;
   let vaneNx = null;
   let vaneNy = null;
   let vaneP = null;
   if ( vanes !== null && vanes.width > 0 && vanes.anglesDeg.length > 0 )
   {
      vaneCount = vanes.anglesDeg.length;
      vaneHalf = vanes.width;
      const isMask = vanes.mode === "mask";
      vaneCore = isMask ? 2*vaneHalf : vaneHalf;
      vaneDepth = isMask ? 1 : ((vanes.depth >= 0) ? vanes.depth : 1);
      vaneFlank = isMask ? 0 : ((vanes.flank > 0) ? vanes.flank : 0);
      vaneNx = new Float64Array( vaneCount );
      vaneNy = new Float64Array( vaneCount );
      for ( let v = 0; v < vaneCount; ++v )
      {
         const t = vanes.anglesDeg[v]*Math.PI/180;
         vaneNx[v] = -Math.sin( t );
         vaneNy[v] = Math.cos( t );
      }
      // D292: the lines' distance from the disc's middle (0 without a shift)
      vaneP = MLRVaneOffsets( vanes );
   }
   const hasGradient = interior === null && gradient !== 0 && direction !== null;
   const ex = hasGradient ? direction.x : 0;
   const ey = hasGradient ? direction.y : 0;

   // the tile pixels that can be reached
   let i0 = 0;
   let i1 = tile.width - 1;
   let j0 = 0;
   let j1 = tile.height - 1;
   const box = MLRDiscBoundingBox( K, NA, ca, cb );
   if ( box !== null )
   {
      const extent = Math.max( box.maxX - box.minX, box.maxY - box.minY );
      const margin = W + 2 + 1e-3*extent + alignMargin + (roomOut - 1)*W;
      const half = (scale - 1)/2;
      i0 = Math.max( i0, Math.floor( (xs + box.minX - margin - half)/scale - tile.x0 ) );
      i1 = Math.min( i1, Math.ceil( (xs + box.maxX + margin - half)/scale - tile.x0 ) );
      j0 = Math.max( j0, Math.floor( (ys + box.minY - margin - half)/scale - tile.y0 ) );
      j1 = Math.min( j1, Math.ceil( (ys + box.maxY + margin - half)/scale - tile.y0 ) );
   }
   if ( rangeOut !== null )
   {
      rangeOut.i0 = i0;
      rangeOut.i1 = i1;
      rangeOut.j0 = j0;
      rangeOut.j1 = j1;
   }

   // |grad rho| <= 1/(K NA) everywhere (the inverse plate map contracts by
   // at least 1/r <= 1/K), so a pixel farther than W/(2 K NA) in rho from an
   // edge has coverage exactly 0 or 1 and needs no gradient: the ramp, and
   // with it |grad rho|, is computed only near the edges (M6, for speed; the
   // values are those of MLRPupilEdgeCoverage()).
   const ramp = 1.000001*W/(2*K*NA);
   const half0 = (scale - 1)/2;
   const sqrt = Math.sqrt;
   const hasProfile = interior === null && profile !== null;
   const hasHole = epsilon > 0;
   // The zone tests on rho are made on the squared distance (M7, for speed:
   // no square root away from the edges). A pixel whose zone the rounding of
   // the two forms puts differently lies within an ulp of a zone boundary,
   // where the edge ramp is clamped to the interior value (0 or 1) anyway,
   // because the ramp half-width W g/2 < ramp; so the output is unchanged.
   const NA2 = NA*NA;
   // M11d: the dark sides reach rampOut and rampHole (ramp without room;
   // the vane blocks keep ramp)
   const rampOut = ramp*roomOut;
   const rampHole = ramp*roomHole;
   const skip2 = NA2*(1 + rampOut)*(1 + rampOut);
   const inner2 = (1 - ramp > 0) ? NA2*(1 - ramp)*(1 - ramp) : -1;
   const holeOut2 = hasHole ? NA2*(epsilon + ramp)*(epsilon + ramp) : 0;
   const holeIn2 = (hasHole && epsilon - rampHole > 0) ? NA2*(epsilon - rampHole)*(epsilon - rampHole) : -1;
   let touched = 0;
   for ( let j = j0; j <= j1; ++j )
   {
      const Y = (tile.y0 + j)*scale + half0 - ys;
      const row = j*tile.width;
      const YY = Y*Y;
      for ( let i = i0; i <= i1; ++i )
      {
         const X = (tile.x0 + i)*scale + half0 - xs;
         const r2 = X*X + YY + K2;
         const r = sqrt( r2 );
         let da = X/r - ca;
         let db = Y/r - cb;
         if ( align !== null )
         {
            const af = MLRAlignFactor( align, da, db, NA );
            da *= af;
            db *= af;
         }
         const d2 = da*da + db*db;
         if ( d2 >= skip2 )
            continue;
         let g = -1;
         let c;
         let dist = -1;
         let rho = -1;
         if ( d2 <= inner2 && (!hasHole || d2 >= holeOut2 || d2 <= holeIn2) )
            c = (hasHole && d2 <= holeIn2) ? 0 : 1;
         else
         {
            dist = sqrt( d2 );
            rho = dist/NA;
            // |grad rho| = |J' v|/NA, J the Jacobian of the inverse plate
            // map, v the unit vector from the order centre:
            // J'v = v/r - X (X.v)/r^3.
            if ( dist > 0 )
            {
               const va = da/dist;
               const vb = db/dist;
               const xv = (X*va + Y*vb)/(r2*r);
               const ga = va/r - X*xv;
               const gb = vb/r - Y*xv;
               g = sqrt( ga*ga + gb*gb )/NA;
            }
            else
               g = 1/(r*NA);
            const gW = g*W;
            let outer = (roomOut !== 1 && rho > 1) ? 0.5 - (rho - 1)/(gW*roomOut) : 0.5 - (rho - 1)/gW;
            outer = (outer < 0) ? 0 : ((outer > 1) ? 1 : outer);
            if ( hasHole )
            {
               let hole = (roomHole !== 1 && rho < epsilon) ? 0.5 - (rho - epsilon)/(gW*roomHole) : 0.5 - (rho - epsilon)/gW;
               hole = (hole < 0) ? 0 : ((hole > 1) ? 1 : hole);
               c = outer - hole;
               if ( !(c > 0) )
                  c = 0;
            }
            else
               c = outer;
         }
         const cov = c;
         if ( c > 0 )
         {
            if ( vaneCount > 0 && vaneLines !== null )
            {
               const f = MLRVaneLinesFactor( vaneLines, vaneNx, vaneNy, vaneCount, da/NA, db/NA );
               c = (f > 0) ? c*f : 0;
            }
            else if ( vaneCount > 0 )
            {
               const u = da/NA;
               const v = db/NA;
               for ( let q = 0; q < vaneCount && c > 0; ++q )
               {
                  let d = u*vaneNx[q] + v*vaneNy[q] - vaneP[q];
                  if ( d < 0 )
                     d = -d;
                  // core coverage (d < core) and flank-zone coverage (d < 2 h)
                  const e1 = d - vaneCore;
                  const e2 = d - 2*vaneHalf;
                  let cc = (e1 >= ramp) ? 0 : ((e1 <= -ramp) ? 1 : -1);
                  let cf = (vaneFlank > 0) ? ((e2 >= ramp) ? 0 : ((e2 <= -ramp) ? 1 : -1)) : 0;
                  if ( cc === 0 && cf === 0 )
                     continue;
                  if ( (cc < 0 || cf < 0) && g < 0 )
                  {
                     if ( dist < 0 )
                        dist = sqrt( d2 );
                     if ( dist > 0 )
                     {
                        const va = da/dist;
                        const vb = db/dist;
                        const xv = (X*va + Y*vb)/(r2*r);
                        const ga = va/r - X*xv;
                        const gb = vb/r - Y*xv;
                        g = sqrt( ga*ga + gb*gb )/NA;
                     }
                     else
                        g = 1/(r*NA);
                  }
                  if ( cc < 0 )
                  {
                     cc = 0.5 - e1/(g*W);
                     cc = (cc < 0) ? 0 : ((cc > 1) ? 1 : cc);
                  }
                  if ( cf < 0 )
                  {
                     cf = 0.5 - e2/(g*W);
                     cf = (cf < 0) ? 0 : ((cf > 1) ? 1 : cf);
                  }
                  const f = 1 - vaneDepth*cc + vaneFlank*(cf - cc);
                  c = (f > 0) ? c*f : 0;
               }
            }
            if ( hasGradient && c > 0 )
            {
               const f = 1 + gradient*(da*ex + db*ey)/NA;
               c *= (f > 0) ? f : 0;
            }
            if ( interior !== null && c > 0 )
            {
               if ( dist < 0 )
                  dist = sqrt( d2 );
               if ( interior.tpl.capture !== undefined )
                  c = MLRInteriorCapture( interior, row + i, weight*c, da, db, dist, NA );
               else if ( interior.rings !== undefined )
                  c = MLRInteriorRingsPixel( interior, c, cov, da, db, dist, NA );
               else
               {
                  const f = MLRInteriorFactor( interior, da, db, dist, NA );
                  c *= (f > 0) ? f : 0;
               }
            }
         }
         if ( c > 0 )
         {
            if ( hasProfile && rho < 0 )
            {
               dist = sqrt( d2 );
               rho = dist/NA;
            }
            if ( own !== null )
            {
               const pf = MLROwnFactor( own, da, db, NA );
               c *= (pf > 0) ? pf : 0;
            }
            out[row + i] += weight*c*(hasProfile ? MLRPupilProfile( rho, profile ) : 1);
            ++touched;
         }
      }
   }
   return touched;
}

// ----------------------------------------------------------------------------
// Pattern distortion (design revision 7, section 4.2)
// ----------------------------------------------------------------------------

/*
 * The radial point map of the pattern distortion kappa about the pattern
 * centre: an undistorted point at distance r0 = K t from the centre lands at
 *
 *    r = K t ( 1 + kappa ( t^2 - t1^2 ) ),     t1 = s/sqrt( 1 - s^2 ),
 *
 * so orders at the first-order distance stay put. MLRKappaForward() returns
 * r/r0 for t; MLRKappaInverse() returns t for r/K (Newton from t = r/K;
 * three steps, which converge to below 1e-8 for |kappa| <= 0.5 and t <= 1.2;
 * the design names two, which leave up to 0.6 px at t = 1). The map is
 * monotone while 1 + kappa ( 3 t^2 - t1^2 ) > 0; beyond a fold the inverse
 * is clamped.
 */
function MLRKappaFactor( k, t1, t )
{
   return 1 + k*(t*t - t1*t1);
}

function MLRKappaInverse( k, t1, u )
{
   let t = u;
   for ( let i = 0; i < 3; ++i )
   {
      const f = t*(1 + k*(t*t - t1*t1)) - u;
      let fp = 1 + k*(3*t*t - t1*t1);
      if ( fp < 0.05 )
         fp = 0.05;
      t -= f/fp;
      if ( t < 0 )
         t = 0;
   }
   return t;
}

/*
 * The kappa descriptor of a lattice geometry for a star { a0, b0 }: { k, t1,
 * cx, cy } (cx, cy the pattern centre relative to the star, px), or null when
 * geometry.kappa is 0 or absent.
 */
function MLRKappaWarp( geometry, star )
{
   const k = geometry.kappa;
   if ( !(k > 0 || k < 0) || !(geometry.s > 0) )
      return null;
   const p = MLRPlateMap( star.a0 || 0, star.b0 || 0, geometry.K );
   return { k, t1: geometry.s/Math.sqrt( 1 - geometry.s*geometry.s ), cx: p.x, cy: p.y };
}

/*
 * The disc of MLRRenderDiscInto() drawn through the kappa point map (design
 * section 4.2): each pixel is mapped back to its undistorted position and
 * evaluated there; the edge ramp uses the gradient of rho through the
 * Jacobian of the map (radial factor 1/F'(t), tangential r0/r), so a ramp
 * keeps its width in output pixels. Same options and result as
 * MLRRenderDiscInto(); kept separate so that the kappa = 0 path is unchanged
 * bit for bit.
 */
function MLRRenderDiscWarped( out, tile, star, K, NA, ca, cb, weight, options, warp )
{
   const epsilon = MLROption( options, "epsilon", 0 );
   const edgeWidth = MLROption( options, "edgeWidth", 0 );
   const profile = MLROption( options, "profile", null );
   const vanes = MLROption( options, "vanes", null );
   // M10f (design 7.24): the order's vane lines (MLRVaneLinesOf()), or null
   const vaneLines = MLROption( options, "vaneLines", null );
   const gradient = MLROption( options, "gradient", 0 );
   const direction = MLROption( options, "gradientDirection", null );
   // M10b: an interior template replaces the profile and the ramp
   const interior = MLROption( options, "interior", null );
   // D32: the disc's edge alignment (warped images)
   const align = MLROption( options, "align", null );
   // M10c: the reflection's own slope and shape (design 7.20)
   const own = MLROption( options, "own", null );
   const alignMargin = (align !== null) ? align.marginPx : 0;
   const rangeOut = MLROption( options, "rangeOut", null );
   // M11d (design 7.26, D108): the dark side of each edge stretched
   const room = MLROption( options, "reach", null );
   const roomOut = (room !== null && room.outer > 1) ? room.outer : 1;
   const roomHole = (room !== null && room.hole > 1) ? room.hole : 1;
   const scale = tile.scale;
   const W = Math.sqrt( scale*scale + edgeWidth*edgeWidth );
   const xs = star.x;
   const ys = star.y;
   const K2 = K*K;
   const kk = warp.k;
   const t1 = warp.t1;
   const pcx = warp.cx;
   const pcy = warp.cy;

   let vaneCount = 0;
   let vaneHalf = 0;
   let vaneCore = 0;
   let vaneDepth = 1;
   let vaneFlank = 0;
   let vaneNx = null;
   let vaneNy = null;
   let vaneP = null;
   if ( vanes !== null && vanes.width > 0 && vanes.anglesDeg.length > 0 )
   {
      vaneCount = vanes.anglesDeg.length;
      vaneHalf = vanes.width;
      const isMask = vanes.mode === "mask";
      vaneCore = isMask ? 2*vaneHalf : vaneHalf;
      vaneDepth = isMask ? 1 : ((vanes.depth >= 0) ? vanes.depth : 1);
      vaneFlank = isMask ? 0 : ((vanes.flank > 0) ? vanes.flank : 0);
      vaneNx = new Float64Array( vaneCount );
      vaneNy = new Float64Array( vaneCount );
      for ( let v = 0; v < vaneCount; ++v )
      {
         const t = vanes.anglesDeg[v]*Math.PI/180;
         vaneNx[v] = -Math.sin( t );
         vaneNy[v] = Math.cos( t );
      }
      // D292: the lines' distance from the disc's middle (0 without a shift)
      vaneP = MLRVaneOffsets( vanes );
   }
   const hasGradient = interior === null && gradient !== 0 && direction !== null;
   const ex = hasGradient ? direction.x : 0;
   const ey = hasGradient ? direction.y : 0;

   // the bounding box of the warped disc: the edge samples mapped forward
   let i0 = 0;
   let i1 = tile.width - 1;
   let j0 = 0;
   let j1 = tile.height - 1;
   let stretch = 1;
   const box = MLRDiscBoundingBox( K, NA, ca, cb );
   if ( box !== null )
   {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let tMax = 0;
      for ( let k = 0; k < MLR_BBOX_EDGE_SAMPLES; ++k )
      {
         const th = 2*Math.PI*k/MLR_BBOX_EDGE_SAMPLES;
         const a = ca + NA*Math.cos( th );
         const b = cb + NA*Math.sin( th );
         const f = K/Math.sqrt( 1 - a*a - b*b );
         const dx = f*a - pcx;
         const dy = f*b - pcy;
         const r0 = Math.hypot( dx, dy );
         const t = r0/K;
         tMax = Math.max( tMax, t );
         const q = MLRKappaFactor( kk, t1, t );
         const x = pcx + dx*q;
         const y = pcy + dy*q;
         minX = Math.min( minX, x );
         maxX = Math.max( maxX, x );
         minY = Math.min( minY, y );
         maxY = Math.max( maxY, y );
      }
      // the largest stretch of rho over the disc (factors linear in t^2:
      // extremes at the ends of [0, tMax])
      for ( const t of [ 0, tMax ] )
      {
         const fp = Math.max( 0.05, 1 + kk*(3*t*t - t1*t1) );
         const fq = Math.max( 0.05, MLRKappaFactor( kk, t1, t ) );
         stretch = Math.max( stretch, 1/fp, 1/fq );
      }
      const extent = Math.max( maxX - minX, maxY - minY );
      const margin = W + 2 + 1e-3*extent + alignMargin + (roomOut - 1)*W*stretch;
      const half = (scale - 1)/2;
      i0 = Math.max( i0, Math.floor( (xs + minX - margin - half)/scale - tile.x0 ) );
      i1 = Math.min( i1, Math.ceil( (xs + maxX + margin - half)/scale - tile.x0 ) );
      j0 = Math.max( j0, Math.floor( (ys + minY - margin - half)/scale - tile.y0 ) );
      j1 = Math.min( j1, Math.ceil( (ys + maxY + margin - half)/scale - tile.y0 ) );
   }
   else
      stretch = 4;
   if ( rangeOut !== null )
   {
      rangeOut.i0 = i0;
      rangeOut.i1 = i1;
      rangeOut.j0 = j0;
      rangeOut.j1 = j1;
   }

   const ramp = 1.000001*W*stretch/(2*K*NA);
   const half0 = (scale - 1)/2;
   const sqrt = Math.sqrt;
   const hasProfile = interior === null && profile !== null;
   const hasHole = epsilon > 0;
   const NA2 = NA*NA;
   const rampOut = ramp*roomOut;
   const skip2 = NA2*(1 + rampOut)*(1 + rampOut);
   let touched = 0;
   for ( let j = j0; j <= j1; ++j )
   {
      const Yd = (tile.y0 + j)*scale + half0 - ys;
      const row = j*tile.width;
      for ( let i = i0; i <= i1; ++i )
      {
         const Xd = (tile.x0 + i)*scale + half0 - xs;
         // back through the point map about the pattern centre
         const dxp = Xd - pcx;
         const dyp = Yd - pcy;
         const rp = sqrt( dxp*dxp + dyp*dyp );
         let X = Xd;
         let Y = Yd;
         let wr = 1;
         let wt = 1;
         let kx = 1;
         let ky = 0;
         if ( rp > 0 )
         {
            const t = MLRKappaInverse( kk, t1, rp/K );
            const q = K*t/rp;
            X = pcx + dxp*q;
            Y = pcy + dyp*q;
            wr = 1/Math.max( 0.05, 1 + kk*(3*t*t - t1*t1) );
            wt = q;
            kx = dxp/rp;
            ky = dyp/rp;
         }
         const r2 = X*X + Y*Y + K2;
         const r = sqrt( r2 );
         let da = X/r - ca;
         let db = Y/r - cb;
         if ( align !== null )
         {
            const af = MLRAlignFactor( align, da, db, NA );
            da *= af;
            db *= af;
         }
         const d2 = da*da + db*db;
         if ( d2 >= skip2 )
            continue;
         const dist = sqrt( d2 );
         const rho = dist/NA;
         // |grad rho| through the map: J'v in undistorted space, then the
         // radial and tangential factors of the map's inverse
         let ga;
         let gb;
         if ( dist > 0 )
         {
            const va = da/dist;
            const vb = db/dist;
            const xv = (X*va + Y*vb)/(r2*r);
            ga = va/r - X*xv;
            gb = vb/r - Y*xv;
         }
         else
         {
            ga = 1/r;
            gb = 0;
         }
         const gr = (ga*kx + gb*ky)*wr;
         const gt = (gb*kx - ga*ky)*wt;
         const g = sqrt( gr*gr + gt*gt )/NA;
         const gW = g*W;
         let outer = (roomOut !== 1 && rho > 1) ? 0.5 - (rho - 1)/(gW*roomOut) : 0.5 - (rho - 1)/gW;
         outer = (outer < 0) ? 0 : ((outer > 1) ? 1 : outer);
         let c;
         if ( hasHole )
         {
            let hole = (roomHole !== 1 && rho < epsilon) ? 0.5 - (rho - epsilon)/(gW*roomHole) : 0.5 - (rho - epsilon)/gW;
            hole = (hole < 0) ? 0 : ((hole > 1) ? 1 : hole);
            c = outer - hole;
            if ( !(c > 0) )
               c = 0;
         }
         else
            c = outer;
         const cov = c;
         if ( c > 0 && vaneCount > 0 && vaneLines !== null )
         {
            const f = MLRVaneLinesFactor( vaneLines, vaneNx, vaneNy, vaneCount, da/NA, db/NA );
            c = (f > 0) ? c*f : 0;
         }
         else if ( c > 0 && vaneCount > 0 )
         {
            const u = da/NA;
            const v = db/NA;
            for ( let q = 0; q < vaneCount && c > 0; ++q )
            {
               let d = u*vaneNx[q] + v*vaneNy[q] - vaneP[q];
               if ( d < 0 )
                  d = -d;
               let cc = 0.5 - (d - vaneCore)/gW;
               cc = (cc < 0) ? 0 : ((cc > 1) ? 1 : cc);
               let cf = 0;
               if ( vaneFlank > 0 )
               {
                  cf = 0.5 - (d - 2*vaneHalf)/gW;
                  cf = (cf < 0) ? 0 : ((cf > 1) ? 1 : cf);
               }
               const f = 1 - vaneDepth*cc + vaneFlank*(cf - cc);
               c = (f > 0) ? c*f : 0;
            }
         }
         if ( hasGradient && c > 0 )
         {
            const f = 1 + gradient*(da*ex + db*ey)/NA;
            c *= (f > 0) ? f : 0;
         }
         if ( interior !== null && c > 0 )
         {
            if ( interior.tpl.capture !== undefined )
               c = MLRInteriorCapture( interior, row + i, weight*c, da, db, dist, NA );
            else if ( interior.rings !== undefined )
               c = MLRInteriorRingsPixel( interior, c, cov, da, db, dist, NA );
            else
            {
               const f = MLRInteriorFactor( interior, da, db, dist, NA );
               c *= (f > 0) ? f : 0;
            }
         }
         if ( c > 0 )
         {
            if ( own !== null )
            {
               const pf = MLROwnFactor( own, da, db, NA );
               c *= (pf > 0) ? pf : 0;
            }
            out[row + i] += weight*c*(hasProfile ? MLRPupilProfile( rho, profile ) : 1);
            ++touched;
         }
      }
   }
   return touched;
}

// ----------------------------------------------------------------------------
// Pupil terms of M9b (design revision 8.1, sections 4.4 and 4.7)
// ----------------------------------------------------------------------------

/*
 * The edge profile of design section 4.4 at signed distance d (px, positive
 * into the body of the disc): E0(d) = 1 for d >= 0 and tau exp( d/L ) for
 * d < 0 (the tail), convolved with a box of width W (closed form). With
 * tau = 0 it is the linear ramp clamp( 1/2 + d/W ) of MLRPupilEdgeCoverage().
 */
function MLREdgeProfileValue( d, W, tau, L )
{
   const a = d - W/2;
   const b = d + W/2;
   let v = (b <= 0) ? 0 : b - ((a > 0) ? a : 0);
   if ( tau > 0 && a < 0 )
      v += tau*L*(Math.exp( ((b < 0) ? b : 0)/L ) - Math.exp( a/L ));
   v /= W;
   return (v > 1) ? 1 : ((v > 0) ? v : 0);
}

/*
 * D310 (design 7.46): the light across a straight edge with its diffraction
 * fringes, averaged over a box of width W px, at the signed distance d (px,
 * positive on the lit side; 0: the edge's shadow line, where a quarter of
 * the light arrives): Fresnel's curve with the fringes' scale w (px; in
 * units of w the first bright fringe lies at 1.22). It is 1 deep on the lit
 * side, 1.37 at most, and falls off slowly on the dark side. With a W of
 * several w it becomes the ramp of MLREdgeProfileValue().
 */
#define MLR_FRINGE_FROM          (-8)    // the table of its integral, in units of w
#define MLR_FRINGE_TO            12
#define MLR_FRINGE_STEP          0.01
#define MLR_FRINGE_DARK          3.2     // drawn this far beyond an edge (0.5 % of the light)
#define MLR_FRINGE_LIT           8       // and this far inside it (then 1)

var s_mlrFringe = null;

function MLRFringeTable()
{
   const count = Math.round( (MLR_FRINGE_TO - MLR_FRINGE_FROM)/MLR_FRINGE_STEP );
   const h = MLR_FRINGE_STEP/2;
   // Fresnel's integrals from the far dark side, by their expansion there
   const x0 = MLR_FRINGE_FROM;
   const p0 = Math.PI*x0*x0/2;
   let C = -0.5 + Math.sin( p0 )/(Math.PI*x0) - Math.cos( p0 )/(Math.PI*Math.PI*x0*x0*x0);
   let S = -0.5 - Math.cos( p0 )/(Math.PI*x0) - Math.sin( p0 )/(Math.PI*Math.PI*x0*x0*x0);
   const Light = () => 0.5*((C + 0.5)*(C + 0.5) + (S + 0.5)*(S + 0.5));
   // half a step on, by Simpson's rule
   const Move = x =>
   {
      const P = t => Math.PI*t*t/2;
      C += h/6*(Math.cos( P( x ) ) + 4*Math.cos( P( x + h/2 ) ) + Math.cos( P( x + h ) ));
      S += h/6*(Math.sin( P( x ) ) + 4*Math.sin( P( x + h/2 ) ) + Math.sin( P( x + h ) ));
   };
   const J = new Float64Array( count + 1 );
   J[0] = -1/(2*Math.PI*Math.PI*x0);
   let a = Light();
   for ( let k = 0; k < count; ++k )
   {
      const x = x0 + k*MLR_FRINGE_STEP;
      Move( x );
      const b = Light();
      Move( x + h );
      const c = Light();
      J[k + 1] = J[k] + MLR_FRINGE_STEP/6*(a + 4*b + c);
      a = c;
   }
   return J;
}

function MLRFringeIntegral( x )
{
   if ( x <= MLR_FRINGE_FROM )
      return -1/(2*Math.PI*Math.PI*x);
   if ( s_mlrFringe === null )
      s_mlrFringe = MLRFringeTable();
   const J = s_mlrFringe;
   const last = J.length - 1;
   const t = (x - MLR_FRINGE_FROM)/MLR_FRINGE_STEP;
   if ( t >= last )
      return J[last] + x - MLR_FRINGE_TO;
   const k = Math.floor( t );
   return J[k] + (t - k)*(J[k + 1] - J[k]);
}

function MLRFringeEdge( d, W, w )
{
   const b = (d + W/2)/w;
   const a = (d - W/2)/w;
   if ( a >= MLR_FRINGE_LIT )
      return 1;
   return (MLRFringeIntegral( b ) - MLRFringeIntegral( a ))/(b - a);
}

/*
 * The pupil-term descriptor of a lattice geometry for one order, or null
 * when the geometry has none (MLRGeometryHasPupilTerms()):
 * { tau, L, holeWidth (px, -1 tied), obliquity, fringe (D310: the scale of
 * the edges' diffraction fringes, px; 0: none), tilt: { ax, ay, cx, cy } |
 * null }. tilt: alpha_r of design section 4.7 (rad; geometry.tiltVector, or
 * tiltShare f times the offset of the pattern centre from the star over K)
 * and the pattern centre relative to the star (cx, cy, px).
 */
function MLRPupilTerms( geometry, star )
{
   if ( !MLRGeometryHasPupilTerms( geometry ) )
      return null;
   let tilt = null;
   const p = MLRPlateMap( star.a0 || 0, star.b0 || 0, geometry.K );
   if ( geometry.tiltVector !== undefined && geometry.tiltVector !== null )
      tilt = { ax: geometry.tiltVector.x, ay: geometry.tiltVector.y, cx: p.x, cy: p.y };
   else if ( geometry.tiltShare > 0 || geometry.tiltShare < 0 )
      tilt = { ax: geometry.tiltShare*p.x/geometry.K, ay: geometry.tiltShare*p.y/geometry.K, cx: p.x, cy: p.y };
   return {
      tau: (geometry.edgeTail > 0 && geometry.edgeTailLength > 0) ? geometry.edgeTail : 0,
      L: (geometry.edgeTail > 0 && geometry.edgeTailLength > 0) ? geometry.edgeTailLength : 0,
      holeWidth: (geometry.holeEdgeWidth >= 0) ? geometry.holeEdgeWidth : -1,
      obliquity: geometry.obliquity === true,
      fringe: (geometry.fringe > 0) ? geometry.fringe : 0,
      tilt
   };
}

/*
 * The displacement of the reflector-tilt term of design section 4.7 at a
 * point (X, Y) relative to the star: K [ (ar.t) t - ar |t|^2/2 ] with
 * t = ( (X, Y) - cp )/K. Returns [ dx, dy ].
 */
function MLRTiltDisplacement( tilt, K, X, Y )
{
   const tx = (X - tilt.cx)/K;
   const ty = (Y - tilt.cy)/K;
   const dot = tilt.ax*tx + tilt.ay*ty;
   const t2 = tx*tx + ty*ty;
   return [ K*(dot*tx - 0.5*tilt.ax*t2), K*(dot*ty - 0.5*tilt.ay*t2) ];
}

/*
 * |grad rho| per full-resolution pixel at an undistorted point (X, Y)
 * relative to the star (see MLRRenderDiscInto(); through the kappa map, its
 * radial and tangential factors wr, wt along (kx, ky), as in
 * MLRRenderDiscWarped(), when hasKappa).
 */
function MLRDiscRhoGradient( X, Y, r, r2, da, db, dist, NA, hasKappa, kx, ky, wr, wt )
{
   let ga;
   let gb;
   if ( dist > 0 )
   {
      const va = da/dist;
      const vb = db/dist;
      const xv = (X*va + Y*vb)/(r2*r);
      ga = va/r - X*xv;
      gb = vb/r - Y*xv;
   }
   else
   {
      ga = 1/r;
      gb = 0;
   }
   if ( hasKappa )
   {
      const gr = (ga*kx + gb*ky)*wr;
      const gt = (gb*kx - ga*ky)*wt;
      return Math.sqrt( gr*gr + gt*gt )/NA;
   }
   return Math.sqrt( ga*ga + gb*gb )/NA;
}

/*
 * The disc of MLRRenderDiscInto() with the pupil terms of M9b (design
 * revision 8.1):
 *
 * - the edge profile of section 4.4: P = E( d_out ) E( d_hole ), E from
 *   MLREdgeProfileValue(), d the signed distance to each edge in px (first
 *   order, from rho and its gradient as in MLRRenderDiscInto()); the outer
 *   edge is blurred over W = sqrt( scale^2 + edgeWidth^2 ), the hole edge
 *   over sqrt( scale^2 + holeWidth^2 ) (W when tied); discRadius and
 *   epsilon discRadius are the positions of the steps;
 * - the cos^4 factor of section 4.7: gamma^4( x )/gamma^4( order ), with
 *   gamma^2 = K^2/r^2 at the pixel and 1 - ca^2 - cb^2 at the order;
 * - the reflector-tilt term of section 4.7: each pixel is moved back by
 *   MLRTiltDisplacement() at its own t, then the kappa map (when warp) is
 *   inverted as in MLRRenderDiscWarped() (the tilt term is added after
 *   kappa's map); the error is second order in alpha.
 *
 * Vanes and the gradient as in MLRRenderDiscInto(). The footprint grows by
 * the tail's reach (where tau exp( d/L ) falls to 1e-3) and the tilt shift.
 * Same result as MLRRenderDiscInto().
 */
function MLRRenderDiscGeneral( out, tile, star, K, NA, ca, cb, weight, options, terms, warp )
{
   const epsilon = MLROption( options, "epsilon", 0 );
   const edgeWidth = MLROption( options, "edgeWidth", 0 );
   const profile = MLROption( options, "profile", null );
   const vanes = MLROption( options, "vanes", null );
   // M10f (design 7.24): the order's vane lines (MLRVaneLinesOf()), or null
   const vaneLines = MLROption( options, "vaneLines", null );
   const gradient = MLROption( options, "gradient", 0 );
   const direction = MLROption( options, "gradientDirection", null );
   // M10b: an interior template replaces the profile and the ramp
   const interior = MLROption( options, "interior", null );
   // D32: the disc's edge alignment (warped images)
   const align = MLROption( options, "align", null );
   // M10c: the reflection's own slope and shape (design 7.20)
   const own = MLROption( options, "own", null );
   const alignMargin = (align !== null) ? align.marginPx : 0;
   const rangeOut = MLROption( options, "rangeOut", null );
   // M11d (design 7.26, D108): the dark side of each edge stretched, the
   // edge profile evaluated at d/s there (tail included)
   const room = MLROption( options, "reach", null );
   const roomOut = (room !== null && room.outer > 1) ? room.outer : 1;
   const roomHole = (room !== null && room.hole > 1) ? room.hole : 1;
   const scale = tile.scale;
   const W = Math.sqrt( scale*scale + edgeWidth*edgeWidth );
   const Wh = (terms.holeWidth >= 0) ? Math.sqrt( scale*scale + terms.holeWidth*terms.holeWidth ) : W;
   const tau = terms.tau;
   const L = terms.L;
   // D310: edges with diffraction fringes, in place of the ramp and its tail
   const fringe = terms.fringe;
   const lit = (fringe > 0) ? MLR_FRINGE_LIT*fringe : 0;
   const reach = (fringe > 0) ? MLR_FRINGE_DARK*fringe : ((tau > 0 && L > 0) ? L*Math.log( Math.max( 1, tau*1000 ) ) : 0);
   const tilt = terms.tilt;
   const xs = star.x;
   const ys = star.y;
   const K2 = K*K;
   const hasKappa = warp !== null;
   const kk = hasKappa ? warp.k : 0;
   const t1 = hasKappa ? warp.t1 : 0;
   const pcx = hasKappa ? warp.cx : 0;
   const pcy = hasKappa ? warp.cy : 0;
   const g2o = 1 - ca*ca - cb*cb;
   const obliquity = terms.obliquity && g2o > 0;
   const gamma4o = obliquity ? g2o*g2o : 1;

   let vaneCount = 0;
   let vaneHalf = 0;
   let vaneCore = 0;
   let vaneDepth = 1;
   let vaneFlank = 0;
   let vaneNx = null;
   let vaneNy = null;
   let vaneP = null;
   if ( vanes !== null && vanes.width > 0 && vanes.anglesDeg.length > 0 )
   {
      vaneCount = vanes.anglesDeg.length;
      vaneHalf = vanes.width;
      const isMask = vanes.mode === "mask";
      vaneCore = isMask ? 2*vaneHalf : vaneHalf;
      vaneDepth = isMask ? 1 : ((vanes.depth >= 0) ? vanes.depth : 1);
      vaneFlank = isMask ? 0 : ((vanes.flank > 0) ? vanes.flank : 0);
      vaneNx = new Float64Array( vaneCount );
      vaneNy = new Float64Array( vaneCount );
      for ( let v = 0; v < vaneCount; ++v )
      {
         const t = vanes.anglesDeg[v]*Math.PI/180;
         vaneNx[v] = -Math.sin( t );
         vaneNy[v] = Math.cos( t );
      }
      // D292: the lines' distance from the disc's middle (0 without a shift)
      vaneP = MLRVaneOffsets( vanes );
   }
   const hasGradient = interior === null && gradient !== 0 && direction !== null;
   const ex = hasGradient ? direction.x : 0;
   const ey = hasGradient ? direction.y : 0;

   // the bounding box: the edge samples mapped forward (kappa, then tilt),
   // grown by the ramp, the tail's reach and the tilt shift
   let i0 = 0;
   let i1 = tile.width - 1;
   let j0 = 0;
   let j1 = tile.height - 1;
   let stretch = 1;
   const box = MLRDiscBoundingBox( K, NA, ca, cb );
   if ( box !== null )
   {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let tMax = 0;
      for ( let k = 0; k < MLR_BBOX_EDGE_SAMPLES; ++k )
      {
         const th = 2*Math.PI*k/MLR_BBOX_EDGE_SAMPLES;
         const a = ca + NA*Math.cos( th );
         const b = cb + NA*Math.sin( th );
         const f = K/Math.sqrt( 1 - a*a - b*b );
         let x = f*a;
         let y = f*b;
         if ( hasKappa )
         {
            const dx = x - pcx;
            const dy = y - pcy;
            const t = Math.hypot( dx, dy )/K;
            tMax = Math.max( tMax, t );
            const q = MLRKappaFactor( kk, t1, t );
            x = pcx + dx*q;
            y = pcy + dy*q;
         }
         if ( tilt !== null )
         {
            const d = MLRTiltDisplacement( tilt, K, x, y );
            x += d[0];
            y += d[1];
         }
         minX = Math.min( minX, x );
         maxX = Math.max( maxX, x );
         minY = Math.min( minY, y );
         maxY = Math.max( maxY, y );
      }
      if ( hasKappa )
         for ( const t of [ 0, tMax ] )
         {
            const fp = Math.max( 0.05, 1 + kk*(3*t*t - t1*t1) );
            const fq = Math.max( 0.05, MLRKappaFactor( kk, t1, t ) );
            stretch = Math.max( stretch, 1/fp, 1/fq );
         }
      const extent = Math.max( maxX - minX, maxY - minY );
      const margin = Math.max( W, Wh ) + 2 + 1e-3*extent + reach*stretch + alignMargin +
                     (roomOut - 1)*(Math.max( W, Wh ) + reach*stretch);
      const half = (scale - 1)/2;
      i0 = Math.max( i0, Math.floor( (xs + minX - margin - half)/scale - tile.x0 ) );
      i1 = Math.min( i1, Math.ceil( (xs + maxX + margin - half)/scale - tile.x0 ) );
      j0 = Math.max( j0, Math.floor( (ys + minY - margin - half)/scale - tile.y0 ) );
      j1 = Math.min( j1, Math.ceil( (ys + maxY + margin - half)/scale - tile.y0 ) );
   }
   else
      stretch = hasKappa ? 4 : 1;
   if ( tilt !== null )
      stretch *= 1.25;   // the tilt term changes the local scale by well under 25 %
   if ( rangeOut !== null )
   {
      rangeOut.i0 = i0;
      rangeOut.i1 = i1;
      rangeOut.j0 = j0;
      rangeOut.j1 = j1;
   }

   // zones on rho (|grad rho| <= stretch/(K NA), see MLRRenderDiscInto()):
   // beyond the outer ramp and the tail nothing; inside both ramps the body;
   // inside the hole beyond its ramp and tail nothing
   const rampOut = 1.000001*stretch*(W/2 + reach)/(K*NA)*roomOut;
   const rampIn = 1.000001*stretch*(W/2)/(K*NA);
   const rampHoleIn = 1.000001*stretch*(Wh/2)/(K*NA);
   const rampHoleOut = 1.000001*stretch*(Wh/2 + reach)/(K*NA)*roomHole;
   const half0 = (scale - 1)/2;
   const sqrt = Math.sqrt;
   const hasProfile = interior === null && profile !== null;
   const hasHole = epsilon > 0;
   const NA2 = NA*NA;
   const skip2 = NA2*(1 + rampOut)*(1 + rampOut);
   // D310: the fringes reach into the body
   const litIn = 1.000001*stretch*lit/(K*NA);
   const inner2 = (1 - rampIn - litIn > 0) ? NA2*(1 - rampIn - litIn)*(1 - rampIn - litIn) : -1;
   const holeOut2 = hasHole ? NA2*(epsilon + rampHoleIn + litIn)*(epsilon + rampHoleIn + litIn) : 0;
   const holeEmpty2 = (hasHole && epsilon - rampHoleOut > 0) ? NA2*(epsilon - rampHoleOut)*(epsilon - rampHoleOut) : -1;
   let touched = 0;
   for ( let j = j0; j <= j1; ++j )
   {
      const Yd = (tile.y0 + j)*scale + half0 - ys;
      const row = j*tile.width;
      for ( let i = i0; i <= i1; ++i )
      {
         let X = (tile.x0 + i)*scale + half0 - xs;
         let Y = Yd;
         if ( tilt !== null )
         {
            const d = MLRTiltDisplacement( tilt, K, X, Y );
            X -= d[0];
            Y -= d[1];
         }
         let wr = 1;
         let wt = 1;
         let kx = 1;
         let ky = 0;
         if ( hasKappa )
         {
            const dxp = X - pcx;
            const dyp = Y - pcy;
            const rp = sqrt( dxp*dxp + dyp*dyp );
            if ( rp > 0 )
            {
               const t = MLRKappaInverse( kk, t1, rp/K );
               const q = K*t/rp;
               X = pcx + dxp*q;
               Y = pcy + dyp*q;
               wr = 1/Math.max( 0.05, 1 + kk*(3*t*t - t1*t1) );
               wt = q;
               kx = dxp/rp;
               ky = dyp/rp;
            }
         }
         const r2 = X*X + Y*Y + K2;
         const r = sqrt( r2 );
         let da = X/r - ca;
         let db = Y/r - cb;
         if ( align !== null )
         {
            const af = MLRAlignFactor( align, da, db, NA );
            da *= af;
            db *= af;
         }
         const d2 = da*da + db*db;
         if ( d2 >= skip2 || (hasHole && d2 <= holeEmpty2) )
            continue;
         let c;
         let g = -1;
         let dist = -1;
         let rho = -1;
         if ( d2 <= inner2 && (!hasHole || d2 >= holeOut2) )
            c = 1;
         else
         {
            dist = sqrt( d2 );
            rho = dist/NA;
            g = MLRDiscRhoGradient( X, Y, r, r2, da, db, dist, NA, hasKappa, kx, ky, wr, wt );
            let dOut = (1 - rho)/g;
            if ( roomOut !== 1 && dOut < 0 )
               dOut /= roomOut;
            c = (fringe > 0) ? MLRFringeEdge( dOut, W, fringe ) : MLREdgeProfileValue( dOut, W, tau, L );
            if ( hasHole && c > 0 )
            {
               let dHole = (rho - epsilon)/g;
               if ( roomHole !== 1 && dHole < 0 )
                  dHole /= roomHole;
               c *= (fringe > 0) ? MLRFringeEdge( dHole, Wh, fringe ) : MLREdgeProfileValue( dHole, Wh, tau, L );
            }
         }
         const cov = c;
         if ( c > 0 && vaneCount > 0 && vaneLines !== null )
         {
            const f = MLRVaneLinesFactor( vaneLines, vaneNx, vaneNy, vaneCount, da/NA, db/NA );
            c = (f > 0) ? c*f : 0;
         }
         else if ( c > 0 && vaneCount > 0 )
         {
            // as in MLRRenderDiscInto(): the ramp only near a vane edge
            const u = da/NA;
            const v = db/NA;
            for ( let q = 0; q < vaneCount && c > 0; ++q )
            {
               let d = u*vaneNx[q] + v*vaneNy[q] - vaneP[q];
               if ( d < 0 )
                  d = -d;
               const e1 = d - vaneCore;
               const e2 = d - 2*vaneHalf;
               let cc = (e1 >= rampIn) ? 0 : ((e1 <= -rampIn) ? 1 : -1);
               let cf = (vaneFlank > 0) ? ((e2 >= rampIn) ? 0 : ((e2 <= -rampIn) ? 1 : -1)) : 0;
               if ( cc === 0 && cf === 0 )
                  continue;
               if ( (cc < 0 || cf < 0) && g < 0 )
               {
                  if ( dist < 0 )
                     dist = sqrt( d2 );
                  g = MLRDiscRhoGradient( X, Y, r, r2, da, db, dist, NA, hasKappa, kx, ky, wr, wt );
               }
               if ( cc < 0 )
               {
                  cc = 0.5 - e1/(g*W);
                  cc = (cc < 0) ? 0 : ((cc > 1) ? 1 : cc);
               }
               if ( cf < 0 )
               {
                  cf = 0.5 - e2/(g*W);
                  cf = (cf < 0) ? 0 : ((cf > 1) ? 1 : cf);
               }
               const f = 1 - vaneDepth*cc + vaneFlank*(cf - cc);
               c = (f > 0) ? c*f : 0;
            }
         }
         if ( hasGradient && c > 0 )
         {
            const f = 1 + gradient*(da*ex + db*ey)/NA;
            c *= (f > 0) ? f : 0;
         }
         if ( obliquity && c > 0 )
         {
            const gp = K2/r2;
            c *= gp*gp/gamma4o;
         }
         if ( interior !== null && c > 0 )
         {
            if ( dist < 0 )
               dist = sqrt( d2 );
            if ( interior.tpl.capture !== undefined )
               c = MLRInteriorCapture( interior, row + i, weight*c, da, db, dist, NA );
            else if ( interior.rings !== undefined )
               c = MLRInteriorRingsPixel( interior, c, cov, da, db, dist, NA );
            else
            {
               const f = MLRInteriorFactor( interior, da, db, dist, NA );
               c *= (f > 0) ? f : 0;
            }
         }
         if ( c > 0 )
         {
            if ( hasProfile && rho < 0 )
            {
               dist = sqrt( d2 );
               rho = dist/NA;
            }
            if ( own !== null )
            {
               const pf = MLROwnFactor( own, da, db, NA );
               c *= (pf > 0) ? pf : 0;
            }
            out[row + i] += weight*c*(hasProfile ? MLRPupilProfile( rho, profile ) : 1);
            ++touched;
         }
      }
   }
   return touched;
}

// ----------------------------------------------------------------------------
// Components
// ----------------------------------------------------------------------------

/*
 * Zero-order ghost disc of a reflector for a star { x, y, a0, b0 }: a
 * Float32Array of the tile size (or added into options.out). The zero order
 * does not depend on the wavelength, so the passband does not smear it.
 *
 * geometry: from MLRGeometryFromPixel() (K, NA, epsilon).
 * options: edgeWidth, profile, out, weight (1), vanes (M9: the pupil's vane
 * shadows, null), rangeOut (M9).
 */
function MLRRenderZeroOrder( tile, star, geometry, options )
{
   const out = MLROption( options, "out", null ) || new Float32Array( tile.width*tile.height );
   const a0 = star.a0 || 0;
   const b0 = star.b0 || 0;
   if ( a0*a0 + b0*b0 < 1 )
      MLRRenderDiscInto( out, tile, star, geometry.K, geometry.NA, a0, b0, MLROption( options, "weight", 1 ), {
         epsilon: geometry.epsilon,
         edgeWidth: MLROption( options, "edgeWidth", 0 ),
         profile: MLROption( options, "profile", null ),
         vanes: MLROption( options, "vanes", null ),
         rangeOut: MLROption( options, "rangeOut", null )
      } );
   return out;
}

/*
 * The rho of a centre-ghost disc (MLRRenderGhostDisc(): K = 12 R) at pixel
 * radius u R from its centre, and back: rho = u sqrt( 145 )/sqrt( u^2 + 144 ),
 * u = 12 rho/sqrt( 145 - rho^2 ). Independent of R, so a profile in u
 * follows the disc size control.
 */
function MLRGhostRhoOfU( u )
{
   return u*Math.sqrt( 145 )/Math.sqrt( u*u + 144 );
}

function MLRGhostUOfRho( rho )
{
   return 12*rho/Math.sqrt( 145 - rho*rho );
}

/*
 * The relative profile table of MLRRenderGhostDisc() from a stage D profile
 * (design 7.13): nodes u[] (radius over the disc radius, increasing) and
 * values v[] (shares of the amplitude), linear between, 0 outside; sampled
 * at n rho values (MLR_GHOST_PROFILE_SAMPLES).
 */
function MLRGhostProfileTable( u, v, n )
{
   const count = (n >= 2) ? n : MLR_GHOST_PROFILE_SAMPLES;
   const table = new Float64Array( count );
   const m = u.length;
   for ( let k = 0; k < count; ++k )
   {
      const x = MLRGhostUOfRho( k/(count - 1) );
      if ( m < 2 || !(x > u[0]) || !(x < u[m - 1]) )
         continue;
      let j = 0;
      while ( j + 2 < m && x >= u[j + 1] )
         ++j;
      const t = (x - u[j])/(u[j + 1] - u[j]);
      table[k] = v[j] + t*(v[j + 1] - v[j]);
   }
   return table;
}

/*
 * A centre-ghost disc of design section 4.6 (revision 7): a round pupil image
 * of on-axis radius R centred on (cx, cy), obstruction epsilon, vane shadows,
 * a radial gradient gR (brightness 1 - gR/2 at the inner edge or centre and
 * 1 + gR/2 at the outer edge, linear in the pupil radius between), edges
 * ramped over edgeWidth (in quadrature with the tile's block). Unit height;
 * added into out x weight. The disc is drawn by MLRRenderDiscInto() about
 * its own centre with no tilt, with K = kScale R (12 R by default, the
 * plate constant of an f/6 reflector of that radius), so it is round.
 *
 * ghost: { cx, cy, R, edgeWidth, epsilon, vanes, gradient, profile, own
 * (MLROwnFactor()), align (M11n: { outer, hole } as MLRAlignWithOwn()
 * makes it, or absent), copies (D325: [ [ dx, dy, share ] ], px: drawn at
 * each of these places with its share, or absent) }.
 * profile (M10b, design 7.13 stage D; absent or null: none): the radial
 * profile q as a share of the amplitude, n >= 2 samples at rho = k/(n - 1)
 * (MLRGhostProfileTable()); it is added to the ramp and the sum is clamped
 * at 0.
 * options: out, weight (1), rangeOut.
 */
function MLRRenderGhostDisc( tile, ghost, options )
{
   const out = MLROption( options, "out", null ) || new Float32Array( tile.width*tile.height );
   const R = ghost.R;
   if ( !(R > 0) )
      return out;
   if ( ghost.copies !== undefined && ghost.copies !== null )
   {
      const range = MLROption( options, "rangeOut", null );
      for ( const [ dx, dy, share ] of ghost.copies )
      {
         const own = {};
         MLRRenderGhostDisc( tile, Object.assign( {}, ghost, { cx: ghost.cx + dx, cy: ghost.cy + dy, copies: null } ),
                             { out, weight: share*MLROption( options, "weight", 1 ), rangeOut: own } );
         if ( range === null || own.i0 === undefined )
            continue;
         // the rectangle about all of them
         const first = range.i0 === undefined;
         range.i0 = first ? own.i0 : Math.min( range.i0, own.i0 );
         range.i1 = first ? own.i1 : Math.max( range.i1, own.i1 );
         range.j0 = first ? own.j0 : Math.min( range.j0, own.j0 );
         range.j1 = first ? own.j1 : Math.max( range.j1, own.j1 );
      }
      return out;
   }
   const K = 12*R;
   const NA = R/Math.sqrt( R*R + K*K );
   const eps = (ghost.epsilon > 0) ? Math.min( ghost.epsilon, 0.95 ) : 0;
   const gR = ghost.gradient || 0;
   const q = (ghost.profile !== undefined) ? ghost.profile : null;
   let profile = null;
   // the linear ramp in rho of design 4.6: 1 + gR (rho - rhoM)/(1 - eps),
   // rhoM = (1 + eps)/2
   const rm = (1 + eps)/2;
   if ( q !== null && q.length >= 2 )
   {
      const n = q.length;
      profile = new Float64Array( n );
      for ( let k = 0; k < n; ++k )
      {
         const v = 1 + gR*(k/(n - 1) - rm)/(1 - eps) + q[k];
         profile[k] = (v > 0) ? v : 0;
      }
   }
   else if ( gR !== 0 )
      // as a two-sample profile table
      profile = [ 1 + gR*(0 - rm)/(1 - eps), 1 + gR*(1 - rm)/(1 - eps) ];
   const discOptions = {
      own: (ghost.own !== undefined) ? ghost.own : null,
      epsilon: eps,
      edgeWidth: (ghost.edgeWidth > 0) ? ghost.edgeWidth : 0,
      profile,
      vanes: (ghost.vanes !== undefined) ? ghost.vanes : null,
      rangeOut: MLROption( options, "rangeOut", null )
   };
   // M11n (design 7.31, D189, D191): the ghost's own Outer edge and Hole
   // moved (MLRAdjustGhostChannel()), as a lattice disc's alignment
   const al = (ghost.align !== undefined) ? ghost.align : null;
   if ( al !== null )
   {
      const reach = Math.abs( al.outer[0] ) + Math.abs( al.outer[1] ) + Math.abs( al.outer[2] ) + Math.abs( al.outer[3] ) +
                    Math.abs( al.outer[4] );
      discOptions.align = { outer: al.outer, hole: al.hole, eps, marginPx: 2*reach*K*NA + 2 };
   }
   // D312 (design 7.46): a centre reflection fitted as a donut: its light (a
   // template about the image's axes), its hole's own edge and its fringes
   if ( ghost.interior !== undefined && ghost.interior !== null )
      discOptions.interior = { tpl: ghost.interior, dx: 1, dy: 0 };
   if ( ghost.holeWidth >= 0 || ghost.fringe > 0 )
      discOptions.general = { tau: 0, L: 0, holeWidth: (ghost.holeWidth >= 0) ? ghost.holeWidth : -1, obliquity: false,
                              fringe: (ghost.fringe > 0) ? ghost.fringe : 0, tilt: null };
   MLRRenderDiscInto( out, tile, { x: ghost.cx, y: ghost.cy }, K, NA, 0, 0, MLROption( options, "weight", 1 ), discOptions );
   return out;
}

/*
 * One lattice order (m,n), summed over the passband of the geometry
 * (band, passbandSamples, bandShape): a Float32Array of the tile size (or
 * added into options.out). Wavelength samples whose order does not
 * propagate add nothing. The pupil terms geometry.vanes and the gradient
 * apply to lattice orders (m,n) != (0,0) only.
 * options: edgeWidth, profile, out, weight (1), ranges (an array that
 * receives the scanned tile range of every disc drawn), gradient (g of this
 * order; default: its class's, MLRClassGradient()); M11j (design 7.30,
 * D161): vane (1), this reflection's own vane value: the order is drawn
 * from MLRVanesScaled( geometry.vanes, vane ), and a tabulated shadow's
 * strength is multiplied by it (1: nothing of it runs); M11n (design 7.31,
 * D189 to D191, MLRReflectionEdgeOptions()): align, this reflection's own
 * alignment record (the fitted one with its edge values added), drawn in
 * place of geometry.align's, also on a lattice with no interior; and
 * holeEdgeWidth, its hole-edge width where the geometry fits one apart.
 */
function MLRRenderOrder( tile, star, geometry, m, n, options )
{
   MLRHeartbeat();
   const out = MLROption( options, "out", null ) || new Float32Array( tile.width*tile.height );
   const weight = MLROption( options, "weight", 1 );
   const ranges = MLROption( options, "ranges", null );
   const discOptions = {
      epsilon: geometry.epsilon,
      edgeWidth: MLROption( options, "edgeWidth", 0 ),
      profile: MLROption( options, "profile", null ),
      // M10c: the reflection's own slope and shape
      own: MLROption( options, "own", null ),
      vanes: null,
      gradient: 0,
      gradientDirection: null,
      rangeOut: null
   };
   const NA = (geometry.latticeNA > 0) ? geometry.latticeNA : geometry.NA;
   if ( m === 0 && n === 0 )
   {
      if ( ranges !== null )
      {
         discOptions.rangeOut = {};
         ranges.push( discOptions.rangeOut );
      }
      MLRRenderDiscInto( out, tile, star, geometry.K, geometry.NA, star.a0 || 0, star.b0 || 0, weight, discOptions );
      return out;
   }
   if ( !(geometry.s > 0) )
      throw new Error( "MLRRenderOrder(): the geometry has no grating sine (no lattice spacing)" );
   if ( geometry.vanes !== undefined && geometry.vanes !== null )
      discOptions.vanes = geometry.vanes;
   // M11j (design 7.30, D161): this reflection's own vane value
   const vane = MLROption( options, "vane", 1 );
   if ( vane !== 1 && discOptions.vanes !== null )
      discOptions.vanes = MLRVanesScaled( discOptions.vanes, vane );
   // the pattern distortion of design revision 7 (lattice orders only)
   const warp = MLRKappaWarp( geometry, star );
   if ( warp !== null )
      discOptions.kappa = warp;
   // the pupil terms of M9b (lattice orders only; null keeps revision 8)
   const terms = MLRPupilTerms( geometry, star );
   if ( terms !== null )
   {
      // M11n (D190): this reflection's Soft edge on a hole edge fitted apart
      const holeEdgeWidth = MLROption( options, "holeEdgeWidth", null );
      if ( holeEdgeWidth !== null && terms.holeWidth >= 0 )
         terms.holeWidth = holeEdgeWidth;
      discOptions.general = terms;
   }
   const g = MLROption( options, "gradient", null );
   const gradient = (g !== null) ? g :
                    MLRClassGradient( geometry, { i: Math.max( Math.abs( m ), Math.abs( n ) ), j: Math.min( Math.abs( m ), Math.abs( n ) ) } );
   if ( gradient )
   {
      const unit = MLROrderDirection( m, n, 1, 0, 0, geometry.phi );
      const length = Math.hypot( unit.a, unit.b );
      discOptions.gradient = gradient;
      discOptions.gradientDirection = { x: unit.a/length, y: unit.b/length };
   }
   // M10b: the order's interior template, when the fit made one; it
   // replaces the ramp (no template: the ramp, as in M9b)
   const tpl = MLRInteriorTemplateOf( geometry, m, n );
   if ( tpl !== null )
   {
      const unit = MLROrderDirection( m, n, 1, 0, 0, geometry.phi );
      const length = Math.hypot( unit.a, unit.b );
      discOptions.interior = { tpl, dx: unit.a/length, dy: unit.b/length };
      // M11d (design 7.26, D108): an order drawn with a table gets the room
      // beyond the ramp (interior.reach: the two stretch factors)
      // (M11d phase B: a feet table with an edge refused carries its own)
      const room = (tpl.reach !== undefined && tpl.reach !== null) ? tpl.reach : geometry.interior.reach;
      if ( room !== undefined && room !== null )
         discOptions.reach = room;
      // M11d (D113): this order's own rings, when the switch put them there
      const rings = geometry.interior.rings;
      if ( rings !== undefined && rings !== null && rings[m + "," + n] !== undefined && rings[m + "," + n] !== null )
         discOptions.interior.rings = rings[m + "," + n];
   }
   // D32: this disc's edge alignment (a translation, then the edges); M11n
   // (D189, D191): the reflection's own record when given
   let at = star;
   const ownAlign = MLROption( options, "align", null );
   const al = (ownAlign !== null) ? ownAlign : MLRAlignOf( geometry, m, n );
   if ( al !== null )
   {
      at = Object.assign( {}, star, { x: star.x + al.tx, y: star.y + al.ty } );
      const reach = Math.abs( al.outer[0] ) + Math.abs( al.outer[1] ) + Math.abs( al.outer[2] ) + Math.abs( al.outer[3] ) +
                    Math.abs( al.outer[4] );
      discOptions.align = { outer: al.outer, hole: al.hole, eps: geometry.epsilon, marginPx: 2*reach*geometry.K*NA + 2 };
   }
   // M10f (design 7.24, D85): this order's vane lines, when the fit placed them
   if ( discOptions.vanes !== null && geometry.vaneLines !== undefined && geometry.vaneLines !== null )
   {
      discOptions.vaneLines = MLRVaneLinesOf( geometry, discOptions.vanes, m, n, tile, discOptions.edgeWidth, al, NA );
      // M11j: a tabulated shadow's strength times the reflection's value
      // (in mask mode the value is ignored)
      if ( vane !== 1 && discOptions.vaneLines !== null && discOptions.vanes.mode !== "mask" &&
           geometry.vaneLines.profile !== undefined && geometry.vaneLines.profile !== null )
         discOptions.vaneLines.strength *= vane;
   }
   const pass = MLRPassbandSamples( geometry.band, geometry.passbandSamples, geometry.bandShape );
   for ( let k = 0; k < pass.factors.length; ++k )
   {
      const d = MLROrderDirection( m, n, geometry.s*pass.factors[k], star.a0 || 0, star.b0 || 0, geometry.phi );
      if ( d.propagates )
      {
         if ( ranges !== null )
         {
            discOptions.rangeOut = {};
            ranges.push( discOptions.rangeOut );
         }
         MLRRenderDiscInto( out, tile, at, geometry.K, NA, d.a, d.b, weight*pass.weights[k], discOptions );
      }
   }
   return out;
}

/*
 * Lattice basis images: one Float32Array per order class of the geometry
 * (MLROrderClasses( geometry.maxOrder )), each the sum of its orders over
 * the passband, unit height per disc.
 *
 * options: edgeWidth, profile, classes (a subset from MLROrderClasses(),
 *          default all).
 * Returns { classes, images }.
 */
function MLRRenderLatticeBasis( tile, star, geometry, options )
{
   const classes = MLROption( options, "classes", null ) || MLROrderClasses( geometry.maxOrder );
   const images = [];
   for ( let c = 0; c < classes.length; ++c )
   {
      const out = new Float32Array( tile.width*tile.height );
      const orders = classes[c].orders;
      for ( let k = 0; k < orders.length; ++k )
         MLRRenderOrder( tile, star, geometry, orders[k][0], orders[k][1], {
            out,
            edgeWidth: MLROption( options, "edgeWidth", 0 ),
            profile: MLROption( options, "profile", null )
         } );
      images.push( out );
   }
   return { classes, images };
}

/*
 * Lattice basis as sparse class images: for each class (as in
 * MLRRenderLatticeBasis()), { index: Int32Array, value: Float32Array } of
 * the tile pixels with a non-zero value, each pixel once, in no particular
 * order.
 *
 * options: edgeWidth (default geometry.edgeWidth or 0), profile, classes,
 *          scratch (a zeroed Float32Array of the tile size, reused and left
 *          zeroed), mark (an Int32Array of the tile size, reused).
 * Returns { classes, images }.
 */
function MLRRenderLatticeBasisSparse( tile, star, geometry, options )
{
   const classes = MLROption( options, "classes", null ) || MLROrderClasses( geometry.maxOrder );
   const n = tile.width*tile.height;
   const scratch = MLROption( options, "scratch", null ) || new Float32Array( n );
   const mark = MLROption( options, "mark", null ) || new Int32Array( n );
   const edgeWidth = MLROption( options, "edgeWidth", (geometry.edgeWidth > 0) ? geometry.edgeWidth : 0 );
   const profile = MLROption( options, "profile", null );
   const reflections = MLROption( options, "reflections", null );
   const images = [];
   let list = MLROption( options, "list", null );
   if ( list === null || list.length < n )
      list = new Int32Array( n );
   let stamp = 0;
   const allRanges = [];
   for ( let c = 0; c < classes.length; ++c )
   {
      const ranges = [];
      const orders = classes[c].orders;
      for ( let k = 0; k < orders.length; ++k )
      {
         // M10c: an order with per-reflection terms (the held refit, design
         // 7.20): its amount as the weight, its nudge as a moved star
         const t = (reflections !== null) ? reflections[orders[k][0] + "," + orders[k][1]] : undefined;
         if ( t === undefined )
            MLRRenderOrder( tile, star, geometry, orders[k][0], orders[k][1], { out: scratch, edgeWidth, profile, ranges } );
         else if ( t.amount !== 0 )
            MLRRenderOrder( tile, (t.dx !== 0 || t.dy !== 0) ? Object.assign( {}, star, { x: star.x + t.dx, y: star.y + t.dy } ) : star,
                            geometry, orders[k][0], orders[k][1],
                            // M11n (design 7.31): its edge values, when set
                            MLRReflectionEdgeOptions(
                               Object.assign( { out: scratch, edgeWidth, profile, ranges, weight: t.amount,
                                                own: t.shaped ? { sx: t.sx, sy: t.sy, bowl: t.bowl, axx: t.axx, axy: t.axy,
                                                                  epsilon: geometry.epsilon } : null },
                                              // M11j (D161): its own vane value, when not 1
                                              (t.vane !== undefined && t.vane !== 1) ? { vane: t.vane } : {} ),
                               t, geometry, orders[k][0], orders[k][1] ) );
      }
      for ( const r of ranges )
         allRanges.push( r );
      // collect the non-zero pixels of the scanned ranges once each
      ++stamp;
      if ( stamp === 0x7fffffff )
      {
         mark.fill( 0 );
         stamp = 1;
      }
      let count = 0;
      for ( const r of ranges )
         for ( let j = r.j0; j <= r.j1; ++j )
         {
            const row = j*tile.width;
            for ( let i = r.i0; i <= r.i1; ++i )
            {
               const k = row + i;
               if ( mark[k] === stamp )
                  continue;
               mark[k] = stamp;
               if ( scratch[k] !== 0 )
                  list[count++] = k;
            }
         }
      const index = list.slice( 0, count );
      const value = new Float32Array( count );
      for ( let t = 0; t < count; ++t )
      {
         value[t] = scratch[index[t]];
         scratch[index[t]] = 0;
      }
      images.push( { index, value } );
   }
   // the mark stamps are per call; leave the array zeroed for reuse (M7:
   // only the scanned ranges, which hold every stamped pixel)
   if ( stamp === 0x7fffffff - 1 || allRanges.length > 4096 )
      mark.fill( 0 );
   else
      for ( const r of allRanges )
         for ( let j = r.j0; j <= r.j1; ++j )
            mark.fill( 0, j*tile.width + r.i0, j*tile.width + r.i1 + 1 );
   return { classes, images };
}

/*
 * Model of one reflector for one star and channel (design section 4.1):
 * A0 x zero order + Sum_class A_class x basis_class.
 *
 * zeroGeometry, latticeGeometry: geometries or null.
 * amplitudes: { zero: A0, lattice: [ A per class ] }.
 * options: edgeWidth, latticeEdgeWidth (default edgeWidth), profile, out.
 * Returns a Float32Array of the tile size.
 */
function MLRRenderReflectorModel( tile, star, zeroGeometry, latticeGeometry, amplitudes, options )
{
   const out = MLROption( options, "out", null ) || new Float32Array( tile.width*tile.height );
   const edgeWidth = MLROption( options, "edgeWidth", 0 );
   const profile = MLROption( options, "profile", null );
   if ( zeroGeometry !== null && amplitudes.zero )
      MLRRenderZeroOrder( tile, star, zeroGeometry, { out, weight: amplitudes.zero, edgeWidth, profile } );
   if ( latticeGeometry !== null && amplitudes.lattice )
   {
      const classes = MLROrderClasses( latticeGeometry.maxOrder );
      const latticeEdgeWidth = MLROption( options, "latticeEdgeWidth", edgeWidth );
      for ( let c = 0; c < classes.length && c < amplitudes.lattice.length; ++c )
      {
         const A = amplitudes.lattice[c];
         if ( !A )
            continue;
         const orders = classes[c].orders;
         for ( let k = 0; k < orders.length; ++k )
            MLRRenderOrder( tile, star, latticeGeometry, orders[k][0], orders[k][1],
                            { out, weight: A, edgeWidth: latticeEdgeWidth, profile } );
      }
   }
   return out;
}

/*
 * The cells of order (m,n) on the tile, from the renderer in capture mode
 * (M10b; moved here in M10d so that the lattice fit needs no interior
 * code): { q: Int32Array, E, rho, ct, st: Float64Array } (E the disc at
 * unit height, summed over the passband; rho and the direction (ct, st) of
 * the pupil offset relative to the order's outward direction, their
 * weighted means). buf: { E, R, C, S, scratch } of the tile size, zero
 * (left zero). reach (M11d, design 7.26; optional): the room beyond the
 * ramp ({ outer, hole } stretch factors), with which E is captured, as the
 * renderer draws an order that has a table.
 */
function MLRRenderOrderCells( tile, star, geometry, m, n, buf, reach )
{
   const E = buf.E;
   const R = buf.R;
   const C = buf.C;
   const S = buf.S;
   const orders = {};
   orders[m + "," + n] = {
      capture: ( q, w, rho, ct, st ) =>
      {
         E[q] += w;
         R[q] += w*rho;
         C[q] += w*ct;
         S[q] += w*st;
      }
   };
   const g = Object.assign( {}, geometry, { interior: (reach !== undefined && reach !== null) ? { orders, reach } : { orders } } );
   const ranges = [];
   MLRRenderOrder( tile, star, g, m, n, { out: buf.scratch, edgeWidth: g.edgeWidth, ranges } );
   const W = tile.width;
   let i0 = W;
   let i1 = -1;
   let j0 = tile.height;
   let j1 = -1;
   for ( const r of ranges )
      if ( r.i1 >= r.i0 && r.j1 >= r.j0 )
      {
         i0 = Math.min( i0, r.i0 );
         i1 = Math.max( i1, r.i1 );
         j0 = Math.min( j0, r.j0 );
         j1 = Math.max( j1, r.j1 );
      }
   const q = [];
   const e = [];
   const rho = [];
   const ct = [];
   const st = [];
   for ( let j = j0; j <= j1; ++j )
      for ( let i = i0; i <= i1; ++i )
      {
         const k = j*W + i;
         const w = E[k];
         if ( w > 0 )
         {
            q.push( k );
            e.push( w );
            rho.push( R[k]/w );
            const c = C[k];
            const s = S[k];
            const norm = Math.hypot( c, s );
            ct.push( (norm > 0) ? c/norm : 1 );
            st.push( (norm > 0) ? s/norm : 0 );
         }
         E[k] = 0;
         R[k] = 0;
         C[k] = 0;
         S[k] = 0;
      }
   return { q: Int32Array.from( q ), E: Float64Array.from( e ), rho: Float64Array.from( rho ), ct: Float64Array.from( ct ),
            st: Float64Array.from( st ) };
}

/*
 * Capture buffers of MLRRenderOrderCells() for a tile of n cells.
 */
function MLRNewCaptureBuffers( n )
{
   return { E: new Float64Array( n ), R: new Float64Array( n ), C: new Float64Array( n ), S: new Float64Array( n ),
            scratch: new Float32Array( n ) };
}

#endif   // __MLRRenderer_js

// ----------------------------------------------------------------------------
// EOF MLRRenderer.js - Released 2026-12-31
