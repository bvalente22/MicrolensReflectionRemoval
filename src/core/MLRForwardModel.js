// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRForwardModel.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.45
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The forward model of design section 4: the geometry of the diffraction
 * orders that a reflector above the sensor returns to the sensor, the
 * reflector list and its classes, the lattice order classes, and the
 * conversions between physical quantities (h, lambda, pitch, N, binning) and
 * the pixel-space ones (R0, S) that the fit works in.
 *
 * Geometry (design section 4.1). In direction-cosine space an order (m,n) of
 * the pixel grating sits at
 *
 *    a_mn = a0 + s*(m cos phi - n sin phi)
 *    b_mn = b0 + s*(m sin phi + n cos phi)          s = lambda/p
 *
 * where (a0,b0) is the chief-ray tilt of the star and phi the lattice
 * rotation. A direction (a,b) lands on the sensor, relative to the star, at
 *
 *    X(a,b) = K (a,b)/sqrt( 1 - a^2 - b^2 ),        K = 2h/sImg   (pixels)
 *
 * and the inverse map is (a,b) = X/sqrt( |X|^2 + K^2 ). The converging beam
 * fills a circle of radius NA = 1/sqrt( 1 + 4N^2 ) about each order, so the
 * on-axis zero-order ghost disc has radius exactly R0 = K/(2N), and the
 * on-axis first-order spacing is S = K s/sqrt( 1 - s^2 ).
 *
 * Choices made where the design leaves room (reported with M2):
 *
 * - phi rotates the grating directions (the m s, n s terms), not the tilt:
 *   the plate map is isotropic, and the tilt is measured in image
 *   coordinates already. That is the design's "rotate by phi".
 * - The chief-ray offset uses the exact plate map, K (a0,b0)/sqrt(1-a0^2-b0^2),
 *   not the paraxial K (a0,b0). The two differ by 0.004 % for Sirius.
 * - The passband is a top-hat sampled at the centres of passbandSamples
 *   equal sub-bands of lambdaEff*(1 +/- w/2), with equal weights summing to 1.
 * - A lattice tiedTo another reflector takes its K from that reflector's R0;
 *   tiedTo null means the reflector's own R0. Retired in M6 (design
 *   revision 5, section 4.3): a lattice has its own K, s, disc radius and
 *   pattern centre, fitted from the lattice; tiedTo is kept only so that
 *   reflector lists saved by M2 to M5 still validate and render.
 *
 * Added in M6 (design sections 4.2 and 4.4):
 *
 * - the order ladder: X_m = K m s/sqrt( 1 - m^2 s^2 ) along a sensor axis,
 *   and K, s back from two ladder radii in closed form;
 * - MLRLatticeGeometry(), the rendering geometry of a fitted lattice (K, s,
 *   discRadius, epsilon, vanes, gradient, band, bandShape, phi);
 * - MLRAutoMaxOrder(): every order whose disc reaches the frame, cap 6;
 * - Gaussian passband weights (bandShape "gaussian"). The default stays the
 *   top-hat of M2 for geometries built by MLRGeometryFromPixel(), so the M2
 *   to M5 scenes and tests are unchanged; fitted lattices default to
 *   "gaussian" (design section 7.12);
 * - reflector lattices may carry their own epsilon, vanes, gradient,
 *   bandShape and phi (the synthetic scenes of M6 use them);
 * - height limits raised to 45 mm (design revision 5 asked for 32 mm; the
 *   contributed RCOS pair of R7 has its filter reflector at 35.4 to 35.8 mm);
 * - the brightness gradient is per order class (R7: g +1 on the H-alpha
 *   (1,0) class and -1 on the OIII (1,1) class of one lattice): a lattice or
 *   geometry may carry gradients[], one g per class in MLROrderClasses()
 *   order (MLRClassIndex()); a single gradient applies to every class.
 *
 * Units: heights in mm, wavelengths and pitches in micrometres, image
 * positions in full-resolution pixels with pixel centres at integers.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRForwardModel_js
#define __MLRForwardModel_js

#include "MLRNumerics.js"

/*
 * Lattice orders up to this Chebyshev order are modelled by default
 * (design section 7.10): 2 for window and filter reflectors, 3 for the cover
 * glass.
 */
#define MLR_MAX_ORDER_DEFAULT       2
#define MLR_MAX_ORDER_COVER_GLASS   3

/*
 * Passband: one wavelength when the relative band is at most 2 %, else five
 * (design section 7.10).
 */
#define MLR_NARROW_BAND_LIMIT       0.02
#define MLR_PASSBAND_SAMPLES_WIDE   5

// M11j (design 7.30, D161): a reflection's vane value holds the flank to 0.6
#define MLR_VANES_SCALED_FLANK_MAX  0.6

/*
 * Supported air-equivalent reflector heights, mm (design section 3.1).
 */
#define MLR_H_MIN_MM                0.3
#define MLR_H_MAX_MM                45

/*
 * Automatic lattice order limit: every order whose disc reaches the frame,
 * up to this Chebyshev order (design section 4.2).
 */
#define MLR_MAX_ORDER_CAP           6

/*
 * Gaussian passband: sigma = band/4, so the band ends (+/- w/2) sit at two
 * sigma (design section 4.2; choice made in M6).
 */
#define MLR_GAUSSIAN_BAND_SIGMAS    4

/*
 * Edge points used by MLRAutoMaxOrder() to bound a disc.
 */
#define MLR_AUTO_ORDER_EDGE_SAMPLES 24

// ----------------------------------------------------------------------------
// Optics and plate map
// ----------------------------------------------------------------------------

/*
 * Numerical aperture of a beam of focal ratio N: 1/sqrt( 1 + 4N^2 ).
 */
function MLRNumericalAperture( N )
{
   if ( !(N > 0) )
      throw new Error( "MLRNumericalAperture(): the focal ratio must be positive, got " + N );
   return 1/Math.sqrt( 1 + 4*N*N );
}

/*
 * Focal ratio of a beam of numerical aperture NA: sqrt( 1/NA^2 - 1 )/2.
 */
function MLRFocalRatioFromNA( NA )
{
   if ( !(NA > 0 && NA < 1) )
      throw new Error( "MLRFocalRatioFromNA(): NA must be in (0,1), got " + NA );
   return Math.sqrt( 1/(NA*NA) - 1 )/2;
}

/*
 * Plate constant K = 2h/sImg in image pixels, for a reflector at hMm (mm)
 * and an image sampling of sImgUm (micrometres per image pixel).
 */
function MLRPlateConstant( hMm, sImgUm )
{
   if ( !(hMm > 0) || !(sImgUm > 0) )
      throw new Error( "MLRPlateConstant(): h and sImg must be positive" );
   return 2*hMm*1000/sImgUm;
}

/*
 * Reflector height in mm from the plate constant K (pixels): K sImg/2.
 */
function MLRHeightFromPlateConstant( K, sImgUm )
{
   return K*sImgUm/2000;
}

/*
 * Grating sine s = lambda/p, the direction-cosine step between orders.
 */
function MLRGratingSine( lambdaUm, pitchUm )
{
   if ( !(lambdaUm > 0) || !(pitchUm > 0) )
      throw new Error( "MLRGratingSine(): lambda and pitch must be positive" );
   return lambdaUm/pitchUm;
}

/*
 * Plate map: where direction (a,b) lands on the sensor, relative to the
 * star, in pixels: K (a,b)/sqrt( 1 - a^2 - b^2 ). Returns null when the
 * direction does not propagate (a^2 + b^2 >= 1).
 */
function MLRPlateMap( a, b, K )
{
   const g2 = 1 - a*a - b*b;
   if ( !(g2 > 0) )
      return null;
   const f = K/Math.sqrt( g2 );
   return { x: f*a, y: f*b };
}

/*
 * Inverse plate map: the direction cosines of the light that lands at the
 * pixel offset (x,y) from the star: (x,y)/sqrt( x^2 + y^2 + K^2 ).
 */
function MLRInversePlateMap( x, y, K )
{
   const r = Math.sqrt( x*x + y*y + K*K );
   return { a: x/r, b: y/r };
}

/*
 * On-axis zero-order ghost-disc radius R0 = K/(2N), pixels.
 */
function MLRZeroOrderRadius( K, N )
{
   return K/(2*N);
}

/*
 * On-axis first-order spacing S = K s/sqrt( 1 - s^2 ), pixels. NaN when the
 * first order does not propagate (s >= 1).
 */
function MLRFirstOrderSpacing( K, s )
{
   return (s < 1) ? K*s/Math.sqrt( 1 - s*s ) : NaN;
}

/*
 * Inverse of MLRFirstOrderSpacing() for s: t/sqrt( 1 + t^2 ), t = S/K.
 */
function MLRGratingSineFromSpacing( S, K )
{
   const t = S/K;
   return t/Math.sqrt( 1 + t*t );
}

/*
 * Inverse of MLRFirstOrderSpacing() for K: S sqrt( 1 - s^2 )/s.
 */
function MLRPlateConstantFromSpacing( S, s )
{
   return S*Math.sqrt( 1 - s*s )/s;
}

