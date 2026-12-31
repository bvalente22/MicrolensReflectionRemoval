// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRGlow.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.35
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * MLR FixStarGlow, the method (design section 14, D377; R76).
 *
 * The ghosts of a bright star are corrected in each filter on its own, and
 * what is left differs from filter to filter. In the combined colour image
 * the glow of the star then has parts of another colour. The star's own glow
 * has one colour everywhere: with red and blue divided by it, the differences
 * R/aR - G and B/aB - G hold no star light, only the nebula's colour (which
 * is smooth on the scale of the glow and goes on outside it), and what is
 * uneven:
 *
 *   the ghosts' leftover    a donut about the ghost's own centre, whose light
 *                           changes slowly with the angle
 *   the star's rays         a share of the glow's light, slow along the
 *                           radius, free across the angle
 *   the band                along the sensor's rows through the star
 *
 * MLRGlowMeasure() fits these on a reduced copy (medians of blocks), the
 * nebula continued under them as the smoothest surface; MLRGlowChange()
 * takes them out, at any scale, without measuring again: amount, the colour
 * that is kept, the band and the fading can change on every move of a slider.
 *
 * The star, its spikes and the small stars count for nothing in the fits;
 * the star's middle is not changed.
 *
 * The colour the glow has is not the star's own: filters, optics and sensor
 * scatter each colour differently (R85). Where the star's colour is known by
 * photometry (MLRStarColour.js, D440), the evened glow is brought to it: the
 * light it has at each radius is taken out in the one colour and put in in
 * the other.
 */

#ifndef __MLRGlow_js
#define __MLRGlow_js

#include "MLRNumerics.js"
#include "MLRMaps.js"
#include "MLRStarColour.js"

#define MLR_GLOW_REACH_MIN     50      // px, the slider's ends
#define MLR_GLOW_REACH_MAX     2000
#define MLR_GLOW_WORK          1.7     // half size of the area looked at, in radii of the largest ghost
#define MLR_GLOW_REACH         1.15    // the ghosts' light, and the correction, end within this many of their radii
#define MLR_GLOW_CORE          1.6     // nothing is changed within this many radii of the saturated patch
#define MLR_GLOW_COLOUR_ZONE   2.2     // the star's colour: from the core to this many core radii
#define MLR_GLOW_SOFT          0.06    // half width of a ghost's edges, in its radius
#define MLR_GLOW_ORDERS        3       // the changes of a leftover with the angle
#define MLR_GLOW_INNER         0.85    // a ghost's light begins at this many radii of its hole
#define MLR_GLOW_PRIOR         3       // a leftover within so many uncertainties of the ghost's light is expected
#define MLR_GLOW_ALIKE         0.2     // the nebula's colour is alike over this share of the reach
#define MLR_GLOW_KAPPA         0.05    // the glow's own colour noise, a share of its light
#define MLR_GLOW_SPIKE_HALF    0.055   // half width of what a spike hides, in ghost radii,
#define MLR_GLOW_SPIKE_GROW    0.03    //    and its growth with the distance
#define MLR_GLOW_RAY_ANGLES    720
#define MLR_GLOW_RADIAL_LENGTH 0.1     // the glow's colour by radius: smoothing along the logarithm of the radius
#define MLR_GLOW_RADIAL_END    1.5     //    it ends at this many radii of where the ghosts begin
#define MLR_GLOW_RAY_LENGTH    0.35    // the rays' smoothing along the logarithm of the radius,
#define MLR_GLOW_RAY_WIDTH     0.75    //    and across, degrees
#define MLR_GLOW_RAY_MOST      0.5     // the largest change of colour by a ray, a share of the glow
#define MLR_GLOW_BAND_HALF     1.4     // the band's half width and length, in radii of the saturated patch
#define MLR_GLOW_BAND_REACH    12
#define MLR_GLOW_PASSES        2
#define MLR_GLOW_GREEN         1       // the slider Green at first
#define MLR_GLOW_NEBULA        1       // the slider Keep nebula at first
#define MLR_GLOW_OVER_SMOOTH   2       //    cells: how finely it looks at what is there
#define MLR_GLOW_EDGE          0.2     // the slider Soft edge at first: the correction fades out over this share of the reach
#define MLR_GLOW_EDGE_LEAST    0.02    //    and over this at least
#define MLR_GLOW_GUESS         8       // no ghost known: a disc of so many radii of the saturated patch,
#define MLR_GLOW_GUESS_MIN     150     //    within these px
#define MLR_GLOW_GUESS_MAX     600
#define MLR_GLOW_PHOTOMETRY    1       // the slider Photometry at first
#define MLR_GLOW_LIGHT_FROM    1.1     // the glow is given the star's colour from this many radii of the saturated patch on,
#define MLR_GLOW_LIGHT_RING    2       //    by its light in rings of so many px,
#define MLR_GLOW_LIGHT_ANGLES  2048    //    looked at in at most so many directions
#define MLR_GLOW_LIGHT_LEAST   0.25    //    and without the spikes where this share of a ring is left
#define MLR_GLOW_PHOTO_FACTOR  2       // a star's colour that is so many times off the glow's is only taken when asked for

var MLR_GLOW_FOLLOW = [
   { key: "auto", text: "Automatic (the best measured)" },
   { key: "all", text: "All three alike" },
   { key: "red", text: "Red" },
   { key: "green", text: "Green" },
   { key: "blue", text: "Blue" }
];

// D440: which colour the glow is brought to
var MLR_GLOW_STAR = [
   { key: "auto", text: "Automatic (photometry)" },
   { key: "gaia", text: "Photometry (Gaia)" },
   { key: "glow", text: "From the glow" }
];

/*
 * The settings of a star, whole and within their limits: amount (0 ... 1),
 * reach (image px, null: automatic), follow (a key of MLR_GLOW_FOLLOW), band,
 * green (0 ... 1: the part of the green beyond the star's own colour that is
 * taken out), nebula (0 ... 1: how strictly the colour of the nebula around
 * is kept), edge (0 ... 1: the share of the reach over which the correction
 * fades out), star (a key of MLR_GLOW_STAR), photometry (0 ... 1: how far from
 * the colour of the glow to the star's own colour by photometry), fade
 * (0 ... 1).
 */
function MLRGlowSettings( o )
{
   const s = (o !== null && typeof o === "object") ? o : {};
   const Unit = ( v, d ) => (typeof v === "number" && v === v) ? Math.min( 1, Math.max( 0, v ) ) : d;
   return {
      amount: Unit( s.amount, 1 ),
      reach: (typeof s.reach === "number" && s.reach > 0) ? Math.min( MLR_GLOW_REACH_MAX, Math.max( MLR_GLOW_REACH_MIN, s.reach ) ) : null,
      follow: MLR_GLOW_FOLLOW.some( f => f.key === s.follow ) ? s.follow : "auto",
      band: s.band !== false,
      green: Unit( s.green, MLR_GLOW_GREEN ),
      nebula: Unit( s.nebula, MLR_GLOW_NEBULA ),
      edge: Unit( s.edge, MLR_GLOW_EDGE ),
      star: MLR_GLOW_STAR.some( f => f.key === s.star ) ? s.star : "auto",
      photometry: Unit( s.photometry, MLR_GLOW_PHOTOMETRY ),
      fade: Unit( s.fade, 0 )
   };
}

/*
 * The used stars of a list, their ghosts (numbers only), their settings and
 * what photometry found, with the glow's own colour, as one line of plain
 * text, and read back ([] for anything else): an icon gives the same result
 * where the notes of the ghosts, or Gaia's database, are gone.
 */
function MLRGlowRowsText( rows )
{
   return JSON.stringify( rows.filter( r => r.used && r.glow !== null ).map( r => ( { x: +r.x.toFixed( 2 ), y: +r.y.toFixed( 2 ), settings: r.settings,
                                                                                     star: MLRGlowStarNumbers( r.star ), photo: MLRGlowPhotoNumbers( r.photo ),
                                                                                     own: MLRGlowColourNumbers( r.glow.colour ) } ) ) );
}

/*
 * A colour [ red, 1, blue ] of three numbers above 0, or null.
 */
function MLRGlowColourNumbers( c )
{
   return (Array.isArray( c ) && c.length === 3 && c.every( v => typeof v === "number" && v > 0 && isFinite( v ) )) ? c.map( v => +v.toPrecision( 7 ) ) : null;
}

/*
 * What photometry found of a star (MLRGlowSession.photometry()) with nothing
 * but values of the right kind in it; null where it was not asked.
 */
function MLRGlowPhotoNumbers( p )
{
   if ( p === null || typeof p !== "object" )
      return null;
   if ( p.ok !== true )
      return { ok: false, reason: "it was not found when this icon was made" };
   const colour = MLRGlowColourNumbers( p.colour );
   if ( colour === null || !(p.error > 0) )
      return null;
   const Num = v => (typeof v === "number" && isFinite( v )) ? +v.toPrecision( 6 ) : null;
   return { ok: true, reason: "", colour, error: Num( p.error ), by: (p.by === "spectrum") ? "spectrum" : "index", G: Num( p.G ), index: Num( p.index ),
            release: (p.release === 3) ? 3 : 4, stars: Num( p.stars ) };
}

/*
 * A star of MLRGlowStarsOf() with nothing but numbers of the right kind in
 * it, or null.
 */
