// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRStarColour.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.44
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The colour a star has in an image, by photometry (design section 14.9,
 * D440, D441; R85): a saturated star shows none, so it is worked out from
 * the stars of the image that are not saturated, and from what Gaia measured
 * of all of them.
 *
 *   MLRStarBands()           passbands like those of common red, green and blue
 *                            filters, and of colour sensors
 *   MLRStarSpectrumColours() what they make of a star's spectrum,
 *   MLRStarIndexColours()    or of its colour index BP - RP alone
 *   MLRStarPhotometry()      the colours of the field's stars in the image
 *   MLRStarFit()             a straight line from the one to the other
 *   MLRStarColour()          the line at the bright star
 *
 * All colours are natural logarithms of red over green and of blue over
 * green. The real filters need not be known: what theirs differ from the
 * ones here is in the line's slope and level, and so is any balance the
 * image was given. Of the two sets of passbands, the one more like the
 * image's own is used: the one whose lines are nearer to the slope 1.
 */

#ifndef __MLRStarColour_js
#define __MLRStarColour_js

#include "MLRNumerics.js"

#define MLR_STAR_BAND_SOFT       6       // nm, half width of a filter's edges
#define MLR_STAR_SPECTRUM_FROM   4       // G: Gaia's spectra of brighter stars are wrong (R85),
#define MLR_STAR_ALIKE           0.05    //    and one that differs so much from the colour index is not taken
#define MLR_STAR_RED             2       // BP - RP: a redder star is often a variable one
#define MLR_STAR_SN              40      // least signal to noise of a field star, in each colour
#define MLR_STAR_PEAK            0.7     // its brightest pixel, of the level of saturation
#define MLR_STAR_NEAR            2.6     // no neighbour within so many apertures
#define MLR_STAR_NEAR_MAG        3.5     //    that is less than so many magnitudes fainter
#define MLR_STAR_APERTURE        3.5     // the aperture, in half-light radii,
#define MLR_STAR_APERTURE_MIN    5       //    within these px
#define MLR_STAR_APERTURE_MAX    16
#define MLR_STAR_LEAST           20      // field stars a line needs
#define MLR_STAR_SCATTER_MOST    0.12    // their largest scatter about it,
#define MLR_STAR_SLOPE_MIN       0.3     //    and its slopes: others are not of red, green and blue
#define MLR_STAR_SLOPE_MAX       2.2
#define MLR_STAR_BEYOND          0.1     // the line's error per unit past the last of its stars
#define MLR_STAR_ERROR_INDEX     0.03    // the error of a star's own colour from its index,
#define MLR_STAR_ERROR_SPECTRUM  0.015   //    and from its spectrum
#define MLR_STAR_ERROR_MOST      0.15    // a star's colour less sure than this is only taken when asked for
#define MLR_STAR_PARTNER         3       // magnitudes: a partner in the same patch of light counts up to this
#define MLR_STAR_FAINTER         0.7     // magnitudes that a star may be fainter than its light in the image says

// the sensitivity of a present-day sensor: nm, share
var MLR_STAR_SENSOR = [ [ 336, 0.5 ], [ 400, 0.78 ], [ 450, 0.88 ], [ 500, 0.92 ], [ 550, 0.9 ], [ 600, 0.83 ], [ 650, 0.73 ], [ 700, 0.6 ],
                        [ 750, 0.48 ], [ 800, 0.36 ], [ 900, 0.18 ], [ 1000, 0.06 ] ];

/*
 * The two sets of passbands, and the colours they give to stars of the
 * colour index BP - RP (medians of Gaia DR4 stars with good spectra): red
 * over green, blue over green.
 */