/*
 * Radius in pixels of the circle of pupil radius rho (in units of NA) about
 * an on-axis order: K rho NA/sqrt( 1 - rho^2 NA^2 ). rho = 1 gives R0;
 * rho = epsilon gives the hole radius of an obstructed pupil, which is close
 * to (but not exactly) epsilon R0.
 */
function MLRPupilRadiusOnAxis( K, NA, rho )
{
   const t = rho*NA;
   return K*t/Math.sqrt( 1 - t*t );
}

// ----------------------------------------------------------------------------
// Sampling: pitch, binning, resampling
// ----------------------------------------------------------------------------

/*
 * Native grating pitch in micrometres from the header pixel size and the
 * binning. WBPP, MaxIm and SBIG write the pixel size after binning (design
 * section 3.2; confirmed on the IC2220 master: 7.52 at XBINNING 2), so the
 * pitch is pixelSize/binning. Pass includesBinning = false for a writer that
 * stores the unbinned size.
 */
function MLRNativePitch( headerPixelSizeUm, binning, includesBinning )
{
   const bin = (binning > 0) ? binning : 1;
   return (includesBinning === false) ? headerPixelSizeUm : headerPixelSizeUm/bin;
}

/*
 * Image sampling sImg in micrometres per image pixel: p x binning /
 * resampleScale. A resample scale of 2 means the image was up-sampled 2x.
 */
function MLRImageSampling( pitchUm, binning, resampleScale )
{
   const bin = (binning > 0) ? binning : 1;
   const scale = (resampleScale > 0) ? resampleScale : 1;
   return pitchUm*bin/scale;
}

// ----------------------------------------------------------------------------
// Conversions between physical and pixel-space parameters
// ----------------------------------------------------------------------------

/*
 * Pixel-space parameters of one reflector from physical ones.
 *
 * params: hMm, N, pitchUm, and either sImgUm or (binning, resampleScale);
 *         lambdaUm (optional; without it S and s are NaN).
 * Returns { K, NA, R0, s, S, sImgUm }.
 */
function MLRPixelFromPhysical( params )
{
   const sImgUm = (params.sImgUm > 0) ? params.sImgUm :
                  MLRImageSampling( params.pitchUm, params.binning, params.resampleScale );
   const K = MLRPlateConstant( params.hMm, sImgUm );
   const NA = MLRNumericalAperture( params.N );
   const R0 = MLRZeroOrderRadius( K, params.N );
   let s = NaN;
   let S = NaN;
   if ( params.lambdaUm > 0 )
   {
      s = MLRGratingSine( params.lambdaUm, params.pitchUm );
      S = MLRFirstOrderSpacing( K, s );
   }
   return { K, NA, R0, s, S, sImgUm };
}

/*
 * Physical parameters from the fitted pixel-space ones (design section 4.2):
 *
 *    K = 2 N R0     s = (S/K)/sqrt( 1 + (S/K)^2 )     h = K sImg/2    lambda = s p
 *
 * params: R0 (px), S (px, optional), N, pitchUm, and either sImgUm or
 *         (binning, resampleScale). When N is unknown, pass s (fitted as a
 *         third parameter) instead: K then comes from S and s, and N from K
 *         and R0.
 * Returns { K, NA, N, s, hMm, lambdaUm, sImgUm }.
 */
function MLRPhysicalFromPixel( params )
{
   const sImgUm = (params.sImgUm > 0) ? params.sImgUm :
                  MLRImageSampling( params.pitchUm, params.binning, params.resampleScale );
   let K;
   let N;
   let s = NaN;
   if ( params.N > 0 )
   {
      N = params.N;
      K = 2*N*params.R0;
      if ( params.S > 0 )
         s = MLRGratingSineFromSpacing( params.S, K );
   }
   else if ( params.s > 0 && params.S > 0 )
   {
      s = params.s;
      K = MLRPlateConstantFromSpacing( params.S, s );
      N = (params.R0 > 0) ? K/(2*params.R0) : NaN;
   }
   else
      throw new Error( "MLRPhysicalFromPixel(): needs N, or S together with s" );
   return {
      K,
      NA: (N > 0) ? MLRNumericalAperture( N ) : NaN,
      N,
      s,
      hMm: MLRHeightFromPlateConstant( K, sImgUm ),
      lambdaUm: (s > 0 && params.pitchUm > 0) ? s*params.pitchUm : NaN,
      sImgUm
   };
}

/*
 * Pixel offset of the point where a chief ray of tilt (a0,b0) returns after
 * the reflection: the exact plate map of the tilt. This is the centre of the
 * zero-order ghost disc relative to the star, to second order in the tilt.
 */
function MLROffsetFromTilt( a0, b0, K )
{
   return MLRPlateMap( a0, b0, K );
}

/*
 * Chief-ray tilt (a0,b0) from a measured ghost-disc offset (dx,dy), px.
 * Exact inverse of MLROffsetFromTilt(); design section 7.5 uses the paraxial
 * (dx,dy)/K, which differs by under 0.01 % for window-class offsets.
 */
function MLRTiltFromOffset( dx, dy, K )
{
   return MLRInversePlateMap( dx, dy, K );
}

// ----------------------------------------------------------------------------
// Order classes
// ----------------------------------------------------------------------------

/*
 * Lattice order classes for orders up to maxOrder (Chebyshev: |m|, |n| <=
 * maxOrder; design section 4.1). A class ties the orders with the same
 * unordered (|m|,|n|) and shares one amplitude. Order (0,0), the zero-order
 * ghost disc, is not a lattice class.
 *
 * Returns [ { id: "i,j", i, j, orders: [ [m,n], ... ] } ] with i >= j, in the
 * order (1,0), (1,1), (2,0), (2,1), (2,2), (3,0), ... Five classes for
 * maxOrder 2, nine for 3.
 */
function MLROrderClasses( maxOrder )
{
   if ( maxOrder === undefined || maxOrder === null )
      maxOrder = MLR_MAX_ORDER_DEFAULT;
   if ( !(maxOrder >= 1) || Math.floor( maxOrder ) !== maxOrder )
      throw new Error( "MLROrderClasses(): maxOrder must be a positive integer, got " + maxOrder );
   const classes = [];
   for ( let i = 1; i <= maxOrder; ++i )
      for ( let j = 0; j <= i; ++j )
      {
         const orders = [];
         for ( let m = -maxOrder; m <= maxOrder; ++m )
            for ( let n = -maxOrder; n <= maxOrder; ++n )
            {
               const am = Math.abs( m );
               const an = Math.abs( n );
               if ( Math.max( am, an ) === i && Math.min( am, an ) === j )
                  orders.push( [ m, n ] );
            }
         classes.push( { id: i + "," + j, i, j, orders } );
      }
   return classes;
}

/*
 * Index of class (i, j), i >= j, in MLROrderClasses() order:
 * i (i + 1)/2 - 1 + j.
 */
function MLRClassIndex( i, j )
{
   return i*(i + 1)/2 - 1 + j;
}

/*
 * The brightness gradient g of a class { i, j } in a geometry: its entry of
 * geometry.gradients[] when that array is set, else geometry.gradient, else
 * 0.
 */
function MLRClassGradient( geometry, cls )
{
   const list = geometry.gradients;
   if ( list !== undefined && list !== null )
   {
      const g = list[MLRClassIndex( cls.i, cls.j )];
      return (g === g && g !== undefined) ? g : 0;
   }
   return geometry.gradient || 0;
}

/*
 * Number of lattice classes for maxOrder: (M + 1)(M + 2)/2 - 1.
 */
function MLROrderClassCount( maxOrder )
{
   return (maxOrder + 1)*(maxOrder + 2)/2 - 1;
}

// ----------------------------------------------------------------------------
// Geometry of one reflector for one star
// ----------------------------------------------------------------------------

/*
 * Rendering geometry of one reflector: { K, NA, s, phi, epsilon, band,
 * passbandSamples, maxOrder, R0, S }. Built from the pixel-space parameters.
 *
 * params: R0 (px, the zero-order radius that sets K),
 *         N (focal ratio) or s (grating sine, when N is unknown),
 *         S (first-order spacing, px; optional for a zero-order-only model),
 *         phi (rad, 0), epsilon (central obstruction, fraction of the
 *         diameter, 0), band (relative band w, 0), passbandSamples (default
 *         from band), maxOrder (2),
 *         discRadiusOverride (px, optional): lattice discs of this on-axis
 *         radius instead of R0, keeping K. Since M6 this is the lattice's
 *         own disc radius (design section 4.2), a fitted parameter,
 *         bandShape ("tophat"; "gaussian", see MLRPassbandSamples()),
 *         vanes ({ anglesDeg[], width } or null), gradient (0): the pupil
 *         terms of design section 4.4, read by MLRRenderOrder() for the
 *         lattice orders only.
 */