function MLRGlowStarNumbers( star )
{
   if ( star === null || typeof star !== "object" || !Array.isArray( star.channels ) || star.channels.length !== 3 )
      return null;
   const Num = v => (typeof v === "number" && isFinite( v )) ? +v.toPrecision( 7 ) : 0;
   const channels = star.channels.map( c =>
   {
      if ( c === null || typeof c !== "object" || !Array.isArray( c.ghosts ) )
         return null;
      const ghosts = c.ghosts.filter( g => g !== null && typeof g === "object" && g.R > 0 ).slice( 0, 8 ).map( g =>
         ( { x: Num( g.x ), y: Num( g.y ), R: Num( g.R ), hole: Num( g.hole ), light: Num( g.light ), sigma: Num( g.sigma ), removed: g.removed === true } ) );
      return { ghosts, removed: c.removed === true };
   } );
   return { x: Num( star.x ), y: Num( star.y ), exact: star.exact === true, disc: Num( star.disc ), channels };
}

function MLRGlowRowsRead( text )
{
   let list = null;
   try
   {
      list = JSON.parse( text );
   }
   catch ( x )
   {
   }
   if ( !Array.isArray( list ) )
      return [];
   return list.filter( r => r !== null && typeof r === "object" && isFinite( r.x ) && isFinite( r.y ) )
              .map( r => ( { x: +r.x, y: +r.y, settings: MLRGlowSettings( r.settings ), star: MLRGlowStarNumbers( r.star ),
                             photo: MLRGlowPhotoNumbers( r.photo ), own: MLRGlowColourNumbers( r.own ) } ) );
}

// ----------------------------------------------------------------------------
// Small tools on grids (Float64Array, row by row)
// ----------------------------------------------------------------------------

/*
 * The medians of b x b blocks of a channel: w x h of them from the full-size
 * pixel ( x0, y0 ).
 */
function MLRGlowBlockMedians( channel, W, x0, y0, w, h, b )
{
   const out = new Float64Array( w*h );
   const v = new Float64Array( b*b );
   for ( let j = 0; j < h; ++j )
   {
      MLRHeartbeat( "glow" );
      for ( let i = 0; i < w; ++i )
      {
         let n = 0;
         for ( let y = 0; y < b; ++y )
         {
            const at = (y0 + j*b + y)*W + x0 + i*b;
            for ( let x = 0; x < b; ++x )
               v[n++] = channel[at + x];
         }
         out[j*w + i] = MLRMedianInPlace( v );
      }
   }
   return out;
}

function MLRGlowGauss( sigma )
{
   const n = Math.max( 1, Math.ceil( 3*sigma ) );
   const k = new Float64Array( 2*n + 1 );
   let sum = 0;
   for ( let i = -n; i <= n; ++i )
      sum += k[i + n] = Math.exp( -0.5*(i/sigma)*(i/sigma) );
   for ( let i = 0; i < k.length; ++i )
      k[i] /= sum;
   return k;
}

/*
 * A symmetric kernel along the columns (axis 0) or the rows (axis 1); zero
 * beyond the ends, or wrapped (angles).
 */
function MLRGlowConvolve( a, h, w, k, axis, wrap )
{
   const out = new Float64Array( a.length );
   const n = k.length >>> 1;
   const L = (axis === 0) ? h : w;
   const step = (axis === 0) ? w : 1;
   const lines = (axis === 0) ? w : h;
   const next = (axis === 0) ? 1 : w;
   MLRHeartbeat( "glow" );
   for ( let l = 0; l < lines; ++l )
   {
      const at = l*next;
      for ( let i = 0; i < L; ++i )
      {
         let s = 0;
         for ( let d = -n; d <= n; ++d )
         {
            let q = i + d;
            if ( wrap )
               q = ((q % L) + L) % L;
            else if ( q < 0 || q >= L )
               continue;
            s += k[d + n]*a[at + q*step];
         }
         out[at + i*step] = s;
      }
   }
   return out;
}

/*
 * Weighted Gaussian means along both axes: { v, b } (b: the weights' own
 * smoothing).
 */
function MLRGlowSmooth( v, weights, h, w, sigmaRows, sigmaCols )
{
   let a = new Float64Array( v.length );
   let b = Float64Array.from( weights );
   for ( let q = 0; q < a.length; ++q )
      a[q] = v[q]*weights[q];
   for ( const [ axis, sigma ] of [ [ 0, sigmaRows ], [ 1, sigmaCols ] ] )
      if ( sigma > 0 )
      {
         const k = MLRGlowGauss( sigma );
         a = MLRGlowConvolve( a, h, w, k, axis, false );
         b = MLRGlowConvolve( b, h, w, k, axis, false );
      }
   for ( let q = 0; q < a.length; ++q )
      a[q] /= Math.max( b[q], 1e-9 );
   return { v: a, b };
}

/*
 * A plane and its weights on nr radii r0, r0 + 1, ... and nt angles about
 * ( cx, cy ): { p, w } (weighted bilinear means; w 0 outside the plane).
 */
function MLRGlowPolar( v, weights, h, w, cx, cy, r0, nr, nt )
{
   const p = new Float64Array( nr*nt );
   const pw = new Float64Array( nr*nt );
   MLRHeartbeat( "glow" );
   for ( let j = 0; j < nt; ++j )
   {
      const t = 2*Math.PI*j/nt;
      const c = Math.cos( t );
      const s = Math.sin( t );
      for ( let i = 0; i < nr; ++i )
      {
         const x = cx + (r0 + i)*c;
         const y = cy + (r0 + i)*s;
         const xi = Math.floor( x );
         const yi = Math.floor( y );
         if ( xi < -1 || yi < -1 || xi >= w || yi >= h )
            continue;
         const fx = x - xi;
         const fy = y - yi;
         let sum = 0;
         let sw = 0;
         for ( let dy = 0; dy < 2; ++dy )
            for ( let dx = 0; dx < 2; ++dx )
            {
               const X = xi + dx;
               const Y = yi + dy;
               if ( X < 0 || Y < 0 || X >= w || Y >= h )
                  continue;
               const q = Y*w + X;
               const k = ((dx === 0) ? 1 - fx : fx)*((dy === 0) ? 1 - fy : fy)*weights[q];
               sum += k*v[q];
               sw += k;
            }
         if ( sw > 1e-6 )
            p[i*nt + j] = sum/sw;
         pw[i*nt + j] = sw;
      }
   }
   return { p, w: pw };
}

/*
 * A polar table (nr radii from r0, nt angles) at a radius and an angle; 0
 * outside its radii.
 */
function MLRGlowPolarAt( tab, nr, nt, r0, r, t )
{
   const fr = r - r0;
   const i = Math.floor( fr );
   if ( i < -1 || i >= nr )
      return 0;
   const turn = t/(2*Math.PI);
   const ft = (turn - Math.floor( turn ))*nt;
   const j = Math.floor( ft );
   const a = fr - i;
   const b = ft - j;
   const j0 = j % nt;
   const j1 = (j + 1) % nt;
   let s = 0;
   if ( i >= 0 )
      s += (1 - a)*((1 - b)*tab[i*nt + j0] + b*tab[i*nt + j1]);
   if ( i + 1 < nr )
      s += a*((1 - b)*tab[(i + 1)*nt + j0] + b*tab[(i + 1)*nt + j1]);
   return s;
}

/*
 * A table of radii 0, 1, 2, ..., held at its ends.
 */
function MLRGlowProfileAt( tab, r )
{
   const f = Math.min( Math.max( r, 0 ), tab.length - 1 );
   const i = Math.min( Math.floor( f ), tab.length - 2 );
   return tab[i] + (f - i)*(tab[i + 1] - tab[i]);
}

function MLRGlowStep( x )
{
   const q = (x <= 0) ? 0 : ((x >= 1) ? 1 : x);
   return q*q*(3 - 2*q);
}

/*
 * The running median over (2p + 1)^2 cells, the edges mirrored.
 */
function MLRGlowMedianFilter( a, h, w, p )
{
   const out = new Float64Array( a.length );
   const v = new Float64Array( (2*p + 1)*(2*p + 1) );
   const Mirror = ( i, n ) =>
   {
      while ( i < 0 || i >= n )
         i = (i < 0) ? -i : 2*(n - 1) - i;
      return i;
   };
   for ( let j = 0; j < h; ++j )
   {
      MLRHeartbeat( "glow" );
      for ( let i = 0; i < w; ++i )
      {
         let n = 0;
         for ( let y = j - p; y <= j + p; ++y )
         {
            const at = Mirror( y, h )*w;
            for ( let x = i - p; x <= i + p; ++x )
               v[n++] = a[at + Mirror( x, w )];
         }
         out[j*w + i] = MLRMedianInPlace( v );
      }
   }
   return out;
}

/*
 * The smoothest surface (Laplace's equation) through the known cells,
 * mirrored at the borders: the half-size problem first, its answer the start
 * of red-black sweeps with over-relaxation.
 */