var MLR_STAR_INDEX = [ -0.45, -0.3, -0.2, -0.1, 0, 0.15, 0.3, 0.5, 0.7, 0.9, 1.1, 1.3, 1.6, 2, 2.5, 3, 3.6 ];
var MLR_STAR_SETS = [
   { key: "filters", edges: [ [ 588, 695 ], [ 492, 578 ], [ 395, 505 ] ],
     table: [ [ -0.457, -0.411, -0.384, -0.351, -0.321, -0.271, -0.213, -0.12, -0.018, 0.079, 0.18, 0.275, 0.424, 0.633, 0.811, 0.86, 0.922 ],
              [ 0.686, 0.616, 0.57, 0.518, 0.469, 0.396, 0.322, 0.225, 0.122, 0.007, -0.117, -0.244, -0.429, -0.671, -0.882, -0.931, -0.849 ] ] },
   { key: "sensor", bells: [ [ 610, 38 ], [ 533, 42 ], [ 462, 34 ] ], foot: 0.05,
     table: [ [ -0.405, -0.373, -0.352, -0.334, -0.314, -0.28, -0.24, -0.18, -0.115, -0.05, 0.018, 0.083, 0.182, 0.315, 0.42, 0.435, 0.447 ],
              [ 0.106, 0.063, 0.037, 0.006, -0.023, -0.068, -0.115, -0.181, -0.251, -0.328, -0.409, -0.491, -0.608, -0.753, -0.862, -0.871, -0.822 ] ] }
];

function MLRStarInterpolate( x, X, Y )
{
   if ( x <= X[0] )
      return Y[0];
   for ( let i = 1; i < X.length; ++i )
      if ( x <= X[i] )
         return Y[i - 1] + (x - X[i - 1])/(X[i] - X[i - 1])*(Y[i] - Y[i - 1]);
   return Y[Y.length - 1];
}

/*
 * What each passband lets through at the wavelengths start, start + step, ...
 * (nm, count of them): for each set three arrays (red, green, blue).
 */
function MLRStarBands( start, step, count )
{
   const Edge = v => Math.min( 1, Math.max( 0, 0.5 + v/(2*MLR_STAR_BAND_SOFT) ) );
   const Soft = v => Math.min( 1, Math.max( 0, 0.5 + v/20 ) );
   const X = MLR_STAR_SENSOR.map( p => p[0] );
   const Y = MLR_STAR_SENSOR.map( p => p[1] );
   return MLR_STAR_SETS.map( set => [ 0, 1, 2 ].map( c =>
   {
      const w = new Float64Array( count );
      for ( let i = 0; i < count; ++i )
      {
         const l = start + i*step;
         if ( set.edges !== undefined )
            w[i] = Edge( l - set.edges[c][0] )*Edge( set.edges[c][1] - l )*MLRStarInterpolate( l, X, Y );
         else
         {
            const u = (l - set.bells[c][0])/set.bells[c][1];
            w[i] = (Math.exp( -0.5*u*u ) + set.foot)*Soft( l - 400 )*Soft( 690 - l );
         }
      }
      return w;
   } ) );
}

/*
 * The colours of a spectrum (photons per wavelength) through the passbands of
 * MLRStarBands(): one pair for each set, or null where the spectrum is not
 * usable.
 */
function MLRStarSpectrumColours( flux, bands )
{
   const out = [];
   for ( const set of bands )
   {
      const s = set.map( w =>
      {
         let v = 0;
         for ( let i = 0; i < w.length; ++i )
            v += w[i]*flux[i];
         return v;
      } );
      if ( !(s[0] > 0 && s[1] > 0 && s[2] > 0) )
         return null;
      out.push( [ Math.log( s[0]/s[1] ), Math.log( s[2]/s[1] ) ] );
   }
   return out;
}

/*
 * The same from the colour index BP - RP alone.
 */
function MLRStarIndexColours( index )
{
   return MLR_STAR_SETS.map( set => set.table.map( t => MLRStarInterpolate( index, MLR_STAR_INDEX, t ) ) );
}

// ----------------------------------------------------------------------------
// The stars of the field
// ----------------------------------------------------------------------------