function MLRGeometryFromPixel( params )
{
   const R0 = params.R0;
   if ( !(R0 > 0) )
      throw new Error( "MLRGeometryFromPixel(): R0 must be positive" );
   let K;
   let NA;
   let s = NaN;
   if ( params.N > 0 )
   {
      K = 2*params.N*R0;
      NA = MLRNumericalAperture( params.N );
      if ( params.S > 0 )
         s = MLRGratingSineFromSpacing( params.S, K );
   }
   else if ( params.s > 0 && params.S > 0 )
   {
      s = params.s;
      K = MLRPlateConstantFromSpacing( params.S, s );
      NA = R0/Math.sqrt( R0*R0 + K*K );
   }
   else
      throw new Error( "MLRGeometryFromPixel(): needs N, or S together with s" );

   let latticeNA = NA;
   if ( params.discRadiusOverride > 0 )
   {
      const r = params.discRadiusOverride;
      latticeNA = r/Math.sqrt( r*r + K*K );
   }

   const band = (params.band > 0) ? params.band : 0;
   const geometry = {
      K,
      NA,
      latticeNA,
      s,
      phi: params.phi || 0,
      epsilon: (params.epsilon > 0) ? params.epsilon : 0,
      band,
      passbandSamples: (params.passbandSamples > 0) ? params.passbandSamples : MLRDefaultPassbandSamples( band ),
      maxOrder: (params.maxOrder > 0) ? params.maxOrder : MLR_MAX_ORDER_DEFAULT,
      R0,
      S: (s > 0) ? MLRFirstOrderSpacing( K, s ) : NaN
   };
   if ( params.bandShape !== undefined && params.bandShape !== null )
      geometry.bandShape = params.bandShape;
   const v = params.vanes;
   if ( v !== undefined && v !== null && v.anglesDeg !== undefined && v.anglesDeg.length > 0 && v.width > 0 )
      geometry.vanes = MLRCopyVanes( v );
   if ( typeof params.gradient === "number" && params.gradient !== 0 )
      geometry.gradient = params.gradient;
   else if ( params.gradient !== undefined && params.gradient !== null && typeof params.gradient !== "number" )
      geometry.gradients = Array.from( params.gradient );
   return geometry;
}

/*
 * Rendering geometry from physical parameters: hMm, N, pitchUm, lambdaUm
 * (optional), sImgUm or (binning, resampleScale), and the optional fields of
 * MLRGeometryFromPixel().
 */
function MLRGeometryFromPhysical( params )
{
   const px = MLRPixelFromPhysical( params );
   const p = {};
   for ( const key in params )
      p[key] = params[key];
   p.R0 = px.R0;
   p.S = px.S;
   return MLRGeometryFromPixel( p );
}

/*
 * Direction-cosine centre of order (m,n) at grating sine s:
 * (a0,b0) + s R(phi) (m,n). Returns { a, b, propagates }.
 */
function MLROrderDirection( m, n, s, a0, b0, phi )
{
   let du = m;
   let dv = n;
   if ( phi )
   {
      const c = Math.cos( phi );
      const sn = Math.sin( phi );
      du = m*c - n*sn;
      dv = m*sn + n*c;
   }
   const a = (a0 || 0) + s*du;
   const b = (b0 || 0) + s*dv;
   return { a, b, propagates: a*a + b*b < 1 };
}

/*
 * Pixel offset from the star of the centre of order (m,n) for a geometry and
 * a star tilt (a0,b0): the plate map of its direction. null when the order
 * does not propagate. For (m,n) = (0,0) this is the ghost-disc offset.
 */
function MLROrderPosition( m, n, geometry, a0, b0, sFactor )
{
   const s = ((m !== 0 || n !== 0) ? geometry.s : 0)*((sFactor > 0) ? sFactor : 1);
   const d = MLROrderDirection( m, n, s, a0, b0, geometry.phi );
   if ( !d.propagates )
      return null;
   return MLRPlateMap( d.a, d.b, geometry.K );
}

// ----------------------------------------------------------------------------
// Passband
// ----------------------------------------------------------------------------

/*
 * passbandSamples default: 1 for a band of at most 2 %, else 5.
 */
function MLRDefaultPassbandSamples( band )
{
   return (band > MLR_NARROW_BAND_LIMIT) ? MLR_PASSBAND_SAMPLES_WIDE : 1;
}

/*
 * Wavelength samples of a band of relative width w about lambdaEff: the
 * centres of count equal sub-bands of lambdaEff*(1 +/- w/2), as factors of
 * lambdaEff (and so of s), with weights summing to 1.
 *
 * shape "tophat" (default, M2): equal weights.
 * shape "gaussian" (M6): weights exp( -t^2/2 ), t = (factor - 1)/sigma with
 *    sigma = w/MLR_GAUSSIAN_BAND_SIGMAS, normalised. This softens the radial
 *    ends of the band-smeared discs (design section 4.2).
 * Returns { factors: Float64Array, weights: Float64Array }.
 */
function MLRPassbandSamples( band, count, shape )
{
   const w = (band > 0) ? band : 0;
   let n = (count > 0) ? Math.floor( count ) : MLRDefaultPassbandSamples( w );
   if ( w === 0 )
      n = 1;
   const factors = new Float64Array( n );
   const weights = new Float64Array( n );
   const gaussian = shape === "gaussian" && n > 1;
   const sigma = w/MLR_GAUSSIAN_BAND_SIGMAS;
   let sum = 0;
   for ( let k = 0; k < n; ++k )
   {
      factors[k] = 1 + w*((k + 0.5)/n - 0.5);
      if ( gaussian )
      {
         const t = (factors[k] - 1)/sigma;
         weights[k] = Math.exp( -0.5*t*t );
      }
      else
         weights[k] = 1/n;
      sum += weights[k];
   }
   if ( gaussian )
      for ( let k = 0; k < n; ++k )
         weights[k] /= sum;
   return { factors, weights };
}

// ----------------------------------------------------------------------------
// Order ladder (design section 4.2)
// ----------------------------------------------------------------------------

/*
 * On-axis distance of order m from the pattern centre along a sensor axis:
 * X_m = K m s/sqrt( 1 - m^2 s^2 ). NaN when the order does not propagate.
 */
function MLRLadderRadius( K, s, m )
{
   const t = m*s;
   return (t*t < 1) ? K*t/Math.sqrt( 1 - t*t ) : NaN;
}

/*
 * Ladder radii of orders 1 ... count: Float64Array.
 */
function MLRLadderRadii( K, s, count )
{
   const out = new Float64Array( count );
   for ( let m = 1; m <= count; ++m )
      out[m - 1] = MLRLadderRadius( K, s, m );
   return out;
}

/*
 * K and s from two ladder radii, the first order at X1 and order M at XM
 * (M >= 2), in closed form: with rho = XM/X1,
 *
 *    s^2 = (rho^2 - M^2)/(M^2 (rho^2 - 1)),     K = X1 sqrt( 1 - s^2 )/s.
 *
 * Returns { K, s }, or null when the radii are not a ladder (rho <= M, a
 * flat or concave ladder, or s >= 1/M, order M not propagating).
 */
function MLRLadderFromRadii( X1, XM, M )
{
   if ( !(X1 > 0) || !(XM > 0) || !(M >= 2) )
      return null;
   const rho = XM/X1;
   if ( !(rho > M) )
      return null;
   const s2 = (rho*rho - M*M)/(M*M*(rho*rho - 1));
   if ( !(s2 > 0) || !(s2*M*M < 1) )
      return null;
   const s = Math.sqrt( s2 );
   return { K: X1*Math.sqrt( 1 - s2 )/s, s };
}

// ----------------------------------------------------------------------------
// Fitted lattice geometry
// ----------------------------------------------------------------------------

/*
 * Rendering geometry of a fitted lattice (design section 6.3, MLRLattice):
 *
 * lattice: K (px), s, discRadius (on-axis disc radius, px), epsilon (0),
 *          vanes ({ anglesDeg[], width } or null), gradient (0, or an
 *          array), gradients (per class, MLRClassIndex() order), band (0),
 *          bandShape ("gaussian"), passbandSamples (default from band), phi
 *          (rad, 0), maxOrder (2), edgeWidth (px, 0); and the pupil terms of
 *          M9b (design revision 8.1, sections 4.4 and 4.7), each off when
 *          absent: holeEdgeWidth (px; < 0 or absent: tied to edgeWidth),
 *          edgeTail (tau, 0), edgeTailLength (L, px), obliquity (false: the
 *          cos^4 factor), tiltShare (f, 0) and tiltVector ({ x, y }: a
 *          measured reflector tilt alpha_r, rad; null).
 * Returns the geometry of MLRGeometryFromPixel() (K, NA = latticeNA, s, phi,
 * epsilon, band, passbandSamples, maxOrder, R0 = discRadius, S) plus
 * bandShape, vanes, gradient, edgeWidth, the pupil terms and the interior
 * templates (M10b; lattice.interior, shared, not copied), which
 * MLRRenderOrder() reads.
 */