function MLRGlowMembrane( v, known, h, w, sweeps )
{
   const u = new Float64Array( v.length );
   let n = 0;
   let sum = 0;
   for ( let q = 0; q < u.length; ++q )
      if ( known[q] )
      {
         u[q] = v[q];
         sum += v[q];
         ++n;
      }
   if ( n === 0 || n === u.length )
      return u;
   if ( Math.min( h, w ) >= 6 )
   {
      const h2 = (h + 1) >>> 1;
      const w2 = (w + 1) >>> 1;
      const c = new Float64Array( h2*w2 );
      const k = new Float64Array( h2*w2 );
      for ( let j = 0; j < h; ++j )
         for ( let i = 0; i < w; ++i )
            if ( known[j*w + i] )
            {
               const q = (j >>> 1)*w2 + (i >>> 1);
               c[q] += v[j*w + i];
               ++k[q];
            }
      for ( let q = 0; q < c.length; ++q )
         if ( k[q] > 0 )
            c[q] /= k[q];
      const up = MLRGlowMembrane( c, k, h2, w2, sweeps );
      for ( let j = 0; j < h; ++j )
         for ( let i = 0; i < w; ++i )
            if ( !known[j*w + i] )
               u[j*w + i] = up[(j >>> 1)*w2 + (i >>> 1)];
   }
   else
      for ( let q = 0; q < u.length; ++q )
         if ( !known[q] )
            u[q] = sum/n;
   MLRHeartbeat( "glow" );
   for ( let s = 0; s < 2*sweeps; ++s )
      for ( let j = 0; j < h; ++j )
      {
         const up = (j > 0) ? -w : 0;
         const down = (j < h - 1) ? w : 0;
         for ( let i = (j + s) & 1; i < w; i += 2 )
         {
            const q = j*w + i;
            if ( !known[q] )
               u[q] += 1.5*(0.25*(u[q + up] + u[q + down] + u[(i > 0) ? q - 1 : q] + u[(i < w - 1) ? q + 1 : q]) - u[q]);
         }
      }
   return u;
}

/*
 * Weighted least squares of y on the columns of B (rows x n): the
 * coefficients, with a small ridge; zeros where nothing can be solved.
 */
function MLRGlowSolve( B, n, y, weights, ridge )
{
   const A = new Float64Array( n*n );
   const b = new Float64Array( n );
   for ( let i = 0; i < y.length; ++i )
   {
      const g = weights[i];
      if ( !(g > 0) )
         continue;
      const at = i*n;
      for ( let k = 0; k < n; ++k )
      {
         const t = g*B[at + k];
         b[k] += t*y[i];
         for ( let l = 0; l <= k; ++l )
            A[k*n + l] += t*B[at + l];
      }
   }
   let trace = 0;
   for ( let k = 0; k < n; ++k )
      trace += A[k*n + k];
   for ( let k = 0; k < n; ++k )
   {
      for ( let l = k + 1; l < n; ++l )
         A[k*n + l] = A[l*n + k];
      A[k*n + k] += ridge*trace/n + 1e-30;
   }
   const L = MLRCholesky( A, n );
   return (L !== null) ? MLRCholeskySolve( L, n, b ) : new Float64Array( n );
}

function MLRGlowMedianOf( list )
{
   return (list.length > 0) ? MLRMedianInPlace( Float64Array.from( list ) ) : NaN;
}

// ----------------------------------------------------------------------------
// What is there: the star, its spikes, its glow
// ----------------------------------------------------------------------------

/*
 * The radius (cells) of the saturated patch: the largest up to which at
 * least 80 % of the disc is within 80 % of the brightest value near the star.
 */
function MLRGlowSaturated( P, r, h, w )
{
   const L = new Float64Array( h*w );
   let top = 0;
   for ( let q = 0; q < L.length; ++q )
   {
      L[q] = Math.max( P[0][q], P[1][q], P[2][q] );
      if ( r[q] < 6 && L[q] > top )
         top = L[q];
   }
   const list = [];
   for ( let q = 0; q < L.length; ++q )
      if ( L[q] > 0.8*top )
         list.push( r[q] );
   list.sort( ( a, b ) => a - b );
   let best = 1;
   for ( let n = 0; n < list.length; ++n )
      if ( n + 1 >= 0.8*Math.PI*list[n]*list[n] )
         best = Math.max( best, list[n] );
   return best;
}

/*
 * The directions (degrees) of the diffraction spikes: narrow maxima of the
 * light over its ring's median between the radii r1 and r2.
 */
function MLRGlowSpikes( L, weights, h, w, sx, sy, r1, r2 )
{
   const nt = 720;
   const nr = Math.max( 4, Math.floor( r2 - r1 ) );
   const { p, w: pw } = MLRGlowPolar( L, weights, h, w, sx, sy, r1, nr, nt );
   const med = [];
   let sky = Infinity;
   for ( let i = 0; i < nr; ++i )
   {
      const list = [];
      for ( let j = 0; j < nt; ++j )
         if ( pw[i*nt + j] > 0.5 )
            list.push( p[i*nt + j] );
      if ( list.length > 20 )
      {
         list.sort( ( a, b ) => a - b );
         med.push( { i, m: MLRGlowMedianOf( list ) } );
         sky = Math.min( sky, list[Math.floor( 0.1*(list.length - 1) )] );
      }
   }
   const prof = new Float64Array( nt );
   for ( let j = 0; j < nt; ++j )
   {
      const list = [];
      for ( const { i, m } of med )
         if ( pw[i*nt + j] > 0.5 )
            list.push( (p[i*nt + j] - sky)/Math.max( m - sky, 1e-12 ) );
      prof[j] = (list.length > 0) ? MLRGlowMedianOf( list ) : 1;
   }
   const ex = new Float64Array( nt );
   const near = new Float64Array( 81 );
   for ( let j = 0; j < nt; ++j )
   {
      for ( let k = -40; k <= 40; ++k )
         near[k + 40] = prof[(j + k + nt) % nt];
      ex[j] = prof[j] - MLRMedianInPlace( near );
   }
   const centre = MLRMedian( ex );
   const s = 1.48*MLRMedian( ex.map( v => Math.abs( v - centre ) ) ) + 1e-9;
   const found = [];
   for ( let j = 0; j < nt; ++j )
      if ( ex[j] > Math.max( 0.5, 8*s ) && ex[j] >= ex[(j + nt - 1) % nt] && ex[j] > ex[(j + 1) % nt] )
         found.push( j );
   found.sort( ( a, b ) => ex[b] - ex[a] );
   const out = [];
   for ( const j of found )
   {
      const a = 360*j/nt;
      if ( out.every( b => Math.min( Math.abs( a - b ), 360 - Math.abs( a - b ) ) > 8 ) )
         out.push( a );
   }
   return out.slice( 0, 8 );
}

/*
 * The glow's light by radius (cells): ring medians over the lowest far one,
 * never rising outward.
 */
function MLRGlowProfile( L, weights, h, w, sx, sy, nr )
{
   const nt = 360;
   const { p, w: pw } = MLRGlowPolar( L, weights, h, w, sx, sy, 0, nr, nt );
   const s = new Float64Array( nr );
   let first = -1;
   for ( let i = 0; i < nr; ++i )
   {
      const list = [];
      for ( let j = 0; j < nt; ++j )
         if ( pw[i*nt + j] > 0.5 )
            list.push( p[i*nt + j] );
      if ( list.length >= 12 )
      {
         s[i] = MLRGlowMedianOf( list );
         if ( first < 0 )
            first = i;
      }
      else
         s[i] = (first >= 0) ? s[i - 1] : NaN;
   }
   if ( first < 0 )
      return { s: s.fill( 0 ), sky: 0 };
   s.fill( s[first], 0, first );
   let sky = Infinity;
   for ( let i = nr >>> 1; i < nr; ++i )
      sky = Math.min( sky, s[i] );
   for ( let i = 0; i < nr; ++i )
   {
      s[i] = Math.max( s[i] - sky, 0 );
      if ( i > 0 )
         s[i] = Math.min( s[i], s[i - 1] );
   }
   return { s, sky };
}

/*
 * The slope of the ring medians y against x (arrays), or NaN.
 */
function MLRGlowSlope( x, y )
{
   const n = x.length;
   if ( n < 4 )
      return NaN;
   let mx = 0, my = 0;
   for ( let i = 0; i < n; ++i )
   {
      mx += x[i]/n;
      my += y[i]/n;
   }
   let xx = 0, xy = 0;
   for ( let i = 0; i < n; ++i )
   {
      xx += (x[i] - mx)*(x[i] - mx);
      xy += (x[i] - mx)*(y[i] - my);
   }
   return xy/xx;
}

/*
 * The star's own colour [ red, 1, blue ] close to it: the slopes of the red
 * and blue ring medians against the green ones, from the core to
 * MLR_GLOW_COLOUR_ZONE core radii, without the rows of the band. About a
 * small star the steep glow itself is left out with the small stars, so the
 * zone grows (to most cells) until enough rings are seen.
 */
function MLRGlowStarColour( P, valid, G, most )
{
   const { h, w } = G;
   const weights = Float64Array.from( valid );
   for ( let j = 0; j < h; ++j )
      if ( Math.abs( j - G.sy ) <= MLR_GLOW_BAND_HALF*G.rSat )
         weights.fill( 0, j*w, (j + 1)*w );
   const nt = 360;
   let nr = Math.max( 6, Math.floor( (MLR_GLOW_COLOUR_ZONE - 1)*G.rCore ) );
   for ( ;; )
   {
      const T = P.map( p => MLRGlowPolar( p, weights, h, w, G.sx, G.sy, G.rCore, nr, nt ) );
      const m = [ [], [], [] ];
      for ( let i = 0; i < nr; ++i )
      {
         const lists = [ [], [], [] ];
         for ( let j = 0; j < nt; ++j )
            if ( T[0].w[i*nt + j] > 0.5 )
               for ( let c = 0; c < 3; ++c )
                  lists[c].push( T[c].p[i*nt + j] );
         if ( lists[0].length > 30 )
            for ( let c = 0; c < 3; ++c )
               m[c].push( MLRGlowMedianOf( lists[c] ) );
      }
      if ( m[0].length >= 6 || G.rCore + nr > most )
         return [ MLRGlowSlope( m[1], m[0] ), 1, MLRGlowSlope( m[1], m[2] ) ];
      nr = Math.ceil( 1.3*nr );
   }
}