/*
 * The middle of a star near ( x, y ) in a channel: { x, y }, or null.
 */
function MLRStarMiddle( a, W, H, x, y )
{
   const h = 6;
   const v = new Float64Array( (2*h + 1)*(2*h + 1) );
   const m = new Float64Array( v.length );
   for ( let pass = 0; pass < 6; ++pass )
   {
      const i = Math.round( x );
      const j = Math.round( y );
      if ( !(i >= h && j >= h && i + h < W && j + h < H) )
         return null;
      let n = 0;
      for ( let dy = -h; dy <= h; ++dy )
         for ( let dx = -h; dx <= h; ++dx )
            v[n++] = a[(j + dy)*W + i + dx];
      m.set( v );
      const sky = MLRMedianInPlace( m );
      let s = 0, sx = 0, sy = 0;
      n = 0;
      for ( let dy = -h; dy <= h; ++dy )
         for ( let dx = -h; dx <= h; ++dx )
         {
            const ux = i + dx - x;
            const uy = j + dy - y;
            const g = Math.max( 0, v[n++] - sky )*Math.exp( -(ux*ux + uy*uy)/(0.5*h*h) );
            s += g;
            sx += g*dx;
            sy += g*dy;
         }
      if ( !(s > 0) )
         return null;
      const nx = i + sx/s;
      const ny = j + sy/s;
      const moved = Math.hypot( nx - x, ny - y );
      x = nx;
      y = ny;
      if ( moved < 0.02 )
         break;
   }
   return { x, y };
}

/*
 * A star's light in a round aperture of the radius r over the sky about it:
 * { flux, error, peak, half (the radius that holds half of it) }, or null at
 * the border.
 */
function MLRStarAperture( a, W, H, x, y, r )
{
   const r1 = 1.6*r;
   const r2 = 2.8*r;
   const n = Math.ceil( r2 ) + 1;
   const i = Math.round( x );
   const j = Math.round( y );
   if ( i < n || j < n || i + n >= W || j + n >= H )
      return null;
   const ring = [];
   const inside = [];
   for ( let dy = -n; dy <= n; ++dy )
      for ( let dx = -n; dx <= n; ++dx )
      {
         const d = Math.hypot( i + dx - x, j + dy - y );
         if ( d > r1 && d < r2 )
            ring.push( a[(j + dy)*W + i + dx] );
         else if ( d < r + 0.5 )
            inside.push( { v: a[(j + dy)*W + i + dx], w: Math.min( 1, r + 0.5 - d ), d } );
      }
   let sky = MLRMedian( ring );
   const limit = 3*1.4826*MLRMAD( ring, sky ) + 1e-12;
   const good = ring.filter( v => Math.abs( v - sky ) < limit );
   if ( good.length < 10 )
      return null;
   sky = MLRMedian( good );
   let q = 0;
   for ( const v of good )
      q += (v - sky)*(v - sky);
   let flux = 0, area = 0, peak = -Infinity;
   for ( const p of inside )
   {
      flux += p.w*(p.v - sky);
      area += p.w;
      if ( p.d < r && p.v > peak )
         peak = p.v;
   }
   inside.sort( ( p, q ) => p.d - q.d );
   let sum = 0;
   let half = r;
   for ( const p of inside )
      if ( (sum += p.w*(p.v - sky)) >= 0.5*flux )
      {
         half = p.d;
         break;
      }
   return { flux, error: Math.sqrt( q/good.length*area*(1 + area/good.length) ), peak, half };
}

/*
 * Whether each star has no neighbour (of all in the list) that would add to
 * its light: stars [ { x, y, G } ], within d px.
 */