function MLRLatticeGeometry( lattice )
{
   const K = lattice.K;
   const r = lattice.discRadius;
   if ( !(K > 0) || !(r > 0) || !(lattice.s > 0 && lattice.s < 1) )
      throw new Error( "MLRLatticeGeometry(): needs K > 0, discRadius > 0 and s in (0,1)" );
   const NA = r/Math.sqrt( r*r + K*K );
   const band = (lattice.band > 0) ? lattice.band : 0;
   const v = lattice.vanes;
   // D310 (design 7.46): the edges' diffraction fringes, their scale in px
   return Object.assign( (lattice.fringe > 0) ? { fringe: lattice.fringe } : {}, {
      K,
      NA,
      latticeNA: NA,
      s: lattice.s,
      phi: lattice.phi || 0,
      epsilon: (lattice.epsilon > 0) ? lattice.epsilon : 0,
      band,
      bandShape: (lattice.bandShape !== undefined && lattice.bandShape !== null) ? lattice.bandShape : "gaussian",
      passbandSamples: (lattice.passbandSamples > 0) ? lattice.passbandSamples : MLRDefaultPassbandSamples( band ),
      maxOrder: (lattice.maxOrder > 0) ? lattice.maxOrder : MLR_MAX_ORDER_DEFAULT,
      R0: r,
      S: MLRFirstOrderSpacing( K, lattice.s ),
      vanes: (v !== undefined && v !== null && v.anglesDeg !== undefined && v.anglesDeg.length > 0 && v.width > 0) ?
             MLRCopyVanes( v ) : null,
      gradient: (typeof lattice.gradient === "number") ? lattice.gradient : 0,
      gradients: MLRGradientList( lattice ),
      edgeWidth: (lattice.edgeWidth > 0) ? lattice.edgeWidth : 0,
      kappa: (lattice.kappa > 0 || lattice.kappa < 0) ? lattice.kappa : 0,
      holeEdgeWidth: (lattice.holeEdgeWidth >= 0) ? lattice.holeEdgeWidth : -1,
      edgeTail: (lattice.edgeTail > 0 && lattice.edgeTailLength > 0) ? lattice.edgeTail : 0,
      edgeTailLength: (lattice.edgeTail > 0 && lattice.edgeTailLength > 0) ? lattice.edgeTailLength : 0,
      obliquity: lattice.obliquity === true,
      tiltShare: (lattice.tiltShare > 0 || lattice.tiltShare < 0) ? lattice.tiltShare : 0,
      tiltVector: (lattice.tiltVector !== undefined && lattice.tiltVector !== null &&
                   (lattice.tiltVector.x !== 0 || lattice.tiltVector.y !== 0)) ?
                  { x: lattice.tiltVector.x, y: lattice.tiltVector.y } : null,
      // M10b: the interior templates ({ orders: { "m,n": template } }), or
      // null for the ramp
      interior: (lattice.interior !== undefined && lattice.interior !== null) ? lattice.interior : null,
      // D32: the discs' edge alignment on a warped image ({ "m,n": { tx, ty,
      // outer, hole } }), kept with the templates (used with the pattern
      // only) and, unlike them, in the geometry-only renders (outlines, mask)
      align: (lattice.interior !== undefined && lattice.interior !== null && lattice.interior.align !== undefined) ?
             lattice.interior.align :
             // D296: the hole's place in one exposure's donut (MLRStackLattice())
             ((lattice.align !== undefined && lattice.align !== null) ? lattice.align : null),
      // M10f (design 7.24, D85): the vane lines per disc and arm, by
      // reference (beside vanes, never inside it), or null
      vaneLines: (lattice.vaneLines !== undefined && lattice.vaneLines !== null) ? lattice.vaneLines : null
   } );
}

/*
 * True when a lattice geometry carries a pupil term of M9b (design revision
 * 8.1): a separate hole-edge width, an edge tail, the cos^4 factor, the
 * reflector-tilt term or the edges' fringes (D310). Such a geometry is drawn by MLRRenderDiscGeneral();
 * without one the revision 8 rasteriser is used, bit for bit.
 */
function MLRGeometryHasPupilTerms( geometry )
{
   return (geometry.holeEdgeWidth >= 0) || (geometry.edgeTail > 0 && geometry.edgeTailLength > 0) ||
          geometry.obliquity === true || (geometry.tiltShare > 0 || geometry.tiltShare < 0) ||
          geometry.fringe > 0 || (geometry.tiltVector !== undefined && geometry.tiltVector !== null);
}

/*
 * The Fresnel scale of an edge in image pixels (design section 4.4):
 * sqrt( lambda 2 h ) = sqrt( s K p/sImg ), s the grating sine, K the plate
 * constant (px), p the grating pitch and sImg the image sampling (um).
 * NaN when p or sImg is unknown.
 */
function MLRFresnelScale( K, s, pitchUm, sImgUm )
{
   if ( !(K > 0) || !(s > 0) || !(pitchUm > 0) || !(sImgUm > 0) )
      return NaN;
   return Math.sqrt( s*K*pitchUm/sImgUm );
}

// ----------------------------------------------------------------------------
// M10f (design 7.24, D82): the vane shadow's profile across its line
// ----------------------------------------------------------------------------

#define MLR_VANE_TABLE_STEP      0.001   // radii between the table's values
#define MLR_VANE_TABLE_END       0.16    // radii: the Fresnel table reaches 1 here
#define MLR_VANE_TABLE_BLEND     0.03    // radii: and is blended to 1 over the last of it
#define MLR_VANE_FINE_STEP       0.00025 // radii: the unblurred profile's grid

/*
 * The Fresnel pattern of an opaque strip (a vane) in a disc's light, at t
 * disc radii across its line: | 1 - [ F( u + u0 ) - F( u - u0 ) ]/(1 + i) |^2,
 * u = sqrt( 2 ) t/wF, F = C + i S. u0: the vane's half width in Fresnel
 * units; wF: the fringe scale in disc radii. 1 far from the line.
 */
function MLRVaneProfile( t, u0, wF )
{
   const u = Math.SQRT2*t/wF;
   const p = MLRFresnelCS( u + u0 );
   const m = MLRFresnelCS( u - u0 );
   const a = p.c - m.c;
   const b = p.s - m.s;
   // (a + i b)/(1 + i) = ((a + b) + i (b - a))/2
   const re = 1 - (a + b)/2;
   const im = -(b - a)/2;
   return re*re + im*im;
}

/*
 * The two-ramp shadow of M10d at t radii across a vane line (design 7.24,
 * "The family"): 1 - depth cc + flank ( cf - cc ), cc and cf linear ramps of
 * full width w radii about the half width and twice it. vanes: { width,
 * depth, flank } (a lattice's, as the controls set them).
 *
 * D294 (design 7.40): the ramps are right while the blur w is no wider than
 * the shadow (2 width). Beyond that they keep the middle too dark and take
 * away too much light in all (on a master with edges 124 px wide, 3.5 times
 * the depth and twice the light). With vanes.blur (radii, 0 or more) the
 * shadow is the strip spread evenly over a width of w, and then once more
 * over a width of blur, so that it fades out at its sides: the light it
 * takes away stays 2 width depth however wide the two are; at blur 0 and w
 * up to 2 width the values are those of the ramps.
 * For shadows drawn at a strength that was not measured under this blur (a
 * profile's, drawn by hand); a fitted depth has the ramps' excess in it, and
 * on real stacks the ramps' pointed shape fits a little better.
 */
function MLRVaneFamily( t, vanes, w )
{
   const d = Math.abs( t );
   const h = vanes.width;
   const depth = (vanes.depth >= 0) ? vanes.depth : 1;
   const flank = (vanes.flank > 0) ? vanes.flank : 0;
   if ( MLRVaneBlurKept( vanes ) )
   {
      const c1 = MLRVaneStripSpread( d, h, w, vanes.blur );
      return 1 - depth*c1 + ((flank > 0) ? flank*(MLRVaneStripSpread( d, 2*h, w, vanes.blur ) - c1) : 0);
   }
   const Ramp = e => (w > 0) ? Math.min( 1, Math.max( 0, 0.5 - e/w ) ) : ((e < 0) ? 1 : 0);
   const cc = Ramp( d - h );
   const cf = (flank > 0) ? Ramp( d - 2*h ) : 0;
   return 1 - depth*cc + flank*(cf - cc);
}

/*
 * D294: a strip of half width e, 1 inside and 0 outside, spread evenly over
 * the full widths a and b one after the other (each 0 or more), at the
 * distance d from its middle.
 */
function MLRVaneStripSpread( d, e, a, b )
{
   if ( !(a > 0) || !(b > 0) )
   {
      const w = Math.max( a, b );
      return (w > 0) ? Math.max( 0, Math.min( d + w/2, e ) - Math.max( d - w/2, -e ) )/w : ((d < e) ? 1 : 0);
   }
   let s = 0;
   for ( let k = 0; k < 8; ++k )
   {
      const x = d + ((k & 1) ? e : -e) + ((k & 2) ? a/2 : -a/2) + ((k & 4) ? b/2 : -b/2);
      if ( x > 0 )
         s += (((k & 1) !== 0) === (((k & 2) !== 0) === ((k & 4) !== 0))) ? x*x : -x*x;
   }
   return Math.max( 0, Math.min( 1, s/(2*a*b) ) );
}

/*
 * D294: whether a vane description's blur spreads the shadow and keeps its
 * light (vanes.blur a number; without it, M10d's ramps, bit for bit).
 */