// ----------------------------------------------------------------------------
// What is left of the ghosts, the star's coloured rays, the band
// ----------------------------------------------------------------------------

/*
 * The radial shapes of a ghost's leftover at the radius rho (px): the donut
 * itself, and the donut with a slope from its hole to its edge.
 */
function MLRGlowShapes( g, rho )
{
   const soft = MLR_GLOW_SOFT*g.R;
   const hole = g.hole*g.R;
   let t = MLRGlowStep( (g.R + soft - rho)/(2*soft) );
   if ( hole > 0 )
      t *= MLRGlowStep( (rho - hole + soft)/(2*soft) );
   return [ t, 2*t*(rho - 0.5*(g.R + hole))/(g.R - hole) ];
}

/*
 * The shapes of a ghost at the cell ( x, y ): the donut and its slope, each
 * with the changes with the angle about the ghost's centre to order
 * MLR_GLOW_ORDERS; into out at the index at.
 */
function MLRGlowBasis( g, G, x, y, out, at )
{
   const dx = x - G.sx - g.x/G.b;
   const dy = y - G.sy - g.y/G.b;
   const s = MLRGlowShapes( g, G.b*Math.hypot( dx, dy ) );
   const t = Math.atan2( dy, dx );
   const n = 2*MLR_GLOW_ORDERS + 1;
   out[at] = s[0];
   out[at + n] = s[1];
   for ( let m = 1; m <= MLR_GLOW_ORDERS; ++m )
   {
      const c = Math.cos( m*t );
      const q = Math.sin( m*t );
      out[at + 2*m - 1] = c*s[0];
      out[at + 2*m] = q*s[0];
      out[at + n + 2*m - 1] = c*s[1];
      out[at + n + 2*m] = q*s[1];
   }
}

/*
 * What is left of all ghosts, in both planes at once: plane 0 holds red's
 * less green's, plane 1 blue's less green's. Each ghost has its shapes about
 * its own centre; under them each plane has a ground: a surface of the second
 * order and the glow's profile (even, and changing once about the star). A
 * ghost's light is held near zero by how surely it was measured: a leftover
 * of MLR_GLOW_PRIOR times its uncertainty costs nothing much, a larger one
 * has to show. Returns the two maps.
 */
function MLRGlowFitGhosts( res, weights, sigma, ghosts, a, G )
{
   const { h, w } = G;
   const nb = 2*(2*MLR_GLOW_ORDERS + 1);
   const ng = ghosts.length;
   const nq = 9;
   const nu = ng*nb + 2*nq;
   const cells = [];
   const Rb = G.reachCells;
   for ( let j = 0; j < h; j += 2 )
      for ( let i = 0; i < w; i += 2 )
         if ( Math.hypot( i - G.sx, j - G.sy ) < Rb )
            cells.push( j*w + i );
   const n = cells.length;
   const B = new Float64Array( n*ng*nb );
   const ground = new Float64Array( n*nq );
   let top = 1e-30;
   cells.forEach( q => top = Math.max( top, G.glow[q] ) );
   MLRHeartbeat( "glow" );
   for ( let k = 0; k < n; ++k )
   {
      const i = cells[k] % w;
      const j = (cells[k] - i)/w;
      for ( let g = 0; g < ng; ++g )
         MLRGlowBasis( ghosts[g], G, i, j, B, (k*ng + g)*nb );
      const u = (i - G.sx)/Rb;
      const v = (j - G.sy)/Rb;
      const s = G.glow[cells[k]]/top;
      const r = Math.max( Math.hypot( u, v ), 1e-12 );
      ground.set( [ 1, u, v, u*u, u*v, v*v, s, s*u/r, s*v/r ], k*nq );
   }
   const prior = new Float64Array( nu );
   ghosts.forEach( ( g, k ) =>
   {
      if ( g.light > 0 && g.sigma > 0 )
      {
         const tau = MLR_GLOW_PRIOR*Math.max( g.sigma, 0.05*g.light )/a[g.channel];
         for ( let l = 0; l < nb; ++l )
            prior[k*nb + l] = 1/((l === 0) ? tau*tau : 0.25*tau*tau);
      }
   } );
   // the columns of each plane, and the sign a ghost has there
   const use = [ 0, 1 ].map( p =>
   {
      const list = [];
      ghosts.forEach( ( g, k ) =>
      {
         if ( g.channel === 1 || g.channel === 2*p )
            list.push( { k, sign: (g.channel === 1) ? -1 : 1 } );
      } );
      return list;
   } );
   // as many cells as one patch of the nebula has count as one
   const alike = Math.max( 1, Math.pow( MLR_GLOW_ALIKE*Rb/2, 2 ) );
   const W = [ 0, 1 ].map( p => Float64Array.from( cells, q => weights[p][q]/(sigma[p]*sigma[p]*alike) ) );
   let co = new Float64Array( nu );
   for ( let pass = 0; pass < 2; ++pass )
   {
      const N = new Float64Array( nu*nu );
      const rhs = new Float64Array( nu );
      for ( let p = 0; p < 2; ++p )
      {
         MLRHeartbeat( "glow" );
         const m = use[p].length*nb + nq;
         const col = new Int32Array( m );
         use[p].forEach( ( e, l ) =>
         {
            for ( let i = 0; i < nb; ++i )
               col[l*nb + i] = e.k*nb + i;
         } );
         for ( let i = 0; i < nq; ++i )
            col[m - nq + i] = ng*nb + p*nq + i;
         const row = new Float64Array( m );
         for ( let k = 0; k < n; ++k )
         {
            const g = W[p][k];
            if ( !(g > 0) )
               continue;
            MLRGlowRow( row, B, ground, use[p], k, ng, nb, nq );
            const y = res[p][cells[k]];
            for ( let i = 0; i < m; ++i )
            {
               const v = g*row[i];
               if ( v === 0 )
                  continue;
               rhs[col[i]] += v*y;
               const at = col[i]*nu;
               for ( let l = 0; l <= i; ++l )
                  N[at + col[l]] += v*row[l];
            }
         }
      }
      let trace = 0;
      for ( let i = 0; i < nu; ++i )
         trace += N[i*nu + i];
      for ( let i = 0; i < nu; ++i )
      {
         for ( let l = i + 1; l < nu; ++l )
            N[i*nu + l] = N[l*nu + i];
         N[i*nu + i] += prior[i] + 1e-9*trace/nu;
      }
      const L = MLRCholesky( N, nu );
      if ( L === null )
         break;
      co = MLRCholeskySolve( L, nu, rhs );
      if ( pass === 0 )
         for ( let p = 0; p < 2; ++p )
         {
            // once more without the cells far off (small stars, filaments)
            const row = new Float64Array( use[p].length*nb + nq );
            const e = new Float64Array( n );
            const seen = [];
            for ( let k = 0; k < n; ++k )
            {
               if ( !(W[p][k] > 0) )
                  continue;
               MLRGlowRow( row, B, ground, use[p], k, ng, nb, nq );
               let v = res[p][cells[k]];
               use[p].forEach( ( u, l ) =>
               {
                  for ( let i = 0; i < nb; ++i )
                     v -= row[l*nb + i]*co[u.k*nb + i];
               } );
               for ( let i = 0; i < nq; ++i )
                  v -= row[row.length - nq + i]*co[ng*nb + p*nq + i];
               e[k] = v;
               seen.push( v );
            }
            const centre = MLRGlowMedianOf( seen );
            const limit = 3*(1.48*MLRGlowMedianOf( seen.map( v => Math.abs( v - centre ) ) ) + 1e-30);
            for ( let k = 0; k < n; ++k )
               if ( Math.abs( e[k] ) >= limit )
                  W[p][k] = 0;
         }
   }
   const maps = [ new Float64Array( h*w ), new Float64Array( h*w ) ];
   const b = new Float64Array( nb );
   ghosts.forEach( ( g, k ) =>
   {
      MLRHeartbeat( "glow" );
      const far = 1.1*g.R/G.b;
      for ( let j = 0; j < h; ++j )
         for ( let i = 0; i < w; ++i )
         {
            if ( Math.hypot( i - G.sx - g.x/G.b, j - G.sy - g.y/G.b ) > far )
               continue;
            MLRGlowBasis( g, G, i, j, b, 0 );
            let v = 0;
            for ( let l = 0; l < nb; ++l )
               v += b[l]*co[k*nb + l];
            for ( let p = 0; p < 2; ++p )
               if ( g.channel === 1 )
                  maps[p][j*w + i] -= v;
               else if ( g.channel === 2*p )
                  maps[p][j*w + i] += v;
         }
   } );
   return maps;
}

/*
 * The row of a cell in a plane: the shapes of the ghosts seen there, with
 * their sign, and the ground.
 */
function MLRGlowRow( row, B, ground, use, k, ng, nb, nq )
{
   let at = 0;
   for ( const { k: g, sign } of use )
   {
      const from = (k*ng + g)*nb;
      for ( let i = 0; i < nb; ++i )
         row[at++] = sign*B[from + i];
   }
   for ( let i = 0; i < nq; ++i )
      row[at++] = ground[k*nq + i];
}