function MLRStarAlone( stars, d )
{
   const cells = new Map;
   const Key = ( i, j ) => i + 65536*j;
   stars.forEach( ( s, k ) =>
   {
      const key = Key( Math.floor( s.x/d ), Math.floor( s.y/d ) );
      if ( !cells.has( key ) )
         cells.set( key, [] );
      cells.get( key ).push( k );
   } );
   return stars.map( ( s, k ) =>
   {
      const i = Math.floor( s.x/d );
      const j = Math.floor( s.y/d );
      for ( let v = j - 1; v <= j + 1; ++v )
         for ( let u = i - 1; u <= i + 1; ++u )
            for ( const q of (cells.get( Key( u, v ) ) || []) )
               if ( q !== k && stars[q].G < s.G + MLR_STAR_NEAR_MAG && Math.hypot( stars[q].x - s.x, stars[q].y - s.y ) < d )
                  return false;
      return true;
   } );
}

/*
 * A star in the three colours: its apertures (MLRStarAperture()), or null
 * where it cannot be measured (faint, near saturation, at the border, not at
 * the place it should be).
 */
function MLRStarMeasure( channels, W, H, star, levels, r )
{
   const out = [];
   for ( let c = 0; c < 3; ++c )
   {
      const m = MLRStarMiddle( channels[c], W, H, star.x, star.y );
      if ( m === null || Math.hypot( m.x - star.x, m.y - star.y ) > 4 )
         return null;
      const q = MLRStarAperture( channels[c], W, H, m.x, m.y, r );
      if ( q === null || !(q.flux > MLR_STAR_SN*q.error) || q.peak > MLR_STAR_PEAK*levels[c] )
         return null;
      out.push( q );
   }
   return out;
}

/*
 * The aperture that suits the image's stars (px): from the half-light radii
 * of its brightest ones that can be measured, the largest of the three
 * colours; null when there are fewer than least of them.
 */
function MLRStarApertureRadius( channels, W, H, stars, levels, least )
{
   const half = [ [], [], [] ];
   const alone = MLRStarAlone( stars, MLR_STAR_NEAR*MLR_STAR_APERTURE_MAX );
   for ( const s of stars.filter( ( s, k ) => alone[k] ).sort( ( p, q ) => p.G - q.G ) )
   {
      MLRHeartbeat( "field" );
      const q = MLRStarMeasure( channels, W, H, s, levels, MLR_STAR_APERTURE_MAX );
      if ( q !== null )
         q.forEach( ( v, c ) => half[c].push( v.half ) );
      if ( half[0].length >= 60 )
         break;
   }
   if ( half[0].length < least )
      return null;
   return Math.min( MLR_STAR_APERTURE_MAX, Math.max( MLR_STAR_APERTURE_MIN, MLR_STAR_APERTURE*Math.max( ...half.map( l => MLRMedian( l ) ) ) ) );
}

/*
 * The measured stars of a list [ { x, y, G, ... } ], each with
 * measured (the two colours), sigma (their errors) and green (its light in
 * green) added.
 */
function MLRStarPhotometry( channels, W, H, stars, levels, r )
{
   const out = [];
   for ( const s of stars )
   {
      MLRHeartbeat( "field" );
      const q = MLRStarMeasure( channels, W, H, s, levels, r );
      if ( q !== null )
      {
         const e = q.map( v => v.error/v.flux );
         out.push( Object.assign( {}, s, { measured: [ Math.log( q[0].flux/q[1].flux ), Math.log( q[2].flux/q[1].flux ) ],
                                           sigma: [ Math.hypot( e[0], e[1] ), Math.hypot( e[2], e[1] ) ], green: q[1].flux } ) );
      }
   }
   return out;
}

// ----------------------------------------------------------------------------
// From Gaia's colours to the image's
// ----------------------------------------------------------------------------

/*
 * The straight line y = level + slope*(x - centre) through points of the
 * errors sigma, those far off left out (Tukey's weights): { centre, level,
 * slope, scatter, first, last (between which most of the x lie), n, sxx }.
 */