function MLRVaneBlurKept( vanes )
{
   return typeof vanes.blur === "number" && vanes.blur >= 0;
}

/*
 * D293 (design 7.40): the vanes of a telescope profile (angles, degrees) that
 * an image does not show, as a soft shadow: the light a usual vane takes
 * away (0.025 radii), spread over the blur of the reflections' edges and
 * over the places where the shadows can cross, because the image does not
 * say where they do.
 */
#define MLR_VANE_ASSUMED_WIDTH   0.025
#define MLR_VANE_ASSUMED_DEPTH   0.5
#define MLR_VANE_ASSUMED_SPREAD  0.25    // radii: twice the farthest from the middle that shadows are looked for

function MLRAssumedVanes( angles )
{
   return { anglesDeg: Array.from( angles ), width: MLR_VANE_ASSUMED_WIDTH, depth: MLR_VANE_ASSUMED_DEPTH, flank: 0, mode: "model",
            source: "profile", blur: MLR_VANE_ASSUMED_SPREAD, assumed: true };
}

/*
 * A vane table: { step, end, values: Float32Array } with values[k] the shadow
 * at k step radii from the line, 1 from end on; MLRVaneTableAt() reads it.
 */
function MLRVaneTableAt( table, x )
{
   if ( x >= table.end )
      return 1;
   const p = x/table.step;
   const k = Math.floor( p );
   const v = table.values;
   if ( k + 1 >= v.length )
      return v[v.length - 1];
   const f = p - k;
   return v[k] + f*(v[k + 1] - v[k]);
}

/*
 * The Fresnel profile as drawn (design 7.24, D82): MLRVaneProfile() of
 * profile { u0, wF, blur } convolved with a Gaussian of sigma bEff,
 * bEff^2 = blur^2 + cell^2/12 + soften^2/12 + extra^2 (all in radii: cell
 * the drawn pixel over the disc radius, soften the Soften edges fraction,
 * extra the blur of an arm that is not placed), tabulated to 0.16 radii and
 * blended to 1 over the last 0.03.
 */
function MLRVaneTable( profile, cell, soften, extra )
{
   const sigma = Math.sqrt( profile.blur*profile.blur + (cell*cell + soften*soften)/12 + (extra || 0)*(extra || 0) );
   const n = Math.round( MLR_VANE_TABLE_END/MLR_VANE_TABLE_STEP ) + 1;
   const reach = 4*sigma;
   const h = MLR_VANE_FINE_STEP;
   // the unblurred profile on |t| <= end + reach (it is even in t)
   const m = Math.ceil( (MLR_VANE_TABLE_END + reach)/h ) + 1;
   const fine = new Float64Array( m );
   for ( let k = 0; k < m; ++k )
      fine[k] = MLRVaneProfile( k*h, profile.u0, profile.wF );
   const At = t =>
   {
      const p = Math.abs( t )/h;
      const k = Math.floor( p );
      if ( k + 1 >= m )
         return fine[m - 1];
      return fine[k] + (p - k)*(fine[k + 1] - fine[k]);
   };
   const values = new Float32Array( n );
   const span = Math.ceil( reach/h );
   const blur = sigma > 0 && span >= 1;
   const weights = new Float64Array( blur ? 2*span + 1 : 0 );
   let sw = 0;
   for ( let j = -span; blur && j <= span; ++j )
   {
      const dt = j*h;
      weights[j + span] = Math.exp( -0.5*dt*dt/(sigma*sigma) );
      sw += weights[j + span];
   }
   for ( let k = 0; k < n; ++k )
   {
      const t = k*MLR_VANE_TABLE_STEP;
      let v;
      if ( !blur )
         v = At( t );
      else
      {
         let sv = 0;
         for ( let j = -span; j <= span; ++j )
            sv += weights[j + span]*At( t + j*h );
         v = sv/sw;
      }
      const blend = (t - (MLR_VANE_TABLE_END - MLR_VANE_TABLE_BLEND))/MLR_VANE_TABLE_BLEND;
      if ( blend > 0 )
         v += Math.min( 1, blend )*(1 - v);
      values[k] = v;
   }
   return { step: MLR_VANE_TABLE_STEP, end: MLR_VANE_TABLE_END, values, sigma };
}

/*
 * Where a Fresnel profile's shadow crosses half its depth, in radii from its
 * line (the overlay outlines it there; design 7.24, D86).
 */
function MLRVaneHalfDepth( profile )
{
   const t = MLRVaneTable( profile, 0, 0, 0 );
   const v = t.values;
   const level = 1 - (1 - v[0])/2;
   for ( let k = 1; k < v.length; ++k )
      if ( v[k] >= level )
         return t.step*(k - 1 + (level - v[k - 1])/Math.max( 1e-12, v[k] - v[k - 1] ));
   return t.end;
}

/*
 * What the overlay draws of the vane lines of order (m,n) of a lattice as
 * the controls set it (design 7.24, D86): { t0: [ per arm, radii, the
 * alignment's translation taken out as the renderer does ], half (radii:
 * the shadow's half width at half depth, times Vane width) }, or null
 * without vane lines.
 */
function MLRVaneLinesDrawn( lattice, m, n )
{
   const vl = lattice.vaneLines;
   const v = lattice.vanes;
   if ( vl === undefined || vl === null || v === null || v === undefined || v.mode === "mask" || !(v.width > 0) )
      return null;
   const key = m + "," + n;
   const offsets = (vl.offsets !== undefined && vl.offsets !== null) ? vl.offsets[key] : undefined;
   const placed = (vl.placed !== undefined && vl.placed !== null) ? vl.placed[key] : undefined;
   const R = lattice.discRadius;
   const al = (lattice.interior !== undefined && lattice.interior !== null && lattice.interior.align !== undefined &&
               lattice.interior.align !== null) ? lattice.interior.align[key] : undefined;
   const t0 = [];
   const beside = MLRVaneOffsets( v );
   for ( let q = 0; q < v.anglesDeg.length; ++q )
   {
      const a = v.anglesDeg[q]*Math.PI/180;
      const shift = (al !== undefined && al !== null && R > 0) ? (-al.tx*Math.sin( a ) + al.ty*Math.cos( a ))/R : 0;
      for ( const arm of [ 2*q, 2*q + 1 ] )
         t0.push( beside[q] + ((offsets !== undefined && placed !== undefined && placed[arm] === true) ? offsets[arm] - shift : 0) );
   }
   const stretch = (vl.stretch > 0) ? vl.stretch : 1;
   const half = (vl.profile !== undefined && vl.profile !== null) ? MLRVaneHalfDepth( vl.profile )*stretch : v.width;
   return { t0, half };
}

/*
 * The report's words for a lattice's vane lines (design 7.24, D86): "" when
 * it has none, else "; fringes every 46 px (50 px expected), placed on 25 of
 * 26 arms, -16 to +25 px" (or "; shadow profile as fitted, placed on ...").
 */
function MLRVaneLinesText( lattice )
{
   const vl = lattice.vaneLines;
   if ( vl === undefined || vl === null || vl.report === undefined || vl.report === null )
      return "";
   const r = vl.report;
   const R = lattice.discRadius;
   let t = "";
   if ( vl.profile !== undefined && vl.profile !== null )
      t += "; fringes every " + (vl.profile.wF*R).toFixed( 0 ) + " px" +
           ((vl.profile.wFSeed > 0) ? " (" + (vl.profile.wFSeed*R).toFixed( 0 ) + " px expected)" : "");
   else
      t += "; shadow profile as fitted";
   if ( r.placed > 0 )
      t += ", placed on " + r.placed + " of " + r.measured + " arms, " + ((r.minPx >= 0) ? "+" : "") + r.minPx.toFixed( 0 ) +
           " to " + ((r.maxPx >= 0) ? "+" : "") + r.maxPx.toFixed( 0 ) + " px";
   else
      t += ", on the centre lines";
   return t;
}

/*
 * The two-ramp family as a table (MLRVaneFamily() with ramp w radii), to
 * where it is 1: the second branch of the renderer draws an arm moved off
 * its centre line with it when the Fresnel profile was not kept.
 */
function MLRVaneFamilyTable( vanes, w )
{
   const end = 2*vanes.width + w + (MLRVaneBlurKept( vanes ) ? vanes.blur : 0) + 2*MLR_VANE_TABLE_STEP;
   const n = Math.ceil( end/MLR_VANE_TABLE_STEP ) + 1;
   const values = new Float32Array( n );
   for ( let k = 0; k < n; ++k )
      values[k] = MLRVaneFamily( k*MLR_VANE_TABLE_STEP, vanes, w );
   return { step: MLR_VANE_TABLE_STEP, end: (n - 1)*MLR_VANE_TABLE_STEP, values, sigma: 0 };
}

/*
 * The per-class gradient list of a lattice or reflector lattice: gradients[]
 * when set, else gradient when it is an array, else null.
 */
function MLRGradientList( lattice )
{
   const g = (lattice.gradients !== undefined && lattice.gradients !== null) ? lattice.gradients :
             ((lattice.gradient !== undefined && lattice.gradient !== null && typeof lattice.gradient !== "number") ?
              lattice.gradient : null);
   return (g !== null) ? Array.from( g ) : null;
}