/*
 * The star's own part of a plane of what is left, a share of the glow's
 * light: a table of nr radii from the core and MLR_GLOW_RAY_ANGLES angles.
 * Its first term is the same at all angles and fine along the radius, from
 * the core to a little past where the ghosts begin; the second is slow along
 * the radius and free across the angle: the slope of the plane against the
 * glow's profile, with a level beside it, so that a level of the nebula's
 * colour does not count.
 */
function MLRGlowFitRays( res, weights, G )
{
   const nt = MLR_GLOW_RAY_ANGLES;
   const nr = G.nrStar;
   const r0 = G.rCore;
   const { p, w: pw } = MLRGlowPolar( res, weights, G.h, G.w, G.sx, G.sy, r0, nr, nt );
   const l0 = Math.log( r0 );
   const step = (Math.log( r0 + nr - 1 ) - l0)/(nr - 1);
   // from the radii to even steps of their logarithm, and back: the two
   // neighbours and the second's share
   const To = [], Back = [];
   for ( let i = 0; i < nr; ++i )
   {
      const l = l0 + i*step;
      const a = Math.min( Math.max( Math.floor( Math.exp( l ) - r0 ), 0 ), nr - 2 );
      const u = (l - Math.log( r0 + a ))/(Math.log( r0 + a + 1 ) - Math.log( r0 + a ));
      To.push( { a, u: Math.min( Math.max( u, 0 ), 1 ) } );
      const f = Math.min( (Math.log( r0 + i ) - l0)/step, nr - 1 );
      const c = Math.min( Math.floor( f ), nr - 2 );
      Back.push( { a: c, u: f - c } );
   }
   const Resample = ( v, n, table ) =>
   {
      const out = new Float64Array( nr*n );
      for ( let i = 0; i < nr; ++i )
      {
         const { a, u } = table[i];
         for ( let j = 0; j < n; ++j )
            out[i*n + j] = (1 - u)*v[a*n + j] + u*v[(a + 1)*n + j];
      }
      return out;
   };
   const s = new Float64Array( nr );
   for ( let i = 0; i < nr; ++i )
      s[i] = MLRGlowProfileAt( G.s, r0 + i );
   const Most = v => Math.max( -MLR_GLOW_RAY_MOST, Math.min( MLR_GLOW_RAY_MOST, v ) );

   // the term by radius alone
   let num = new Float64Array( nr );
   let den = new Float64Array( nr );
   for ( let i = 0; i < nr; ++i )
      for ( let j = 0; j < nt; ++j )
      {
         num[i] += p[i*nt + j]*pw[i*nt + j]*s[i];
         den[i] += pw[i*nt + j]*s[i]*s[i];
      }
   const k0 = MLRGlowGauss( MLR_GLOW_RADIAL_LENGTH/step );
   num = MLRGlowConvolve( Resample( num, 1, To ), nr, 1, k0, 0, false );
   den = MLRGlowConvolve( Resample( den, 1, To ), nr, 1, k0, 0, false );
   const q0 = Resample( num.map( ( v, i ) => v/(den[i] + 1e-30) ), 1, Back );
   for ( let i = 0; i < nr; ++i )
   {
      q0[i] = Most( q0[i] )*(1 - MLRGlowStep( (r0 + i - G.radialFrom)/(G.radialFrom*(MLR_GLOW_RADIAL_END - 1)) ));
      for ( let j = 0; j < nt; ++j )
         p[i*nt + j] -= q0[i]*s[i];
   }

   // the rays
   const kr = MLRGlowGauss( MLR_GLOW_RAY_LENGTH/step );
   const kt = MLRGlowGauss( MLR_GLOW_RAY_WIDTH/(360/nt) );
   const Sum = f =>
   {
      const v = new Float64Array( nr*nt );
      for ( let i = 0; i < nr; ++i )
         for ( let j = 0; j < nt; ++j )
            v[i*nt + j] = pw[i*nt + j]*f( i, i*nt + j );
      return MLRGlowConvolve( MLRGlowConvolve( Resample( v, nt, To ), nr, nt, kr, 0, false ), nr, nt, kt, 1, true );
   };
   const S0 = Sum( () => 1 );
   const S1 = Sum( i => s[i] );
   const S2 = Sum( i => s[i]*s[i] );
   const R0 = Sum( ( i, q ) => p[q] );
   const R1 = Sum( ( i, q ) => s[i]*p[q] );
   const lq = new Float64Array( nr*nt );
   for ( let i = 0; i < nr; ++i )
   {
      const d = new Float64Array( nt );
      for ( let j = 0; j < nt; ++j )
         d[j] = S0[i*nt + j]*S2[i*nt + j] - S1[i*nt + j]*S1[i*nt + j];
      // where little of the glow was seen (a spike), nothing
      const floor = 0.05*MLRMedian( d ) + 1e-60;
      for ( let j = 0; j < nt; ++j )
      {
         const q = i*nt + j;
         lq[q] = Most( (S0[q]*R1[q] - S1[q]*R0[q])/(d[j] + floor) );
      }
   }
   const q = Float32Array.from( Resample( lq, nt, Back ) );
   for ( let i = 0; i < nr; ++i )
      for ( let j = 0; j < nt; ++j )
         q[i*nt + j] += q0[i];
   return q;
}

/*
 * The star's own part at a place (cells from the star).
 */
function MLRGlowRaysAt( G, q, dx, dy )
{
   const r = Math.hypot( dx, dy );
   if ( r >= G.reachCells || r <= G.rCore )
      return 0;
   const rc = Math.min( r, G.rCore + G.nrStar - 1 );
   return MLRGlowPolarAt( q, G.nrStar, MLR_GLOW_RAY_ANGLES, G.rCore, rc, Math.atan2( dy, dx ) )*MLRGlowProfileAt( G.s, r )*
          MLRGlowStep( (G.reachCells - r)/(0.1*G.reachCells) )*MLRGlowStep( (r - G.rCore)/(0.25*G.rCore) );
}

/*
 * The band along the rows through the star, as a map: what stands over the
 * rows just above and below it, smooth along the row.
 */
function MLRGlowFitBand( res, weights, G )
{
   const { h, w } = G;
   const map = new Float64Array( h*w );
   const half = MLR_GLOW_BAND_HALF*G.rSat;
   const reach = Math.min( MLR_GLOW_BAND_REACH*G.rSat, 0.95*G.halfCells );
   const n = Math.ceil( half );
   const m = Math.max( 3, n >>> 1 );
   const first = Math.max( 0, Math.round( G.sy ) - n - m );
   const last = Math.min( h - 1, Math.round( G.sy ) + n + m );
   const rows = last - first + 1;
   if ( rows < 2*n )
      return map;
   const a = MLRGlowSmooth( res.subarray( first*w, (last + 1)*w ), weights.subarray( first*w, (last + 1)*w ), rows, w, 0, Math.max( 2, 0.6*half ) );
   const B = new Float64Array( 2*rows );
   for ( let j = 0; j < rows; ++j )
   {
      B[2*j] = 1;
      B[2*j + 1] = first + j - G.sy;
   }
   let out = new Float64Array( rows*w );
   const y = new Float64Array( rows );
   const g = new Float64Array( rows );
   for ( let i = 0; i < w; ++i )
   {
      let seen = 0;
      for ( let j = 0; j < rows; ++j )
      {
         y[j] = a.v[j*w + i];
         g[j] = (Math.abs( B[2*j + 1] ) > half) ? a.b[j*w + i] : 0;
         if ( g[j] > 0 )
            ++seen;
      }
      if ( seen < 4 )
         continue;
      const co = MLRGlowSolve( B, 2, y, g, 1e-6 );
      for ( let j = 0; j < rows; ++j )
         if ( a.b[j*w + i] > 0 )
            out[j*w + i] = (y[j] - co[0] - co[1]*B[2*j + 1])*MLRGlowStep( (half - Math.abs( B[2*j + 1] ))/(0.25*half) );
   }
   out = MLRGlowSmooth( out, new Float64Array( rows*w ).fill( 1 ), rows, w, 1, 0 ).v;
   for ( let i = 0; i < w; ++i )
   {
      const d = Math.abs( i - G.sx );
      const t = MLRGlowStep( (reach - d)/(0.2*reach) )*MLRGlowStep( (d - G.rCore)/(0.3*G.rCore) );
      for ( let j = 0; j < rows; ++j )
         map[(first + j)*w + i] = t*out[j*w + i];
   }
   return map;
}

// ----------------------------------------------------------------------------
// The glow's light, for the star's colour by photometry
// ----------------------------------------------------------------------------

/*
 * The light of the evened glow in green by the distance from the star, over
 * what is there at the reach: { from, step (cells), s }, the medians of rings
 * of MLR_GLOW_LIGHT_RING px of the full image, never rising outward. The
 * rings begin inside the core that is otherwise left alone, so that the
 * star's colour can begin softly. R: the largest ghost's radius, px.
 */