function MLRStarLine( x, y, sigma )
{
   const n = x.length;
   const centre = MLRMedian( x );
   const base = sigma.map( s => 1/(s*s + 1e-4) );
   const w = Float64Array.from( base );
   let level = MLRMedian( y );
   let slope = 0;
   let scatter = 0;
   let sw = 1, sxx = 1;
   for ( let pass = 0; pass < 40; ++pass )
   {
      let sx = 0, sy = 0;
      sw = 0;
      for ( let i = 0; i < n; ++i )
      {
         sw += w[i];
         sx += w[i]*(x[i] - centre);
         sy += w[i]*y[i];
      }
      const mx = sx/sw;
      const my = sy/sw;
      let xy = 0;
      sxx = 0;
      for ( let i = 0; i < n; ++i )
      {
         sxx += w[i]*(x[i] - centre - mx)*(x[i] - centre - mx);
         xy += w[i]*(x[i] - centre - mx)*(y[i] - my);
      }
      const last = [ level, slope ];
      slope = (sxx > 0) ? xy/sxx : 0;
      level = my - slope*mx;
      const e = Float64Array.from( x, ( v, i ) => y[i] - level - slope*(v - centre) );
      scatter = 1.4826*MLRMAD( e ) + 1e-6;
      // the first passes only hold the far ones back, so that none decides
      // where the line begins
      for ( let i = 0; i < n; ++i )
      {
         const u = Math.abs( e[i] )/scatter;
         const t = (pass < 8) ? Math.min( 1, 1.345/Math.max( u, 1e-9 ) ) : ((u < 4.685) ? Math.pow( 1 - u*u/21.95, 2 ) : 0);
         w[i] = base[i]*t;
      }
      if ( pass > 10 && Math.abs( level - last[0] ) + Math.abs( slope - last[1] ) < 1e-7 )
         break;
   }
   const sorted = Float64Array.from( x ).sort();
   return { centre, level, slope, scatter, first: sorted[Math.floor( 0.05*(n - 1) )], last: sorted[Math.ceil( 0.95*(n - 1) )], n, spread: Math.sqrt( sxx/sw ) };
}

/*
 * The field: how the image's colours follow Gaia's, from its stars
 * (MLRStarPhotometry()'s, with colours: MLRStarSpectrumColours()). Returns
 * { ok, reason, set, lines (of the two colours), n, zero (the magnitude whose
 * light in green is 1) }.
 */
function MLRStarFit( stars )
{
   const No = reason => ( { ok: false, reason } );
   const list = stars.filter( s => s.colours !== null );
   if ( list.length < MLR_STAR_LEAST )
      return No( "too few stars of this image could be measured (" + list.length + ", " + MLR_STAR_LEAST + " are needed)" );
   const fits = MLR_STAR_SETS.map( ( set, k ) => [ 0, 1 ].map( c =>
      MLRStarLine( list.map( s => s.colours[k][c] ), list.map( s => s.measured[c] ), list.map( s => s.sigma[c] ) ) ) );
   // how far a set's slopes are from 1 (the wrong set predicts hot stars worse,
   // though its line may fit the stars of the field as well)
   const Off = lines => lines.every( l => l.slope >= MLR_STAR_SLOPE_MIN && l.slope <= MLR_STAR_SLOPE_MAX ) ?
                        Math.hypot( Math.log( lines[0].slope ), Math.log( lines[1].slope ) ) : Infinity;
   const set = (Off( fits[1] ) < Off( fits[0] )) ? 1 : 0;
   if ( Off( fits[set] ) === Infinity || Math.max( ...fits[set].map( l => l.scatter ) ) > MLR_STAR_SCATTER_MOST )
      return No( "its stars do not have the colours of red, green and blue filters" );
   return { ok: true, reason: "", set, lines: fits[set], n: list.length, zero: MLRMedian( list.map( s => s.G + 2.5*Math.log10( s.green ) ) ) };
}

/*
 * The colours in the image of a star with these colours (one pair for each
 * set): { ln, error }, the error that of the line alone.
 */