/*
 * D292 (design 7.39): vanes.shift = { x, y }, in disc radii along the image
 * axes, moves the whole spider beside the middle of every disc (the same in
 * all of them). The shift of a vane description, or null for lines through
 * the middle (absent or zero: drawn bit for bit as before D292).
 */
function MLRVaneShift( vanes )
{
   const s = (vanes !== null && vanes !== undefined) ? vanes.shift : undefined;
   return (s !== undefined && s !== null && (s.x !== 0 || s.y !== 0)) ? s : null;
}

/*
 * D292: where each vane line passes the disc's middle: its signed distance
 * in disc radii along the line's normal ( -sin a, cos a ), one per angle
 * (zeros without a shift).
 */
function MLRVaneOffsets( vanes )
{
   const s = MLRVaneShift( vanes );
   const out = new Float64Array( vanes.anglesDeg.length );
   if ( s !== null )
      for ( let q = 0; q < out.length; ++q )
      {
         const a = vanes.anglesDeg[q]*Math.PI/180;
         out[q] = -s.x*Math.sin( a ) + s.y*Math.cos( a );
      }
   return out;
}

/*
 * D292: the words for shadows that cross beside the middle of the discs (R:
 * their radius, px): ", crossing 34 px from the middle of each reflection",
 * or "" for a cross within half a px of it.
 */
function MLRVaneShiftText( vanes, R )
{
   const s = MLRVaneShift( vanes );
   const d = (s !== null) ? Math.hypot( s.x, s.y )*R : 0;
   return (d >= 0.5) ? ", crossing " + d.toFixed( 0 ) + " px from the middle of each reflection" : "";
}

/*
 * D292: the shift { x, y } that puts two lines at angles (degrees) at the
 * distances p (radii) from the middle; with one line, the shift along its
 * normal.
 */
function MLRVaneShiftFrom( angles, p )
{
   const a = angles[0]*Math.PI/180;
   if ( angles.length < 2 )
      return { x: -p[0]*Math.sin( a ), y: p[0]*Math.cos( a ) };
   const b = angles[1]*Math.PI/180;
   const det = Math.sin( b - a );
   return { x: (p[0]*Math.cos( b ) - p[1]*Math.cos( a ))/det, y: (p[0]*Math.sin( b ) - p[1]*Math.sin( a ))/det };
}

/*
 * D292: the azimuths (degrees) at which the arms cross the given pupil
 * radii: a and a + 180 per line, and with a shift p the two crossings of
 * each radius rho, a + asin( p/rho ) and a + 180 - asin( p/rho ). For the
 * sectors an edge measurement leaves out.
 */
function MLRVaneAzimuths( vanes, radii )
{
   const out = [];
   if ( vanes === null || vanes === undefined || vanes.anglesDeg === undefined )
      return out;
   const p = MLRVaneOffsets( vanes );
   for ( let q = 0; q < p.length; ++q )
   {
      const a = vanes.anglesDeg[q];
      if ( p[q] === 0 )
      {
         out.push( a, a + 180 );
         continue;
      }
      for ( const rho of radii )
         if ( rho > 0 )
         {
            const d = Math.asin( Math.max( -1, Math.min( 1, p[q]/rho ) ) )*180/Math.PI;
            out.push( a + d, a + 180 - d );
         }
   }
   return out;
}

/*
 * A copy of a vane description { anglesDeg[], width, depth (1), flank (0),
 * mode ("model"; or "mask") } (design section 4.4, revision 6); D292: with
 * its shift, when it has one; D293, D294: with assumed (a profile's vanes
 * that this image does not show) and blur, when it has them.
 */
function MLRCopyVanes( v )
{
   const out = {
      anglesDeg: Array.from( v.anglesDeg ),
      width: v.width,
      depth: (v.depth >= 0) ? v.depth : 1,
      flank: (v.flank > 0) ? v.flank : 0,
      mode: (v.mode === "mask") ? "mask" : "model"
   };
   // M10d: where the angles came from ("profile" or "found"), when known;
   // D286: "hand", drawn by hand (Vanes)
   if ( v.source === "profile" || v.source === "found" || v.source === "hand" )
      out.source = v.source;
   const shift = MLRVaneShift( v );
   if ( shift !== null )
      out.shift = { x: shift.x, y: shift.y };
   if ( MLRVaneBlurKept( v ) )
      out.blur = v.blur;
   if ( v.assumed === true )
      out.assumed = true;
   return out;
}

/*
 * M11j (design 7.30, D161): vanes as one reflection's vane value draws them:
 * depth and flank times vane, held to 1 and MLR_VANES_SCALED_FLANK_MAX (as
 * MLRAdjustVanes() holds them); null at 0 (drawn without shadows); null
 * vanes give null, mask mode is returned as given, and 1 returns vanes.
 */
function MLRVanesScaled( vanes, vane )
{
   if ( vanes === null || vanes === undefined )
      return null;
   if ( vanes.mode === "mask" || vane === 1 )
      return vanes;
   if ( !(vane > 0) )
      return null;
   const v = MLRCopyVanes( vanes );
   v.depth = Math.min( 1, v.depth*vane );
   v.flank = Math.min( MLR_VANES_SCALED_FLANK_MAX, v.flank*vane );
   return v;
}

/*
 * M10e (design 7.21, D54): whether a lattice is removed from the channel of
 * one of its perChannel entries: the channel was accepted, or the lattice
 * is forced and (a marked lattice) its channelsForced list holds that
 * channel. A lattice forced by [Enable] has no list and keeps every
 * channel, as built (question 19).
 */
function MLRLatticeChannelUsed( lattice, pc )
{
   if ( pc === undefined || pc === null )
      return false;
   if ( pc.accepted )
      return true;
   if ( lattice.forced !== true )
      return false;
   const list = lattice.channelsForced;
   return !Array.isArray( list ) || list.indexOf( pc.channel ) >= 0;
}

/*
 * Star { x, y, a0, b0 } of a lattice whose pattern centre (where order (0,0)
 * would land) is (cx, cy), for a source at (x, y): the tilt is the inverse
 * plate map of the pattern-centre offset (design section 4.1).
 */
function MLRStarForPatternCentre( x, y, cx, cy, K )
{
   const t = MLRTiltFromOffset( cx - x, cy - y, K );
   return { x, y, a0: t.a, b0: t.b };
}

/*
 * D296: a star { x, y, a0, b0 } with its pattern centre moved by (dx, dy)
 * px. The pattern moves against the star because the light meets the
 * reflector at another tilt, so the outer reflections move by more than the
 * inner ones (the plate map's stretch), as MLRStarForPatternCentre()'s do.
 */
function MLRStarMoved( star, K, dx, dy )
{
   const a = star.a0 || 0;
   const b = star.b0 || 0;
   const z = Math.sqrt( Math.max( 1e-9, 1 - a*a - b*b ) );
   const t = MLRTiltFromOffset( K*a/z + dx, K*b/z + dy, K );
   return Object.assign( {}, star, { a0: t.a, b0: t.b } );
}

/*
 * The copies of a lattice in a master (design 7.17, M9b): for a lattice
 * whose first copy is centred on (cx, cy) and whose further copies are
 * copies = [ { dx, dy, weight } ] (offsets from the first copy), the list
 * [ { cx, cy, weight } ] of every copy, the first weighing 1 minus the
 * others; null when there are no copies (the lattice is drawn once, as
 * before M9b). Every copy shares the source (ladder axis): it is drawn
 * through the same map with its own offset from it.
 */
function MLRLatticeCopyCentres( cx, cy, copies )
{
   if ( copies === undefined || copies === null || copies.length === 0 )
      return null;
   let rest = 0;
   for ( const c of copies )
      rest += c.weight;
   const out = [ { cx, cy, weight: 1 - rest } ];
   for ( const c of copies )
      out.push( { cx: cx + c.dx, cy: cy + c.dy, weight: c.weight } );
   return out;
}

/*
 * The automatic maxOrder of design section 4.2: the highest Chebyshev order
 * M <= cap such that some order of Chebyshev order M has a disc, at either
 * end of the passband, that reaches the frame [-0.5, width - 0.5] x
 * [-0.5, height - 0.5]. Discs are bounded by MLR_AUTO_ORDER_EDGE_SAMPLES
 * edge points plus a 2 % margin. A disc whose edge does not all propagate
 * (an unbounded box) counts when one of its landing edge, half-radius or
 * centre points lies in the frame grown by 2 % (choice made in M6). At least 1.
 *
 * geometry: K, s, NA or latticeNA, phi, band; star: { x, y, a0, b0 }.
 */