function MLRGlowLight( green, W, H, glow, R )
{
   const G = glow.G;
   const b = G.b;
   const D = MLRGlowChange( [ { glow, settings: MLRGlowSettings( {} ) } ], { x0: G.x0/b, y0: G.y0/b, width: G.w, height: G.h, scale: b } )[1];
   const from = MLR_GLOW_LIGHT_FROM*G.rSat*b;
   const n = Math.max( 2, Math.ceil( (G.reachCells*b - from)/MLR_GLOW_LIGHT_RING ) );
   const spikes = glow.spikes.map( a => [ Math.cos( a*Math.PI/180 ), Math.sin( a*Math.PI/180 ) ] );
   const s = new Float64Array( n );
   for ( let k = 0; k < n; ++k )
   {
      MLRHeartbeat( "glow" );
      const all = [];
      const free = [];
      for ( const at of [ 0.25, 0.75 ] )
      {
         const r = from + (k + at)*MLR_GLOW_LIGHT_RING;
         const nt = Math.min( MLR_GLOW_LIGHT_ANGLES, Math.ceil( 2*Math.PI*r ) );
         const hidden = MLR_GLOW_SPIKE_HALF*R + MLR_GLOW_SPIKE_GROW*r;
         for ( let j = 0; j < nt; ++j )
         {
            const t = 2*Math.PI*j/nt;
            const dx = r*Math.cos( t );
            const dy = r*Math.sin( t );
            const x = Math.round( glow.x + dx );
            const y = Math.round( glow.y + dy );
            const u = Math.floor( (x - G.x0)/b );
            const v = Math.floor( (y - G.y0)/b );
            if ( x < 0 || y < 0 || x >= W || y >= H || u < 0 || v < 0 || u >= G.w || v >= G.h )
               continue;
            const value = green[y*W + x] + D[v*G.w + u];
            all.push( value );
            if ( spikes.every( ( [ c, q ] ) => dx*c + dy*q <= 0 || Math.abs( dx*q - dy*c ) >= hidden ) )
               free.push( value );
         }
      }
      const use = (free.length >= MLR_GLOW_LIGHT_LEAST*all.length) ? free : all;
      s[k] = (use.length >= 8) ? MLRGlowMedianOf( use ) : ((k > 0) ? s[k - 1] : 0);
      if ( k > 0 )
         s[k] = Math.min( s[k], s[k - 1] );
   }
   for ( let k = 0; k < n; ++k )
      s[k] -= s[n - 1];
   return { from: from/b, step: MLR_GLOW_LIGHT_RING/b, s };
}

/*
 * The colour a star's glow is brought to: { photometric, colour, why }. By
 * photometry (photo: MLRGlowSession.photometry()'s, or null) it is the star's
 * own; where that is not asked for, not known or in doubt (why) it is the
 * colour the glow has close to the star.
 */
function MLRGlowTarget( glow, settings, photo )
{
   const Own = why => ( { photometric: false, colour: glow.colour, why } );
   if ( settings.star === "glow" )
      return Own( "" );
   if ( photo === null || photo === undefined )
      return Own( "it was not looked for" );
   if ( !photo.ok )
      return Own( photo.reason );
   if ( settings.star === "auto" )
   {
      const doubt = MLRStarDoubt( photo );
      if ( doubt.length > 0 )
         return Own( doubt );
      if ( [ 0, 2 ].some( c => Math.abs( Math.log( photo.colour[c]/glow.colour[c] ) ) > Math.log( MLR_GLOW_PHOTO_FACTOR ) ) )
         return Own( "it is too far from the colour of the glow to be this star's" );
   }
   return { photometric: true, colour: photo.colour, why: "" };
}

/*
 * What a unit of the glow's light in green becomes on its way to the target:
 * the change of the three colours, or null for none. Green keeps its
 * brightness, or what Go by names: a colour, or the light of all three.
 */
function MLRGlowTint( glow, settings, photo )
{
   const target = MLRGlowTarget( glow, settings, photo );
   if ( !target.photometric || settings.photometry === 0 )
      return null;
   const a = glow.colour;
   const T = a.map( ( v, c ) => v + settings.photometry*(target.colour[c] - v) );
   let k = 1;
   if ( settings.follow === "red" )
      k = a[0]/T[0];
   else if ( settings.follow === "blue" )
      k = a[2]/T[2];
   else if ( settings.follow === "all" )
      k = (a[0] + a[1] + a[2])/(T[0] + T[1] + T[2]);
   return T.map( ( v, c ) => k*v - a[c] );
}

// ----------------------------------------------------------------------------
// The measurement
// ----------------------------------------------------------------------------

/*
 * The ghosts to look at: [ { channel, x, y, R, hole, light, sigma } ], and the reach
 * they give (px). A colour without a note borrows the ghosts of the first
 * that has one; with no note at all, a disc about the star.
 */
function MLRGlowGhostList( star )
{
   const known = (star.ghosts !== null && star.ghosts !== undefined) ? star.ghosts.map( c => (c !== null) ? c.filter( g => g.R > 0 ) : [] ) : [ [], [], [] ];
   const first = known.find( c => c.length > 0 );
   if ( first !== undefined )
   {
      const list = [];
      for ( let c = 0; c < 3; ++c )
         for ( const g of ((known[c].length > 0) ? known[c] : first) )
            list.push( { channel: c, x: g.x, y: g.y, R: g.R, hole: Math.min( Math.max( g.hole || 0, 0 ), 0.9 ),
                         light: (known[c].length > 0 && g.light > 0) ? g.light : 0, sigma: (known[c].length > 0 && g.sigma > 0) ? g.sigma : NaN } );
      return { list, known: true };
   }
   const region = star.region;
   const R = (region !== null && region !== undefined && region.outer > 0) ? region.outer :
             Math.min( MLR_GLOW_GUESS_MAX, Math.max( MLR_GLOW_GUESS_MIN, MLR_GLOW_GUESS*(star.rSaturated || 0) ) );
   return { list: [ 0, 1, 2 ].map( channel => ( { channel, x: 0, y: 0, R, hole: 0, light: 0, sigma: NaN } ) ), known: false };
}

/*
 * The medians of the channels (every so many-th pixel): the image's sky, as
 * the preview's stretch takes it for grey.
 */
function MLRGlowSky( channels )
{
   return channels.slice( 0, 3 ).map( c =>
   {
      const step = Math.max( 1, Math.floor( c.length/200003 ) );
      const v = new Float64Array( Math.floor( (c.length - 1)/step ) + 1 );
      for ( let q = 0; q < v.length; ++q )
         v[q] = c[q*step];
      return MLRMedianInPlace( v );
   } );
}

/*
 * Measures the uneven colour of a star's glow (see the head of this file).
 * star: { x, y, rSaturated, ghosts (MLRGlowStarsOf()'s, per colour, or null),
 * region (MLRGlowRegion()'s, or null) }.
 */