function MLRStarPredict( field, colours )
{
   const x = colours[field.set];
   return { ln: field.lines.map( ( l, c ) => l.level + l.slope*(x[c] - l.centre) ),
            error: field.lines.map( ( l, c ) => Math.hypot( l.scatter/Math.sqrt( l.n )*Math.hypot( 1, (x[c] - l.centre)/Math.max( l.spread, 1e-6 ) ),
                                                            MLR_STAR_BEYOND*Math.max( 0, l.first - x[c], x[c] - l.last ) ) ) };
}

/*
 * Which of Gaia's colours of a source { G, index (BP - RP, or null), sure
 * (whether its index holds for the brightest stars), spectrum
 * (MLRStarSpectrumColours(), or null) } is taken: { by: "index" or
 * "spectrum", colours }, or null. The spectra of stars brighter than G 4 are
 * wrong; where spectrum and index disagree, the index is right (R85).
 */
function MLRStarChoose( source )
{
   const bright = source.G < MLR_STAR_SPECTRUM_FROM;
   const index = (source.index !== null && (!bright || source.sure)) ? MLRStarIndexColours( source.index ) : null;
   const spectrum = bright ? null : source.spectrum;
   if ( spectrum === null )
      return (index !== null) ? { by: "index", colours: index } : null;
   if ( index !== null && [ 0, 1 ].some( c => Math.abs( index[0][c] - spectrum[0][c] ) > MLR_STAR_ALIKE ) )
      return { by: "index", colours: index };
   return { by: "spectrum", colours: spectrum };
}

/*
 * Why a star's colour (MLRStarColour()'s) is only taken when it is asked for,
 * or "".
 */
function MLRStarDoubt( star )
{
   if ( star.index !== null && star.index > MLR_STAR_RED )
      return "it is a very red star, and such stars often change their colour";
   return (star.error > MLR_STAR_ERROR_MOST) ? "it could only be worked out to " + Math.round( 100*star.error ) + " %" : "";
}

/*
 * The colour of the bright star from the sources in its patch of light (any
 * order; see MLRStarChoose()): { ok, reason, colour: [ red, 1, blue ], error
 * (the larger of the two, a share), by, G, index }. most: the largest
 * magnitude it can have, by its light in the image. Partners up to
 * MLR_STAR_PARTNER magnitudes fainter count with their light.
 */
function MLRStarColour( field, sources, most )
{
   const No = reason => ( { ok: false, reason } );
   const list = sources.filter( s => s.G <= most + MLR_STAR_FAINTER ).sort( ( p, q ) => p.G - q.G );
   if ( list.length === 0 )
      return No( "Gaia has no entry for this star" );
   const first = list[0];
   const chosen = MLRStarChoose( first );
   if ( chosen === null )
      return No( "Gaia has no usable colour for this star" );
   const p = MLRStarPredict( field, chosen.colours );
   let sum = 1;
   const mix = p.ln.map( v => Math.exp( v ) );
   for ( const s of list.slice( 1 ) )
   {
      const c = (s.G < first.G + MLR_STAR_PARTNER) ? MLRStarChoose( s ) : null;
      if ( c === null )
         continue;
      const w = Math.pow( 10, 0.4*(first.G - s.G) );
      MLRStarPredict( field, c.colours ).ln.forEach( ( v, k ) => mix[k] += w*Math.exp( v ) );
      sum += w;
   }
   const own = (chosen.by === "index") ? MLR_STAR_ERROR_INDEX : MLR_STAR_ERROR_SPECTRUM;
   const error = Math.max( ...p.error.map( e => Math.hypot( e, own ) ) );
   return { ok: true, reason: "", colour: [ mix[0]/sum, 1, mix[1]/sum ], error, by: chosen.by, G: first.G, index: first.index };
}

#endif   // __MLRStarColour_js

// ----------------------------------------------------------------------------
// EOF MLRStarColour.js - Released 2027-01-01
// ----------------------------------------------------------------------------