function MLRAutoMaxOrder( geometry, star, width, height, cap )
{
   MLRHeartbeat();
   const maxCap = (cap > 0) ? cap : MLR_MAX_ORDER_CAP;
   const K = geometry.K;
   const NA = (geometry.latticeNA > 0) ? geometry.latticeNA : geometry.NA;
   const a0 = star.a0 || 0;
   const b0 = star.b0 || 0;
   const band = geometry.band || 0;
   const factors = (band > 0) ? [ 1 - band/2, 1 + band/2 ] : [ 1 ];
   const xMin = -0.5 - star.x;
   const xMax = width - 0.5 - star.x;
   const yMin = -0.5 - star.y;
   const yMax = height - 0.5 - star.y;
   function Reaches( m, n, f )
   {
      const d = MLROrderDirection( m, n, geometry.s*f, a0, b0, geometry.phi );
      if ( !d.propagates )
         return false;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for ( let k = 0; k < MLR_AUTO_ORDER_EDGE_SAMPLES; ++k )
      {
         const t = 2*Math.PI*k/MLR_AUTO_ORDER_EDGE_SAMPLES;
         const p = MLRPlateMap( d.a + NA*Math.cos( t ), d.b + NA*Math.sin( t ), K );
         if ( p === null )
         {
            // part of the edge does not propagate: the disc runs off to
            // infinity outwards, so test the points of its edge and radius
            // that do land, against the frame grown by 2 %
            const gx = 0.02*(xMax - xMin);
            const gy = 0.02*(yMax - yMin);
            for ( let q = 0; q < 2*MLR_AUTO_ORDER_EDGE_SAMPLES; ++q )
            {
               const u = 2*Math.PI*q/(2*MLR_AUTO_ORDER_EDGE_SAMPLES);
               for ( const rho of [ 0, 0.5, 1 ] )
               {
                  const e = MLRPlateMap( d.a + rho*NA*Math.cos( u ), d.b + rho*NA*Math.sin( u ), K );
                  if ( e !== null && e.x >= xMin - gx && e.x <= xMax + gx && e.y >= yMin - gy && e.y <= yMax + gy )
                     return true;
               }
            }
            return false;
         }
         minX = Math.min( minX, p.x );
         maxX = Math.max( maxX, p.x );
         minY = Math.min( minY, p.y );
         maxY = Math.max( maxY, p.y );
      }
      const mx = 0.02*(maxX - minX) + 1;
      const my = 0.02*(maxY - minY) + 1;
      return maxX + mx >= xMin && minX - mx <= xMax && maxY + my >= yMin && minY - my <= yMax;
   }
   let best = 1;
   for ( let M = 1; M <= maxCap; ++M )
   {
      let reaches = false;
      for ( let m = -M; m <= M && !reaches; ++m )
         for ( let n = -M; n <= M && !reaches; ++n )
            if ( Math.max( Math.abs( m ), Math.abs( n ) ) === M )
               for ( const f of factors )
                  if ( Reaches( m, n, f ) )
                  {
                     reaches = true;
                     break;
                  }
      if ( reaches )
         best = M;
   }
   return best;
}

// ----------------------------------------------------------------------------
// Reflectors
// ----------------------------------------------------------------------------

/*
 * Reflector classes of design section 4.3, by air-equivalent height. The
 * ranges overlap (a filter can sit as close as a window face); kind is set by
 * the profile or the user, and MLRReflectorClassesForHeight() lists every
 * class whose range holds a height.
 */
var MLR_REFLECTOR_CLASSES = [
   { id: "coverGlass", kinds: [ "coverGlass" ],                hMinMm: 0.3, hMaxMm: 1.5, maxOrder: MLR_MAX_ORDER_COVER_GLASS },
   { id: "window",     kinds: [ "windowInner", "windowOuter" ], hMinMm: 5,   hMaxMm: 12,  maxOrder: MLR_MAX_ORDER_DEFAULT },
   { id: "filter",     kinds: [ "filter" ],                    hMinMm: 10,  hMaxMm: 45,  maxOrder: MLR_MAX_ORDER_DEFAULT }
];

var MLR_REFLECTOR_KINDS = [ "coverGlass", "windowInner", "windowOuter", "filter", "other" ];
var MLR_REFLECTOR_SOURCES = [ "profile", "fit", "user" ];

/*
 * The reflector kinds a user can choose in v1 (design revision 4, cleanup
 * in M5): the cover-glass class is out of v1, so the UI lists every kind but
 * coverGlass. MLR_REFLECTOR_KINDS still validates coverGlass reflectors.
 */
var MLR_USER_REFLECTOR_KINDS = [ "windowInner", "windowOuter", "filter", "other" ];

/*
 * Ids of the reflector classes whose height range holds hMm.
 */
function MLRReflectorClassesForHeight( hMm )
{
   const ids = [];
   for ( let i = 0; i < MLR_REFLECTOR_CLASSES.length; ++i )
   {
      const c = MLR_REFLECTOR_CLASSES[i];
      if ( hMm >= c.hMinMm && hMm <= c.hMaxMm )
         ids.push( c.id );
   }
   return ids;
}

/*
 * Reflector class of a reflector kind, or null for "other".
 */
function MLRReflectorClassOfKind( kind )
{
   for ( let i = 0; i < MLR_REFLECTOR_CLASSES.length; ++i )
      if ( MLR_REFLECTOR_CLASSES[i].kinds.indexOf( kind ) >= 0 )
         return MLR_REFLECTOR_CLASSES[i];
   return null;
}

/*
 * Default lattice maximum order of a reflector kind: 3 for the cover glass,
 * 2 otherwise.
 */
function MLRDefaultMaxOrder( kind )
{
   const c = MLRReflectorClassOfKind( kind );
   return (c !== null) ? c.maxOrder : MLR_MAX_ORDER_DEFAULT;
}

/*
 * Air-equivalent heights of the two faces of a window (design section 3.3):
 * the inner face at distanceMm, the outer face at distanceMm +
 * thicknessMm/index. Returns { innerMm, outerMm, ratio }.
 */
function MLRWindowFaceHeights( distanceMm, thicknessMm, index )
{
   const n = (index > 0) ? index : 1.52;
   const outer = distanceMm + thicknessMm/n;
   return { innerMm: distanceMm, outerMm: outer, ratio: outer/distanceMm };
}

/*
 * Returns the problems of a reflector (design section 6.3) as strings; an
 * empty array means it is valid.
 *
 *    MLRReflector { id, kind, R0, zeroOrder, lattice: null | { S, s, band,
 *                   maxOrder, tiedTo, discRadiusOverride }, source, hMm }
 *
 * R0 may be null while the reflector is only seeded (no N known yet); S and
 * s may be null until the lattice is fitted.
 */
function MLRValidateReflector( r )
{
   const errors = [];
   if ( r === null || typeof r !== "object" )
      return [ "reflector: not an object" ];
   if ( typeof r.id !== "string" || r.id.length === 0 )
      errors.push( "reflector: id must be a non-empty string" );
   if ( MLR_REFLECTOR_KINDS.indexOf( r.kind ) < 0 )
      errors.push( "reflector " + r.id + ": unknown kind " + r.kind );
   if ( r.R0 !== null && !(r.R0 > 0) )
      errors.push( "reflector " + r.id + ": R0 must be positive or null" );
   if ( typeof r.zeroOrder !== "boolean" )
      errors.push( "reflector " + r.id + ": zeroOrder must be a boolean" );
   if ( MLR_REFLECTOR_SOURCES.indexOf( r.source ) < 0 )
      errors.push( "reflector " + r.id + ": unknown source " + r.source );
   if ( r.hMm !== null && r.hMm !== undefined && !(r.hMm > 0) )
      errors.push( "reflector " + r.id + ": hMm must be positive or null" );
   if ( r.lattice !== null && r.lattice !== undefined )
   {
      const L = r.lattice;
      if ( typeof L !== "object" )
         errors.push( "reflector " + r.id + ": lattice must be an object or null" );
      else
      {
         if ( L.S !== null && !(L.S > 0) )
            errors.push( "reflector " + r.id + ": lattice S must be positive or null" );
         if ( L.s !== null && !(L.s > 0 && L.s < 1) )
            errors.push( "reflector " + r.id + ": lattice s must be in (0,1) or null" );
         if ( !(L.band >= 0 && L.band < 1) )
            errors.push( "reflector " + r.id + ": lattice band must be in [0,1)" );
         if ( !(L.maxOrder >= 1) || Math.floor( L.maxOrder ) !== L.maxOrder )
            errors.push( "reflector " + r.id + ": lattice maxOrder must be a positive integer" );
         if ( L.tiedTo !== null && typeof L.tiedTo !== "string" )
            errors.push( "reflector " + r.id + ": lattice tiedTo must be a reflector id or null" );
         if ( L.discRadiusOverride !== null && !(L.discRadiusOverride > 0) )
            errors.push( "reflector " + r.id + ": lattice discRadiusOverride must be positive or null" );
         // optional since M6 (undefined counts as null)
         if ( L.epsilon !== undefined && L.epsilon !== null && !(L.epsilon >= 0 && L.epsilon < 1) )
            errors.push( "reflector " + r.id + ": lattice epsilon must be in [0,1) or null" );
         if ( L.gradient !== undefined && L.gradient !== null &&
              !((typeof L.gradient === "number") ? (L.gradient >= -2 && L.gradient <= 2) :
                (L.gradient.length >= 0 && Array.from( L.gradient ).every( g => g >= -2 && g <= 2 ))) )
            errors.push( "reflector " + r.id + ": lattice gradient must be in [-2,2] (one, or one per class) or null" );
         if ( L.phi !== undefined && L.phi !== null && !(Math.abs( L.phi ) < 2*Math.PI) )
            errors.push( "reflector " + r.id + ": lattice phi must be an angle in radians or null" );
         if ( L.bandShape !== undefined && L.bandShape !== null && L.bandShape !== "tophat" && L.bandShape !== "gaussian" )
            errors.push( "reflector " + r.id + ": lattice bandShape must be tophat, gaussian or null" );
         if ( L.vanes !== undefined && L.vanes !== null &&
              (typeof L.vanes !== "object" || L.vanes.anglesDeg === undefined || !(L.vanes.width >= 0 && L.vanes.width < 0.5)) )
            errors.push( "reflector " + r.id + ": lattice vanes must be { anglesDeg[], width } or null" );
         else if ( L.vanes !== undefined && L.vanes !== null && L.vanes.shift !== undefined && L.vanes.shift !== null &&
                   !(Math.hypot( L.vanes.shift.x, L.vanes.shift.y ) < 1) )
            errors.push( "reflector " + r.id + ": lattice vanes.shift must be { x, y } in disc radii, under 1" );
      }
   }
   if ( !r.zeroOrder && (r.lattice === null || r.lattice === undefined) )
      errors.push( "reflector " + r.id + ": neither a zero order nor a lattice" );
   return errors;
}