function MLRGlowMeasure( channels, W, H, star, settings )
{
   const No = reason => ( { ok: false, reason, x: star.x, y: star.y } );
   MLRHeartbeat( "glow" );
   const { list: ghosts, known } = MLRGlowGhostList( star );
   const Rmax = Math.max( ...ghosts.map( g => g.R ) );
   const off = Math.max( ...ghosts.map( g => Math.hypot( g.x, g.y ) ) );
   const auto = MLR_GLOW_REACH*Rmax + off;
   const reach = (settings.reach !== null) ? settings.reach : auto;
   const longer = Math.max( 1, reach/auto );
   const b = Math.max( 1, Math.floor( Rmax/110 ) );
   const half = Math.max( MLR_GLOW_WORK*Rmax, 1.3*reach );
   const x0 = Math.max( 0, Math.floor( Math.trunc( star.x - half )/b )*b );
   const y0 = Math.max( 0, Math.floor( Math.trunc( star.y - half )/b )*b );
   const w = Math.floor( (Math.min( W, Math.trunc( star.x + half ) ) - x0)/b );
   const h = Math.floor( (Math.min( H, Math.trunc( star.y + half ) ) - y0)/b );
   if ( w < 40 || h < 40 )
      return No( "too little of the image lies around this star." );
   const P = channels.slice( 0, 3 ).map( c => MLRGlowBlockMedians( c, W, x0, y0, w, h, b ) );
   const n = w*h;
   const G = { b, x0, y0, w, h, sx: (star.x - x0 - 0.5*(b - 1))/b, sy: (star.y - y0 - 0.5*(b - 1))/b, halfCells: half/b, reachCells: reach/b };
   const Rb = Rmax/b;
   const r = new Float64Array( n );
   for ( let j = 0; j < h; ++j )
      for ( let i = 0; i < w; ++i )
         r[j*w + i] = Math.hypot( i - G.sx, j - G.sy );

   // the core that is left alone, the small stars, the spikes
   G.rSat = MLRGlowSaturated( P, r, h, w );
   G.rCore = MLR_GLOW_CORE*G.rSat + 2;
   if ( G.rCore > 0.6*G.reachCells )
      return No( "no bright star with a glow around it was found there." );
   const valid = new Float64Array( n );
   const L0 = new Float64Array( n );
   for ( let q = 0; q < n; ++q )
   {
      L0[q] = (P[0][q] + P[1][q] + P[2][q])/3;
      valid[q] = (r[q] > G.rCore) ? 1 : 0;
   }
   const over = MLRGlowMedianFilter( L0, h, w, 7 );
   const list = [];
   for ( let q = 0; q < n; ++q )
   {
      over[q] = L0[q] - over[q];
      if ( valid[q] > 0 )
         list.push( Math.abs( over[q] ) );
   }
   const noise = 1.48*MLRGlowMedianOf( list );
   for ( let j = 0; j < h; ++j )
      for ( let i = 0; i < w; ++i )
         if ( over[j*w + i] > 6*noise + 0.02*L0[j*w + i] )
            for ( let y = Math.max( 0, j - 3 ); y <= Math.min( h - 1, j + 3 ); ++y )
               valid.fill( 0, y*w + Math.max( 0, i - 3 ), y*w + Math.min( w - 1, i + 3 ) + 1 );
   G.spikes = MLRGlowSpikes( L0, r.map( v => (v > G.rSat + 1) ? 1 : 0 ), h, w, G.sx, G.sy, 1.3*G.rSat + 2, Math.min( 0.6*Rb, 4*G.rSat + 8 ) );
   for ( const a of G.spikes )
   {
      const c = Math.cos( a*Math.PI/180 );
      const s = Math.sin( a*Math.PI/180 );
      for ( let j = 0; j < h; ++j )
         for ( let i = 0; i < w; ++i )
         {
            const dx = i - G.sx;
            const dy = j - G.sy;
            if ( dx*c + dy*s > 0 && Math.abs( dx*s - dy*c ) < MLR_GLOW_SPIKE_HALF*Rb + MLR_GLOW_SPIKE_GROW*r[j*w + i] )
               valid[j*w + i] = 0;
         }
   }

   const a = MLRGlowStarColour( P, valid, G, 0.6*Rb );
   const aR = a[0];
   const aB = a[2];
   if ( !(aR > 0.05 && aR < 20 && aB > 0.05 && aB < 20) )
      return No( "the colour of its glow could not be measured." );
   const D = [ P[0].map( ( v, q ) => v/aR - P[1][q] ), P[2].map( ( v, q ) => v/aB - P[1][q] ) ];

   // the glow's light by radius, the three colours together
   const L = P[1].map( ( v, q ) => (P[0][q]/aR + v + P[2][q]/aB)/3 );
   G.nrStar = Math.max( 3, Math.floor( Math.min( G.reachCells, Math.max( h, w ) ) - G.rCore ) + 1 );
   G.s = MLRGlowProfile( L, valid, h, w, G.sx, G.sy, Math.floor( Math.hypot( h, w ) ) + 2 ).s;
   G.glow = r.map( v => MLRGlowProfileAt( G.s, v ) );

   // the cells beyond every ghost: the nebula's own colour
   const far = new Uint8Array( n );
   let nFar = 0;
   for ( let j = 0; j < h; ++j )
      for ( let i = 0; i < w; ++i )
      {
         const q = j*w + i;
         if ( valid[q] > 0 && ghosts.every( g => Math.hypot( i - G.sx - g.x/b, j - G.sy - g.y/b )*b > MLR_GLOW_REACH*longer*g.R ) )
         {
            far[q] = 1;
            ++nFar;
         }
      }
   if ( nFar < 0.05*n )
      return No( "there is too little sky around its glow. Make the reach smaller." );

   // where the ghosts begin (cells from the star)
   const holes = ghosts.filter( g => g.hole > 0 ).map( g => (MLR_GLOW_INNER*g.hole*g.R - Math.hypot( g.x, g.y ))/b );
   G.radialFrom = (holes.length > 0) ? Math.max( 1.5*G.rCore, Math.min( ...holes ) ) : MLR_GLOW_COLOUR_ZONE*G.rCore;

   const planes = D.map( d =>
   {
      const even = MLRGlowSmooth( d, valid, h, w, 3, 3 ).v;
      const farValues = [];
      for ( let q = 0; q < n; ++q )
         if ( far[q] )
            farValues.push( even[q] );
      const centre = MLRGlowMedianOf( farValues );
      const sigma = 1.48*MLRGlowMedianOf( farValues.map( v => Math.abs( v - centre ) ) ) + 1e-30;
      const weights = valid.map( ( v, q ) => v/(1 + Math.pow( MLR_GLOW_KAPPA*G.glow[q]/sigma, 2 )) );
      return { d, sigma, weights, discs: new Float64Array( n ), rays: null, raysMap: new Float64Array( n ), band: new Float64Array( n ), N: new Float64Array( n ) };
   } );
   // a plane without some of its parts
   const Without = ( p, names ) =>
   {
      const out = Float64Array.from( p.d );
      for ( const name of names )
         for ( let q = 0, v = p[name]; q < n; ++q )
            out[q] -= v[q];
      return out;
   };
   for ( let pass = 0; pass < MLR_GLOW_PASSES; ++pass )
   {
      for ( const p of planes )
         p.N = MLRGlowMembrane( MLRGlowSmooth( Without( p, [ "discs", "raysMap", "band" ] ), valid, h, w, 3, 3 ).v, far, h, w, 30 );
      const discs = MLRGlowFitGhosts( planes.map( p => Without( p, [ "N", "raysMap", "band" ] ) ), planes.map( p => p.weights ), planes.map( p => p.sigma ), ghosts, a, G );
      planes.forEach( ( p, k ) =>
      {
         p.discs = discs[k];
         p.rays = MLRGlowFitRays( Without( p, [ "N", "discs", "band" ] ), p.weights, G );
         p.raysMap = new Float64Array( n );
         for ( let j = 0; j < h; ++j )
            for ( let i = 0; i < w; ++i )
               p.raysMap[j*w + i] = MLRGlowRaysAt( G, p.rays, i - G.sx, j - G.sy );
         p.band = MLRGlowFitBand( Without( p, [ "N", "discs", "raysMap" ] ), valid, G );
      } );
   }

   // green beyond the mean of red and blue, all in the star's own colour and
   // over the image's sky; under the small stars and the spikes from beside
   // them
   const sky = MLRGlowSky( channels );
   const grey = sky[1] - (sky[0]/aR + sky[2]/aB)/2;
   const green = MLRGlowSmooth( D[0].map( ( v, q ) => -(v + D[1][q])/2 - grey ), valid, h, w, 1.5, 1.5 ).v;
   const greener = Float32Array.from( MLRGlowMembrane( green, valid, h, w, 30 ) );
   // how far each plane is from the nebula around it, continued under the glow
   for ( const p of planes )
      p.over = Float32Array.from( MLRGlowMembrane( MLRGlowSmooth( Without( p, [ "N", "band" ] ), valid, h, w, MLR_GLOW_OVER_SMOOTH, MLR_GLOW_OVER_SMOOTH ).v, valid, h, w, 30 ) );
   // of that, the green of the nebula around, continued under the glow
   const nebula = Float32Array.from( planes[0].N, ( v, q ) => Math.max( 0, -(v + planes[1].N[q])/2 - grey ) );

   // how uneven the glow was and is, between the ghosts' hole and their edge,
   // against its light there
   const inner = Math.max( G.rCore, Math.min( ...ghosts.map( g => 0.9*g.hole*g.R/b ) ) );
   const outer = MLR_GLOW_REACH*Rb;
   const Uneven = names =>
   {
      let sum = 0;
      let light = 0;
      for ( const p of planes )
      {
         const v = MLRGlowSmooth( Without( p, names ), valid, h, w, 2, 2 ).v;
         for ( let q = 0; q < n; ++q )
            if ( valid[q] > 0 && r[q] > inner && r[q] < outer )
            {
               sum += v[q]*v[q];
               light += G.glow[q]*G.glow[q];
            }
      }
      return (light > 0) ? 100*Math.sqrt( sum/light ) : 0;
   };
   const report = { worstBefore: Uneven( [ "N" ] ), worstAfter: Uneven( [ "N", "discs", "raysMap", "band" ] ) };

   // how surely each colour's ghosts were removed, in the star's colour
   const sigma = [ 0, 1, 2 ].map( c => Math.max( ...ghosts.filter( g => g.channel === c ).map( g => g.sigma/a[c] ) ) );
   const glow = {
      ok: true, reason: "", x: star.x, y: star.y, reach, known, colour: a, sigma: sigma.every( v => v > 0 ) ? sigma : null, spikes: G.spikes,
      core: G.rCore*b, report,
      G: { b, x0, y0, w, h, sx: G.sx, sy: G.sy, rSat: G.rSat, rCore: G.rCore, nrStar: G.nrStar, reachCells: G.reachCells, halfCells: G.halfCells, s: G.s },
      planes: planes.map( p => ( { discs: Float32Array.from( p.discs ), rays: p.rays, band: Float32Array.from( p.band ), over: p.over } ) ), greener, nebula,
      light: null
   };
   glow.light = MLRGlowLight( channels[1], W, H, glow, Rmax );
   return glow;
}

// ----------------------------------------------------------------------------
// The change
// ----------------------------------------------------------------------------

/*
 * How much each colour counts when a difference is shared out: [ red, green,
 * blue ] adding to 1. A colour that counts all keeps its brightness; on
 * Automatic each counts by how surely its ghosts were measured (the ratios
 * within 1 : 25), all alike where that is not known.
 */
function MLRGlowShares( glow, follow )
{
   if ( follow === "red" )
      return [ 1, 0, 0 ];
   if ( follow === "green" )
      return [ 0, 1, 0 ];
   if ( follow === "blue" )
      return [ 0, 0, 1 ];
   if ( follow === "all" || glow.sigma === null )
      return [ 1/3, 1/3, 1/3 ];
   const most = Math.max( ...glow.sigma );
   const v = glow.sigma.map( s => 1/Math.max( s*s, most*most/25 ) );
   const sum = v[0] + v[1] + v[2];
   return v.map( q => q/sum );
}

/*
 * A change e of a colour that is off by x: as it is, but not past x, and
 * nothing where it goes the other way.
 */
function MLRGlowUpTo( e, x )
{
   return (e*x <= 0) ? 0 : ((Math.abs( e ) > Math.abs( x )) ? x : e);
}

/*
 * What is added to each colour on a tile { x0, y0, width, height, scale }
 * (samples of scale image px): three Float32Arrays, exactly 0 where nothing
 * is changed. items: [ { glow, settings, photo } ] (photo: what photometry
 * found of the star, MLRGlowTarget(), or none).
 */
function MLRGlowChange( items, tile )
{
   const out = [ 0, 1, 2 ].map( () => new Float32Array( tile.width*tile.height ) );
   for ( const { glow, settings, photo } of items )
   {
      const G = glow.G;
      const share = MLRGlowShares( glow, settings.follow );
      // the star's rays have nothing to do with the ghosts: all alike
      const rays = MLRGlowShares( glow, (settings.follow === "auto") ? "all" : settings.follow );
      const [ P0, P1 ] = glow.planes;
      const amount = settings.amount;
      const fade = settings.fade;
      const tint = MLRGlowTint( glow, settings, photo );
      if ( amount === 0 && fade === 0 && settings.green === 0 && tint === null )
         continue;
      const Faded = r => fade*MLRGlowProfileAt( G.s, r )*MLRGlowStep( (r - G.rCore)/G.rCore )*MLRGlowStep( (G.halfCells - r)/(0.25*G.halfCells) );
      const Cell = ( i, from, zero ) => ((from + i)*tile.scale + 0.5*(tile.scale - 1) - zero - 0.5*(G.b - 1))/G.b;
      for ( let j = 0; j < tile.height; ++j )
      {
         const v = Cell( j, tile.y0, G.y0 );
         if ( v < 0 || v > G.h - 1 )
            continue;
         MLRHeartbeat();
         const dy = v - G.sy;
         for ( let i = 0; i < tile.width; ++i )
         {
            const u = Cell( i, tile.x0, G.x0 );
            if ( u < 0 || u > G.w - 1 )
               continue;
            const dx = u - G.sx;
            const r = Math.hypot( dx, dy );
            if ( tint !== null && r > glow.light.from && r < G.reachCells )
            {
               // the glow's light, less what is faded, from its colour to the
               // star's; softly from the star's middle on and towards the reach
               const p = MLRGlowProfileAt( glow.light.s, (r - glow.light.from)/glow.light.step - 0.5 ) - ((fade > 0 && r > G.rCore) ? Faded( r ) : 0);
               const t = p*MLRGlowStep( (r - glow.light.from)/(G.rCore - glow.light.from) )*
                         MLRGlowStep( (G.reachCells - r)/(Math.max( settings.edge, MLR_GLOW_EDGE_LEAST )*G.reachCells) );
               for ( let c = 0; c < 3; ++c )
                  out[c][j*tile.width + i] += tint[c]*t;
            }
            if ( r <= G.rCore )
               continue;
            if ( r >= G.reachCells && fade === 0 )
               continue;
            // everything fades out towards the circle of the reach
            const edge = MLRGlowStep( (G.reachCells - r)/(Math.max( settings.edge, MLR_GLOW_EDGE_LEAST )*G.reachCells) );
            // red less green e0, blue less green e1; what green gives, g, is free
            let e0 = 0;
            let e1 = 0;
            let g = 0;
            if ( amount > 0 && edge > 0 )
            {
               const t = amount*edge;
               const d0 = t*MLRBilinearAt( P0.discs, G.w, G.h, u, v );
               const d1 = t*MLRBilinearAt( P1.discs, G.w, G.h, u, v );
               const r0 = t*MLRGlowRaysAt( G, P0.rays, dx, dy );
               const r1 = t*MLRGlowRaysAt( G, P1.rays, dx, dy );
               e0 = d0 + r0;
               e1 = d1 + r1;
               g = -(share[0]*d0 + share[2]*d1) - (rays[0]*r0 + rays[2]*r1);
               if ( settings.nebula > 0 )
               {
                  // never past the colour of the nebula around
                  const b0 = settings.nebula*(e0 - MLRGlowUpTo( e0, t*MLRBilinearAt( P0.over, G.w, G.h, u, v ) ));
                  const b1 = settings.nebula*(e1 - MLRGlowUpTo( e1, t*MLRBilinearAt( P1.over, G.w, G.h, u, v ) ));
                  e0 -= b0;
                  e1 -= b1;
                  g += share[0]*b0 + share[2]*b1;
               }
               if ( settings.band )
               {
                  // the band is mostly in one colour: at each place the
                  // colour between the other two is kept
                  const b0 = t*MLRBilinearAt( P0.band, G.w, G.h, u, v );
                  const b1 = t*MLRBilinearAt( P1.band, G.w, G.h, u, v );
                  if ( b0 !== 0 || b1 !== 0 )
                  {
                     g += (settings.follow === "auto") ? Math.max( Math.min( 0, -b0 ), Math.min( Math.max( 0, -b0 ), -b1 ) ) : -(share[0]*b0 + share[2]*b1);
                     e0 += b0;
                     e1 += b1;
                  }
               }
            }
            // what is still greener than the star and the nebula around it
            if ( settings.green > 0 && r < G.reachCells )
            {
               const x = MLRBilinearAt( glow.greener, G.w, G.h, u, v ) + 0.5*(e0 + e1) - settings.nebula*MLRBilinearAt( glow.nebula, G.w, G.h, u, v );
               if ( x > 0 )
                  out[1][j*tile.width + i] -= settings.green*x*edge*MLRGlowStep( (r - G.rCore)/(0.25*G.rCore) );
            }
            const f = (fade > 0) ? Faded( r ) : 0;
            const q = j*tile.width + i;
            out[0][q] -= glow.colour[0]*(e0 + g + f);
            out[1][q] -= g + f;
            out[2][q] -= glow.colour[2]*(e1 + g + f);
         }
      }
   }
   return out;
}

// ----------------------------------------------------------------------------
// In words
// ----------------------------------------------------------------------------

function MLRGlowPercent( v )
{
   return ((v < 9.5) ? v.toFixed( 1 ) : String( Math.round( v ) )) + " %";
}

function MLRGlowResultText( id, glow )
{
   return id + ": the glow's colour was off by " + MLRGlowPercent( glow.report.worstBefore ) + " of its light; now " + MLRGlowPercent( glow.report.worstAfter ) + ".";
}

function MLRGlowRelease( photo )
{
   return "Gaia DR" + photo.release;
}

/*
 * Which colour the glow is brought to, as the window says it: by photometry,
 * or from the glow and why.
 */
function MLRGlowColourText( glow, settings, photo )
{
   const Two = c => "red " + c[0].toFixed( 2 ) + ", green 1, blue " + c[2].toFixed( 2 );
   const t = MLRGlowTarget( glow, settings, photo );
   if ( t.photometric )
      return "Photometric star colour, by " + MLRGlowRelease( photo ) + " (G " + photo.G.toFixed( 1 ) +
             ((photo.index !== null) ? ", BP-RP " + photo.index.toFixed( 2 ) : "") + "): " + Two( t.colour ) + ". The glow had " + Two( glow.colour ) + ".";
   return ((t.why.length > 0) ? "Photometric star colour not used: " + t.why + ". " : "") + "Star colour from the glow, close to the star: " + Two( glow.colour ) + ".";
}

/*
 * The same in a few words, for the line of the results.
 */
function MLRGlowColourShort( glow, settings, photo )
{
   const t = MLRGlowTarget( glow, settings, photo );
   return t.photometric ? "Photometric star colour (" + MLRGlowRelease( photo ) + ")." :
          ((t.why.length > 0) ? "Star colour from the glow, not by photometry: " + t.why + "." : "Star colour from the glow.");
}

function MLRGlowDetails( id, glow, settings, photo )
{
   const names = [ "red", "green", "blue" ];
   const t = MLRGlowTarget( glow, settings, photo );
   const lines = [ MLRGlowResultText( id, glow ), MLRGlowColourText( glow, settings, photo ) ];
   if ( t.photometric )
   {
      const Off = c =>
      {
         const v = Math.round( 100*(glow.colour[c]/t.colour[c] - 1) );
         return (v === 0) ? "right in " + names[c] : Math.abs( v ) + " % too " + ((v > 0) ? "strong" : "weak") + " in " + names[c];
      };
      lines.push( "Against the star's colour, the glow was " + Off( 0 ) + " and " + Off( 2 ) + ". The glow is brought to the star's colour" +
                  ((settings.photometry < 1) ? " by " + Math.round( 100*settings.photometry ) + " %." : ".") );
      lines.push( "Photometry: Gaia's " + ((photo.by === "index") ? "colour index" : "spectrum") + " of the star, and " + photo.stars +
                  " other stars of this image for the colours of its filters. Uncertainty about " + Math.max( 1, Math.round( 100*photo.error ) ) + " %." );
   }
   lines.push( "The correction reaches " + Math.round( glow.reach ) + " px from the star; within " +
               Math.round( t.photometric ? glow.light.from*glow.G.b : glow.core ) + " px of its middle nothing is changed." );
   if ( !glow.known )
      lines.push( "The size of its ghosts is not known, so the correction looks for a round glow about the star." );
   if ( glow.sigma !== null )
   {
      const worst = glow.sigma.indexOf( Math.max( ...glow.sigma ) );
      lines.push( "The ghost was measured least surely in " + names[worst] + ", so with Go by on Automatic that colour is changed most." );
   }
   if ( glow.spikes.length > 0 )
      lines.push( "The star's " + glow.spikes.length + " diffraction spikes are left as they are." );
   return lines;
}

#endif   // __MLRGlow_js

// ----------------------------------------------------------------------------
// EOF MLRGlow.js - Released 2026-12-30
// ----------------------------------------------------------------------------