/*
 * Creates a reflector from fields, filling defaults, and validates it
 * (throws on a problem). Defaults: kind "other", zeroOrder true, lattice
 * null, source "user", R0 and hMm null. A lattice given as an object gets S
 * null, s null, band 0, maxOrder by kind, tiedTo null, discRadiusOverride
 * null. The optional M6 fields epsilon (null: the instrument's obstruction),
 * vanes, gradient, bandShape and phi are copied when given.
 */
function MLRNewReflector( fields )
{
   const f = fields || {};
   const kind = (f.kind !== undefined) ? f.kind : "other";
   let lattice = null;
   if ( f.lattice !== undefined && f.lattice !== null )
   {
      const L = f.lattice;
      lattice = {
         S: (L.S !== undefined) ? L.S : null,
         s: (L.s !== undefined) ? L.s : null,
         band: (L.band !== undefined) ? L.band : 0,
         maxOrder: (L.maxOrder !== undefined) ? L.maxOrder : MLRDefaultMaxOrder( kind ),
         tiedTo: (L.tiedTo !== undefined) ? L.tiedTo : null,
         discRadiusOverride: (L.discRadiusOverride !== undefined) ? L.discRadiusOverride : null
      };
      for ( const name of [ "epsilon", "vanes", "gradient", "bandShape", "phi", "kappa",
                            "holeEdgeWidth", "edgeTail", "edgeTailLength", "obliquity", "tiltShare", "tiltVector",
                            "rayTilt", "vaneLines" ] )
         if ( L[name] !== undefined && L[name] !== null )
            lattice[name] = (name === "vanes") ? MLRCopyVanes( L.vanes ) :
                            ((name === "gradient" && typeof L.gradient !== "number") ? Array.from( L.gradient ) : L[name]);
   }
   const r = {
      id: f.id,
      kind,
      R0: (f.R0 !== undefined) ? f.R0 : null,
      zeroOrder: (f.zeroOrder !== undefined) ? f.zeroOrder : true,
      lattice,
      source: (f.source !== undefined) ? f.source : "user",
      hMm: (f.hMm !== undefined) ? f.hMm : null
   };
   const errors = MLRValidateReflector( r );
   if ( errors.length > 0 )
      throw new Error( "MLRNewReflector(): " + errors.join( "; " ) );
   return r;
}

/*
 * Creates a reflector from a physical height for an instrument (design
 * section 6.3: { pitchUm, binning, resampleScale, focalRatio, ... }).
 *
 * fields: id, kind, hMm, source ("profile"), zeroOrder (true),
 *         lambdaUm (optional; sets the predicted lattice spacing),
 *         lattice (true, false or an object of lattice fields; default true).
 * R0 is null when the instrument has no focal ratio; S is null without
 * lambdaUm or R0.
 */
function MLRReflectorFromHeight( fields, instrument )
{
   const sImgUm = MLRImageSampling( instrument.pitchUm, instrument.binning, instrument.resampleScale );
   const K = MLRPlateConstant( fields.hMm, sImgUm );
   const N = instrument.focalRatio;
   const R0 = (N > 0) ? MLRZeroOrderRadius( K, N ) : null;
   let lattice = null;
   if ( fields.lattice !== false )
   {
      lattice = (fields.lattice !== undefined && fields.lattice !== true) ? Object.assign( {}, fields.lattice ) : {};
      if ( fields.lambdaUm > 0 && lattice.S === undefined )
      {
         const s = MLRGratingSine( fields.lambdaUm, instrument.pitchUm );
         lattice.s = s;
         lattice.S = MLRFirstOrderSpacing( K, s );
      }
   }
   return MLRNewReflector( {
      id: fields.id,
      kind: fields.kind,
      R0,
      zeroOrder: (fields.zeroOrder !== undefined) ? fields.zeroOrder : true,
      lattice,
      source: (fields.source !== undefined) ? fields.source : "profile",
      hMm: fields.hMm
   } );
}

/*
 * Rendering geometries of one reflector from a reflector list:
 * { zero: geometry | null, lattice: geometry | null }.
 *
 * reflectors: the list (for tiedTo); instrument: { focalRatio,
 * obstruction, ... }; options: { s } to supply the grating sine when the
 * instrument has no focal ratio.
 *
 * The lattice takes K from the R0 of the reflector it is tied to (its own
 * when tiedTo is null). A component without the values it needs (R0, or S
 * for the lattice) is returned as null.
 */
function MLRReflectorGeometry( reflector, reflectors, instrument, options )
{
   const N = instrument.focalRatio;
   const epsilon = instrument.obstruction || 0;
   const sOption = MLROption( options, "s", null );
   let zero = null;
   let lattice = null;
   if ( reflector.zeroOrder && reflector.R0 > 0 && N > 0 )
      zero = MLRGeometryFromPixel( { R0: reflector.R0, N, epsilon } );
   const L = reflector.lattice;
   if ( L !== null && L !== undefined && L.S > 0 )
   {
      let tied = reflector;
      if ( L.tiedTo !== null && L.tiedTo !== reflector.id )
      {
         tied = null;
         for ( let i = 0; i < reflectors.length; ++i )
            if ( reflectors[i].id === L.tiedTo )
               tied = reflectors[i];
         if ( tied === null )
            throw new Error( "MLRReflectorGeometry(): " + reflector.id + " is tied to unknown reflector " + L.tiedTo );
      }
      const s = (N > 0) ? undefined : ((L.s > 0) ? L.s : sOption);
      if ( tied.R0 > 0 && (N > 0 || s > 0) )
      {
         lattice = MLRGeometryFromPixel( {
            R0: tied.R0, N: (N > 0) ? N : undefined, s, S: L.S,
            epsilon: (L.epsilon !== undefined && L.epsilon !== null) ? L.epsilon : epsilon,
            band: L.band, maxOrder: L.maxOrder,
            discRadiusOverride: (L.discRadiusOverride > 0) ? L.discRadiusOverride : undefined,
            bandShape: L.bandShape, vanes: L.vanes, gradient: L.gradient, phi: L.phi
         } );
         // the pattern distortion of design revision 7 (synthetic scenes)
         if ( L.kappa > 0 || L.kappa < 0 )
            lattice.kappa = L.kappa;
         // the pupil terms of M9b (synthetic scenes; absent fields keep the
         // revision 8 rasteriser)
         for ( const key of [ "holeEdgeWidth", "edgeTail", "edgeTailLength", "tiltShare" ] )
            if ( L[key] !== undefined && L[key] !== null )
               lattice[key] = L[key];
         if ( L.obliquity === true )
            lattice.obliquity = true;
         // M10f (synthetic scenes): vane lines per disc and arm (design 7.24)
         if ( L.vaneLines !== undefined && L.vaneLines !== null )
            lattice.vaneLines = L.vaneLines;
         if ( L.tiltVector !== undefined && L.tiltVector !== null )
            lattice.tiltVector = { x: L.tiltVector.x, y: L.tiltVector.y };
         // synthetic scenes only: an exactly ray-traced tilted reflector
         if ( L.rayTilt !== undefined && L.rayTilt !== null )
            lattice.rayTilt = { tauRad: L.rayTilt.tauRad, azimuthDeg: L.rayTilt.azimuthDeg };
         // Without N, the zero order of the same reflector takes K from its
         // own lattice (S and s), and NA from R0 and that K.
         if ( zero === null && reflector.zeroOrder && reflector.R0 > 0 && tied === reflector )
            zero = MLRGeometryFromPixel( { R0: reflector.R0, s, S: L.S, epsilon } );
      }
   }
   return { zero, lattice };
}

#endif   // __MLRForwardModel_js

// ----------------------------------------------------------------------------
// EOF MLRForwardModel.js - Released 2027-01-01
