// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRNumerics.js - Released 2026-12-29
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
 * Numerical building blocks of the algorithm core: robust statistics,
 * weighted linear least squares, non-negative least squares, golden-section
 * search, Nelder-Mead and a seeded pseudo-random generator.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR, no Date,
 * no Math.random. Every function is deterministic. Inputs are array-likes of
 * finite numbers (Array or any typed array); results are Float64Array.
 * Matrices are dense, row-major Float64Array of m*m elements. A design matrix
 * is given as an array of m columns, each an array-like of n samples.
 */

#ifndef __MLRNumerics_js
#define __MLRNumerics_js

/*
 * Tukey biweight tuning constant, in units of the scale estimate.
 */
#define MLR_BIWEIGHT_C           4.685

/*
 * MAD to standard deviation for a normal distribution: 1/Phi^-1(3/4).
 */
#define MLR_MAD_TO_SIGMA         1.4826

/*
 * (sqrt(5) - 1)/2.
 */
#define MLR_INV_GOLDEN_RATIO     0.6180339887498949

/*
 * 2^-32: maps a 32-bit unsigned integer to [0,1).
 */
#define MLR_UINT32_TO_UNIT       2.3283064365386963e-10

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

/*
 * Returns options[name] when it is defined, otherwise value.
 */
function MLROption( options, name, value )
{
   return (options !== undefined && options !== null && options[name] !== undefined) ? options[name] : value;
}

// ----------------------------------------------------------------------------
// Heartbeat (M10)
// ----------------------------------------------------------------------------

/*
 * Long core loops call MLRHeartbeat( label ) often (every few milliseconds
 * of work, never per pixel). It calls the hook the platform installed with
 * MLRSetHeartbeat(), or does nothing. The dialog's hook shows progress,
 * keeps the window responsive and may throw an MLRCancelError to stop the
 * run (the role of a StatusMonitor in a PCL module). The hook never changes
 * a result: the core computes the same numbers with or without it.
 *
 * label: what the run is doing ("scan", "refine", ...) or undefined.
 */
var s_MLRHeartbeat = null;

/*
 * A loop over every sample of a full-resolution channel calls the heartbeat
 * once per chunk of this many samples (a few milliseconds of work).
 */
#define MLR_HEARTBEAT_CHUNK      1048576

/*
 * Installs fn( label ) as the heartbeat hook (null: none). Returns the hook
 * it replaced, so that a caller can restore it.
 */
function MLRSetHeartbeat( fn )
{
   const previous = s_MLRHeartbeat;
   s_MLRHeartbeat = (typeof fn === "function") ? fn : null;
   return previous;
}

function MLRHeartbeat( label )
{
   if ( s_MLRHeartbeat !== null )
      s_MLRHeartbeat( label );
}

/*
 * The error a heartbeat hook throws to cancel a run. A core catch block
 * passes it on with MLRRethrowCancel( x ) before any fallback.
 */
function MLRCancelError( text )
{
   const e = new Error( text || "MLR: cancelled" );
   e.mlrCancel = true;
   return e;
}

function MLRIsCancel( x )
{
   return x !== null && x !== undefined && x.mlrCancel === true;
}

function MLRRethrowCancel( x )
{
   if ( MLRIsCancel( x ) )
      throw x;
}

/*
 * Copies an array-like of numbers into a new Float64Array.
 */
function MLRToFloat64( x )
{
   const n = x.length;
   const a = new Float64Array( n );
   for ( let i = 0; i < n; ++i )
      a[i] = x[i];
   return a;
}

// ----------------------------------------------------------------------------
// Robust statistics
// ----------------------------------------------------------------------------

/*
 * Rearranges the Float64Array a so that a[k] holds the value it would have
 * after an ascending sort, with no larger value before it and no smaller value
 * after it. Returns a[k]. Partition-based selection (Hoare scheme with a
 * median-of-three pivot), O(n) on average.
 */
function MLRSelectInPlace( a, k )
{
   let lo = 0;
   let hi = a.length - 1;
   while ( hi > lo )
   {
      const mid = (lo + hi) >>> 1;
      let t;
      if ( a[mid] < a[lo] )
      {
         t = a[mid]; a[mid] = a[lo]; a[lo] = t;
      }
      if ( a[hi] < a[lo] )
      {
         t = a[hi]; a[hi] = a[lo]; a[lo] = t;
      }
      if ( a[hi] < a[mid] )
      {
         t = a[hi]; a[hi] = a[mid]; a[mid] = t;
      }
      const pivot = a[mid];
      let i = lo;
      let j = hi;
      while ( i <= j )
      {
         while ( a[i] < pivot )
            ++i;
         while ( a[j] > pivot )
            --j;
         if ( i <= j )
         {
            t = a[i]; a[i] = a[j]; a[j] = t;
            ++i;
            --j;
         }
      }
      if ( k <= j )
         hi = j;
      else if ( k >= i )
         lo = i;
      else
         break; // j < k < i: a[k] equals the pivot and is in place
   }
   return a[k];
}

/*
 * Median of the Float64Array a, which is reordered. The mean of the two
 * central values for an even count.
 */
function MLRMedianInPlace( a )
{
   const n = a.length;
   if ( n === 0 )
      throw new Error( "MLRMedian(): empty sample" );
   const h = n >>> 1;
   const upper = MLRSelectInPlace( a, h );
   if ( n & 1 )
      return upper;
   // a[0..h-1] are all <= upper; the lower central value is their maximum.
   let lower = a[0];
   for ( let i = 1; i < h; ++i )
      if ( a[i] > lower )
         lower = a[i];
   return (lower + upper)/2;
}

/*
 * Median of an array-like. The input is not modified.
 */
function MLRMedian( x )
{
   return MLRMedianInPlace( MLRToFloat64( x ) );
}

/*
 * Median absolute deviation about center (default: the median). Unscaled;
 * multiply by MLR_MAD_TO_SIGMA, or call MLRMADSigma(), for a normal sigma.
 */
function MLRMAD( x, center )
{
   const n = x.length;
   if ( n === 0 )
      throw new Error( "MLRMAD(): empty sample" );
   if ( center === undefined || center === null )
      center = MLRMedian( x );
   const d = new Float64Array( n );
   for ( let i = 0; i < n; ++i )
      d[i] = Math.abs( x[i] - center );
   return MLRMedianInPlace( d );
}

/*
 * 1.4826 x MAD about the median: a robust estimate of a normal sigma.
 */
function MLRMADSigma( x )
{
   return MLR_MAD_TO_SIGMA*MLRMAD( x );
}

/*
 * Tukey biweight weights w = (1 - u^2)^2 for |u| < 1, else 0, with
 * u = r/(c*scale). With scale <= 0, zero residuals get weight 1 and the rest
 * weight 0. Writes into out (a Float64Array of the same length) if given.
 */
function MLRBiweightWeights( residuals, scale, c, out )
{
   if ( c === undefined || c === null )
      c = MLR_BIWEIGHT_C;
   const n = residuals.length;
   if ( out === undefined || out === null )
      out = new Float64Array( n );
   const cs = c*scale;
   for ( let i = 0; i < n; ++i )
   {
      if ( cs > 0 )
      {
         const u = residuals[i]/cs;
         const a = 1 - u*u;
         out[i] = (a > 0) ? a*a : 0;
      }
      else
         out[i] = (residuals[i] === 0) ? 1 : 0;
   }
   return out;
}

/*
 * Tukey biweight location: iteratively reweighted mean with the biweight
 * weights, starting at the median, scale fixed at 1.4826 x MAD.
 *
 * options: c (4.685), maxIterations (50), tolerance (1e-12, relative to the
 * scale). Returns the median when the MAD is zero.
 */
function MLRBiweightLocation( x, options )
{
   const c = MLROption( options, "c", MLR_BIWEIGHT_C );
   const maxIterations = MLROption( options, "maxIterations", 50 );
   const tolerance = MLROption( options, "tolerance", 1e-12 );
   const n = x.length;
   if ( n === 0 )
      throw new Error( "MLRBiweightLocation(): empty sample" );
   let M = MLRMedian( x );
   const S = MLR_MAD_TO_SIGMA*MLRMAD( x, M );
   if ( !(S > 0) )
      return M;
   const cs = c*S;
   for ( let it = 0; it < maxIterations; ++it )
   {
      let sw = 0;
      let swd = 0;
      for ( let i = 0; i < n; ++i )
      {
         const d = x[i] - M;
         const u = d/cs;
         const a = 1 - u*u;
         if ( a > 0 )
         {
            const w = a*a;
            sw += w;
            swd += w*d;
         }
      }
      if ( !(sw > 0) )
         break;
      const delta = swd/sw;
      M += delta;
      if ( Math.abs( delta ) <= tolerance*S )
         break;
   }
   return M;
}

/*
 * Cache of MLRBiweightScaleNormalizer() values, keyed by c.
 */
var s_MLRBiweightNormalizers = {};

/*
 * Asymptotic value of the raw biweight scale (below) for a standard normal
 * sample with the scale taken as exactly 1:
 *
 *    sqrt( p E[x^2 (1-u^2)^4] )/E[(1-u^2)(1-5u^2)],  u = x/c, |x| < c,
 *
 * where p = P(|x| < c). Composite Simpson rule, 4096 intervals. About
 * 1.025978 for c = 4.685.
 */
function MLRBiweightScaleNormalizer( c )
{
   if ( c === undefined || c === null )
      c = MLR_BIWEIGHT_C;
   const key = String( c );
   if ( s_MLRBiweightNormalizers[key] !== undefined )
      return s_MLRBiweightNormalizers[key];
   const intervals = 4096;
   const h = c/intervals;
   let num = 0;
   let den = 0;
   let p = 0;
   for ( let i = 0; i <= intervals; ++i )
   {
      const x = i*h;
      const u = x/c;
      const a = 1 - u*u;
      const phi = Math.exp( -x*x/2 )/Math.sqrt( 2*Math.PI );
      const s = (i === 0 || i === intervals) ? 1 : ((i & 1) ? 4 : 2);
      num += s*x*x*a*a*a*a*phi;
      den += s*a*(1 - 5*u*u)*phi;
      p += s*phi;
   }
   // All integrands are even: the integrals over [-c, c] are twice those
   // over [0, c].
   num *= 2*h/3;
   den *= 2*h/3;
   p *= 2*h/3;
   const value = Math.sqrt( p*num )/den;
   s_MLRBiweightNormalizers[key] = value;
   return value;
}

/*
 * Tukey biweight scale (biweight midvariance) about location (default: the
 * biweight location), with u = (x - location)/(c x 1.4826 x MAD), MAD about
 * the median:
 *
 *    s = sqrt( n' Sum (x-M)^2 (1-u^2)^4 ) / | Sum (1-u^2)(1-5u^2) |
 *
 * with the sums and n' over the points with |u| < 1 (the modified sample
 * size, so rejected outliers do not inflate the result), divided by
 * MLRBiweightScaleNormalizer( c ) so that it estimates sigma for normal data.
 * options: c (4.685), and those of MLRBiweightLocation(). Returns 0 when the
 * MAD is zero.
 */
function MLRBiweightScale( x, location, options )
{
   const c = MLROption( options, "c", MLR_BIWEIGHT_C );
   const n = x.length;
   if ( n === 0 )
      throw new Error( "MLRBiweightScale(): empty sample" );
   if ( location === undefined || location === null )
      location = MLRBiweightLocation( x, options );
   const S = MLR_MAD_TO_SIGMA*MLRMAD( x );
   if ( !(S > 0) )
      return 0;
   const cs = c*S;
   let num = 0;
   let den = 0;
   let count = 0;
   for ( let i = 0; i < n; ++i )
   {
      const d = x[i] - location;
      const u = d/cs;
      const u2 = u*u;
      if ( u2 < 1 )
      {
         const a = 1 - u2;
         num += d*d*a*a*a*a;
         den += a*(1 - 5*u2);
         ++count;
      }
   }
   if ( den === 0 )
      return 0;
   return Math.sqrt( count*num )/Math.abs( den )/MLRBiweightScaleNormalizer( c );
}

/*
 * Sum w x / Sum w. NaN when the weights sum to zero.
 */
function MLRWeightedMean( x, w )
{
   const n = x.length;
   if ( w.length !== n )
      throw new Error( "MLRWeightedMean(): " + n + " values but " + w.length + " weights" );
   let sw = 0;
   let swx = 0;
   for ( let i = 0; i < n; ++i )
   {
      sw += w[i];
      swx += w[i]*x[i];
   }
   return (sw !== 0) ? swx/sw : NaN;
}

// ----------------------------------------------------------------------------
// Linear algebra and weighted linear least squares
// ----------------------------------------------------------------------------

/*
 * Normal equations of the weighted problem min Sum_i w_i (y_i - Sum_j A_ij x_j)^2.
 * columns: m array-likes of n samples; w: n weights, or null for all ones.
 * Returns { N: A'WA (m*m), b: A'Wy (m), m, n, yWy }.
 */
function MLRNormalEquations( columns, y, w )
{
   const m = columns.length;
   const n = y.length;
   const hasW = w !== undefined && w !== null;
   if ( hasW && w.length !== n )
      throw new Error( "MLRNormalEquations(): " + n + " samples but " + w.length + " weights" );
   for ( let j = 0; j < m; ++j )
      if ( columns[j].length !== n )
         throw new Error( "MLRNormalEquations(): column " + j + " has " + columns[j].length + " samples, expected " + n );

   const N = new Float64Array( m*m );
   const b = new Float64Array( m );
   const wa = new Float64Array( n );
   for ( let j = 0; j < m; ++j )
   {
      MLRHeartbeat();
      const aj = columns[j];
      for ( let i = 0; i < n; ++i )
         wa[i] = hasW ? w[i]*aj[i] : aj[i];
      for ( let k = 0; k <= j; ++k )
      {
         const ak = columns[k];
         let s = 0;
         for ( let i = 0; i < n; ++i )
            s += wa[i]*ak[i];
         N[j*m + k] = s;
         N[k*m + j] = s;
      }
      let s = 0;
      for ( let i = 0; i < n; ++i )
         s += wa[i]*y[i];
      b[j] = s;
   }
   let yWy = 0;
   for ( let i = 0; i < n; ++i )
      yWy += (hasW ? w[i] : 1)*y[i]*y[i];
   return { N, b, m, n, yWy };
}

/*
 * Adds lambda = ridge x trace( N )/m to the diagonal of N, in place, and
 * returns lambda. ridge is relative, as in design section 7.6 (1e-4 there).
 */
function MLRAddRidge( N, m, ridge )
{
   if ( !(ridge > 0) || m === 0 )
      return 0;
   let trace = 0;
   for ( let j = 0; j < m; ++j )
      trace += N[j*m + j];
   const lambda = ridge*trace/m;
   for ( let j = 0; j < m; ++j )
      N[j*m + j] += lambda;
   return lambda;
}

/*
 * Cholesky factor L (lower triangular, row-major m*m, A = L L') of the
 * symmetric matrix A. Returns null when A is not numerically positive
 * definite (a pivot at or below 4 m eps times its diagonal element).
 */
function MLRCholesky( A, m )
{
   const L = new Float64Array( m*m );
   for ( let j = 0; j < m; ++j )
   {
      MLRHeartbeat();
      let d = A[j*m + j];
      for ( let k = 0; k < j; ++k )
         d -= L[j*m + k]*L[j*m + k];
      if ( !(d > 4*m*Number.EPSILON*Math.abs( A[j*m + j] )) || !(d > 0) )
         return null;
      const ljj = Math.sqrt( d );
      L[j*m + j] = ljj;
      for ( let i = j + 1; i < m; ++i )
      {
         let s = A[i*m + j];
         for ( let k = 0; k < j; ++k )
            s -= L[i*m + k]*L[j*m + k];
         L[i*m + j] = s/ljj;
      }
   }
   return L;
}

/*
 * Solves L L' x = b for x, given the Cholesky factor L.
 */
function MLRCholeskySolve( L, m, b )
{
   const x = new Float64Array( m );
   for ( let i = 0; i < m; ++i )
   {
      let s = b[i];
      for ( let k = 0; k < i; ++k )
         s -= L[i*m + k]*x[k];
      x[i] = s/L[i*m + i];
   }
   for ( let i = m - 1; i >= 0; --i )
   {
      let s = x[i];
      for ( let k = i + 1; k < m; ++k )
         s -= L[k*m + i]*x[k];
      x[i] = s/L[i*m + i];
   }
   return x;
}

/*
 * Inverse of L L', row-major m*m.
 */
function MLRCholeskyInverse( L, m )
{
   const inverse = new Float64Array( m*m );
   const e = new Float64Array( m );
   for ( let k = 0; k < m; ++k )
   {
      e.fill( 0 );
      e[k] = 1;
      const col = MLRCholeskySolve( L, m, e );
      for ( let i = 0; i < m; ++i )
         inverse[i*m + k] = col[i];
   }
   return inverse;
}

/*
 * Weighted residual sum of squares Sum w (y - A x)^2.
 */
function MLRWeightedRSS( columns, y, w, x )
{
   const n = y.length;
   const m = columns.length;
   const hasW = w !== undefined && w !== null;
   let rss = 0;
   for ( let i = 0; i < n; ++i )
   {
      let r = y[i];
      for ( let j = 0; j < m; ++j )
         r -= columns[j][i]*x[j];
      rss += (hasW ? w[i] : 1)*r*r;
   }
   return rss;
}

/*
 * Weighted linear least squares by the normal equations and Cholesky:
 *
 *    min Sum_i w_i (y_i - Sum_j A_ij x_j)^2 + lambda |x|^2
 *
 * columns: m array-likes of n samples; w: n weights or null.
 * options: ridge (relative, 0; lambda = ridge x trace( A'WA )/m),
 *          inverse (false; also return (A'WA + lambda I)^-1).
 * Returns { x, rss, lambda, inverse }. Throws when the (ridged) normal matrix
 * is not positive definite.
 */
function MLRSolveWeightedLeastSquares( columns, y, w, options )
{
   const ne = MLRNormalEquations( columns, y, w );
   const lambda = MLRAddRidge( ne.N, ne.m, MLROption( options, "ridge", 0 ) );
   const L = MLRCholesky( ne.N, ne.m );
   if ( L === null )
      throw new Error( "MLRSolveWeightedLeastSquares(): the normal matrix is not positive definite " +
                       "(rank-deficient design; use a ridge)" );
   const x = MLRCholeskySolve( L, ne.m, ne.b );
   return {
      x,
      rss: MLRWeightedRSS( columns, y, w, x ),
      lambda,
      inverse: MLROption( options, "inverse", false ) ? MLRCholeskyInverse( L, ne.m ) : null
   };
}

// ----------------------------------------------------------------------------
// Non-negative least squares
// ----------------------------------------------------------------------------

/*
 * Solves N_PP z_P = b_P on the passive set P, z = 0 elsewhere. Returns false
 * when the submatrix is not positive definite.
 */
function MLRSolvePassiveSubset( N, b, m, passive, z )
{
   const index = [];
   for ( let j = 0; j < m; ++j )
      if ( passive[j] )
         index.push( j );
   const k = index.length;
   const S = new Float64Array( k*k );
   const r = new Float64Array( k );
   for ( let p = 0; p < k; ++p )
   {
      r[p] = b[index[p]];
      for ( let q = 0; q < k; ++q )
         S[p*k + q] = N[index[p]*m + index[q]];
   }
   const L = MLRCholesky( S, k );
   if ( L === null )
      return false;
   const s = MLRCholeskySolve( L, k, r );
   z.fill( 0 );
   for ( let p = 0; p < k; ++p )
      z[index[p]] = s[p];
   return true;
}

/*
 * Lawson-Hanson active-set NNLS on the normal equations:
 *
 *    min 1/2 x'Nx - b'x  subject to  x >= 0     (N = A'WA, b = A'Wy)
 *
 * options: tolerance on the gradient b - Nx (default 1e-12 x max|b|),
 *          maxIterations (default 30m + 30, counting all passive-set changes).
 * A variable whose subproblem is numerically singular is left at zero.
 * Returns { x, passive (Uint8Array), iterations, converged }.
 */
function MLRSolveNNLSNormal( N, b, m, options )
{
   let tolerance = MLROption( options, "tolerance", -1 );
   if ( tolerance < 0 )
   {
      let bmax = 0;
      for ( let j = 0; j < m; ++j )
         bmax = Math.max( bmax, Math.abs( b[j] ) );
      tolerance = 1e-12*bmax;
   }
   const maxIterations = MLROption( options, "maxIterations", 30*m + 30 );

   const x = new Float64Array( m );
   const z = new Float64Array( m );
   const gradient = MLRToFloat64( b );
   const passive = new Uint8Array( m );
   const excluded = new Uint8Array( m );
   let iterations = 0;
   let converged = false;

   for ( ;; )
   {
      // the most promising variable outside the passive set
      let jmax = -1;
      let gmax = tolerance;
      for ( let j = 0; j < m; ++j )
         if ( !passive[j] && !excluded[j] && gradient[j] > gmax )
         {
            gmax = gradient[j];
            jmax = j;
         }
      if ( jmax < 0 )
      {
         converged = true;
         break;
      }
      if ( ++iterations > maxIterations )
         break;
      passive[jmax] = 1;

      for ( let first = true; ; first = false )
      {
         if ( !MLRSolvePassiveSubset( N, b, m, passive, z ) || (first && !(z[jmax] > 0)) )
         {
            // singular, or no descent through jmax: rounding. Leave it at zero.
            passive[jmax] = 0;
            excluded[jmax] = 1;
            break;
         }
         let feasible = true;
         for ( let j = 0; j < m; ++j )
            if ( passive[j] && !(z[j] > 0) )
            {
               feasible = false;
               break;
            }
         if ( feasible )
         {
            for ( let j = 0; j < m; ++j )
               x[j] = passive[j] ? z[j] : 0;
            break;
         }
         // step from x towards z until the first passive variable reaches zero
         let alpha = 1;
         let kmin = -1;
         for ( let j = 0; j < m; ++j )
            if ( passive[j] && !(z[j] > 0) )
            {
               const t = x[j]/(x[j] - z[j]);
               if ( t < alpha || kmin < 0 )
               {
                  alpha = t;
                  kmin = j;
               }
            }
         for ( let j = 0; j < m; ++j )
            if ( passive[j] )
               x[j] += alpha*(z[j] - x[j]);
         for ( let j = 0; j < m; ++j )
            if ( passive[j] && (j === kmin || !(x[j] > 0)) )
            {
               passive[j] = 0;
               x[j] = 0;
            }
         if ( ++iterations > maxIterations )
            break;
      }
      if ( iterations > maxIterations )
         break;

      for ( let j = 0; j < m; ++j )
      {
         let s = b[j];
         for ( let k = 0; k < m; ++k )
            s -= N[j*m + k]*x[k];
         gradient[j] = s;
      }
   }

   return { x, passive, iterations, converged };
}

/*
 * Weighted non-negative least squares:
 *
 *    min Sum_i w_i (y_i - Sum_j A_ij x_j)^2 + lambda |x|^2  subject to  x >= 0
 *
 * by Lawson-Hanson on the normal equations. options: ridge (relative, 0) and
 * those of MLRSolveNNLSNormal(). Returns { x, rss, lambda, passive,
 * iterations, converged }.
 */
function MLRSolveNNLS( columns, y, w, options )
{
   const ne = MLRNormalEquations( columns, y, w );
   const lambda = MLRAddRidge( ne.N, ne.m, MLROption( options, "ridge", 0 ) );
   const r = MLRSolveNNLSNormal( ne.N, ne.b, ne.m, options );
   return {
      x: r.x,
      rss: MLRWeightedRSS( columns, y, w, r.x ),
      lambda,
      passive: r.passive,
      iterations: r.iterations,
      converged: r.converged
   };
}

// ----------------------------------------------------------------------------
// One-dimensional minimisation
// ----------------------------------------------------------------------------

/*
 * Golden-section search for a minimum of f on [a, b] (f unimodal there).
 * options: tolerance (final bracket width, default 1e-9 x (b - a)),
 *          maxIterations (200).
 * Returns { x, fx, evaluations, iterations }.
 */
function MLRGoldenSectionMinimize( f, a, b, options )
{
   if ( b < a )
   {
      const t = a;
      a = b;
      b = t;
   }
   const tolerance = MLROption( options, "tolerance", 1e-9*(b - a) );
   const maxIterations = MLROption( options, "maxIterations", 200 );
   const g = MLR_INV_GOLDEN_RATIO;
   let c = b - g*(b - a);
   let d = a + g*(b - a);
   let fc = f( c );
   let fd = f( d );
   let evaluations = 2;
   let iterations = 0;
   while ( b - a > tolerance && iterations < maxIterations )
   {
      MLRHeartbeat();
      if ( fc <= fd )
      {
         b = d;
         d = c;
         fd = fc;
         c = b - g*(b - a);
         fc = f( c );
      }
      else
      {
         a = c;
         c = d;
         fc = fd;
         d = a + g*(b - a);
         fd = f( d );
      }
      ++evaluations;
      ++iterations;
   }
   return (fc <= fd) ? { x: c, fx: fc, evaluations, iterations } : { x: d, fx: fd, evaluations, iterations };
}

// ----------------------------------------------------------------------------
// Nelder-Mead simplex
// ----------------------------------------------------------------------------

/*
 * Nelder-Mead minimisation of f( x ) from x0, with the standard coefficients
 * (reflection 1, expansion 2, contraction 1/2, shrink 1/2). f receives a
 * fresh Float64Array; a NaN result counts as +Infinity.
 *
 * options: step (number or array; default 5 % of |x0_i|, or 0.00025 when
 *          x0_i is 0), maxEvaluations (200 n, never exceeded),
 *          fTolerance (1e-10) and xTolerance (1e-10): converged when every
 *          vertex is within both of the best one.
 * Returns { x, fx, evaluations, iterations, converged }.
 */
function MLRNelderMeadMinimize( f, x0, options )
{
   const n = x0.length;
   const maxEvaluations = MLROption( options, "maxEvaluations", 200*n );
   const fTolerance = MLROption( options, "fTolerance", 1e-10 );
   const xTolerance = MLROption( options, "xTolerance", 1e-10 );
   const step = MLROption( options, "step", null );

   let evaluations = 0;
   function Evaluate( p )
   {
      ++evaluations;
      const v = f( Float64Array.from( p ) );
      return (v === v) ? v : Infinity;
   }

   if ( n === 0 )
      throw new Error( "MLRNelderMeadMinimize(): empty starting point" );
   if ( maxEvaluations < n + 1 )
      throw new Error( "MLRNelderMeadMinimize(): maxEvaluations must be at least n + 1" );

   const vertices = [];
   const values = new Float64Array( n + 1 );
   for ( let k = 0; k <= n; ++k )
   {
      const v = MLRToFloat64( x0 );
      if ( k > 0 )
      {
         const i = k - 1;
         let h;
         if ( step === null )
            h = (x0[i] !== 0) ? 0.05*Math.abs( x0[i] ) : 0.00025;
         else
            h = (typeof step === "number") ? step : step[i];
         v[i] += h;
      }
      vertices.push( v );
      values[k] = Evaluate( v );
   }

   const order = new Int32Array( n + 1 );
   const centroid = new Float64Array( n );
   const xr = new Float64Array( n );
   const xe = new Float64Array( n );
   const xc = new Float64Array( n );
   let iterations = 0;
   let converged = false;

   function Sort()
   {
      const idx = Array.from( { length: n + 1 }, ( _, k ) => k );
      idx.sort( ( p, q ) => (values[p] - values[q]) || (p - q) );
      for ( let k = 0; k <= n; ++k )
         order[k] = idx[k];
   }

   function Replace( k, p, fp )
   {
      vertices[k].set( p );
      values[k] = fp;
   }

   for ( ;; )
   {
      MLRHeartbeat();
      Sort();
      const best = order[0];
      const worst = order[n];
      const second = order[n - 1];

      let fSpread = 0;
      let xSpread = 0;
      for ( let k = 1; k <= n; ++k )
      {
         const v = order[k];
         fSpread = Math.max( fSpread, Math.abs( values[v] - values[best] ) );
         for ( let i = 0; i < n; ++i )
            xSpread = Math.max( xSpread, Math.abs( vertices[v][i] - vertices[best][i] ) );
      }
      if ( fSpread <= fTolerance && xSpread <= xTolerance )
      {
         converged = true;
         break;
      }
      if ( evaluations >= maxEvaluations )
         break;
      ++iterations;

      centroid.fill( 0 );
      for ( let k = 0; k < n; ++k )
         for ( let i = 0; i < n; ++i )
            centroid[i] += vertices[order[k]][i];
      for ( let i = 0; i < n; ++i )
         centroid[i] /= n;

      const w = vertices[worst];
      for ( let i = 0; i < n; ++i )
         xr[i] = centroid[i] + (centroid[i] - w[i]);
      const fr = Evaluate( xr );

      if ( fr < values[best] )
      {
         if ( evaluations < maxEvaluations )
         {
            for ( let i = 0; i < n; ++i )
               xe[i] = centroid[i] + 2*(centroid[i] - w[i]);
            const fe = Evaluate( xe );
            if ( fe < fr )
               Replace( worst, xe, fe );
            else
               Replace( worst, xr, fr );
         }
         else
            Replace( worst, xr, fr );
         continue;
      }
      if ( fr < values[second] )
      {
         Replace( worst, xr, fr );
         continue;
      }
      if ( evaluations >= maxEvaluations )
         break;

      let fcont;
      let accept;
      if ( fr < values[worst] )
      {
         // outside contraction
         for ( let i = 0; i < n; ++i )
            xc[i] = centroid[i] + 0.5*(xr[i] - centroid[i]);
         fcont = Evaluate( xc );
         accept = fcont <= fr;
      }
      else
      {
         // inside contraction
         for ( let i = 0; i < n; ++i )
            xc[i] = centroid[i] + 0.5*(w[i] - centroid[i]);
         fcont = Evaluate( xc );
         accept = fcont < values[worst];
      }
      if ( accept )
      {
         Replace( worst, xc, fcont );
         continue;
      }

      // shrink towards the best vertex, only if the budget allows all n evaluations
      if ( evaluations + n > maxEvaluations )
         break;
      const xb = vertices[best];
      for ( let k = 1; k <= n; ++k )
      {
         const v = vertices[order[k]];
         for ( let i = 0; i < n; ++i )
            v[i] = xb[i] + 0.5*(v[i] - xb[i]);
         values[order[k]] = Evaluate( v );
      }
   }

   Sort();
   return {
      x: MLRToFloat64( vertices[order[0]] ),
      fx: values[order[0]],
      evaluations,
      iterations,
      converged
   };
}

// ----------------------------------------------------------------------------
// Fresnel integrals (M10f, design 7.24)
// ----------------------------------------------------------------------------

#define MLR_FRESNEL_SERIES_MAX   3.5     // |x| up to this: the power series; beyond: the asymptotic form

/*
 * The Fresnel integrals C( x ) and S( x ), the integrals from 0 to x of
 * cos( pi v^2/2 ) and sin( pi v^2/2 ): { c, s }, to 1e-6 for any x. Up to
 * |x| = 3.5 their power series (the largest term is about 2e7, so the
 * rounding stays near 1e-9); beyond, the asymptotic forms of the auxiliary
 * functions f and g, summed while their terms fall (the smallest is below
 * 1e-9 there). Both are odd in x.
 */
function MLRFresnelCS( x )
{
   const ax = Math.abs( x );
   const sign = (x < 0) ? -1 : 1;
   if ( ax === 0 )
      return { c: 0, s: 0 };
   if ( ax <= MLR_FRESNEL_SERIES_MAX )
   {
      // C = sum (-1)^k (pi/2)^(2k) x^(4k+1) / ((2k)! (4k+1)),
      // S = sum (-1)^k (pi/2)^(2k+1) x^(4k+3) / ((2k+1)! (4k+3))
      const z = Math.PI/2*ax*ax;
      let term = ax;               // (pi/2 x^2)^j x / j!, j = 0, 1, 2, ...
      let c = 0;
      let s = 0;
      for ( let j = 0; j < 200; ++j )
      {
         const part = term/(2*j + 1);
         switch ( j & 3 )
         {
         case 0: c += part; break;
         case 1: s += part; break;
         case 2: c -= part; break;
         default: s -= part; break;
         }
         term *= z/(j + 1);
         if ( j > 2*z && term < 1e-17 )
            break;
      }
      return { c: sign*c, s: sign*s };
   }
   // C = 1/2 + f sin( pi x^2/2 ) - g cos( pi x^2/2 ),
   // S = 1/2 - f cos( pi x^2/2 ) - g sin( pi x^2/2 ),
   // f ~ 1/(pi x) sum (-1)^k (4k-1)!! / (pi x^2)^(2k),
   // g ~ 1/(pi^2 x^3) sum (-1)^k (4k+1)!! / (pi x^2)^(2k)
   const w = Math.PI*ax*ax;
   const w2 = w*w;
   let f = 0;
   let g = 0;
   let tf = 1;
   let tg = 1;
   for ( let k = 0; k < 40; ++k )
   {
      f += tf;
      g += tg;
      const nf = -tf*(4*k + 1)*(4*k + 3)/w2;
      const ng = -tg*(4*k + 3)*(4*k + 5)/w2;
      if ( Math.abs( nf ) >= Math.abs( tf ) || Math.abs( nf ) < 1e-16 )
         break;
      tf = nf;
      tg = ng;
   }
   f /= Math.PI*ax;
   g /= Math.PI*Math.PI*ax*ax*ax;
   const p = Math.PI/2*ax*ax;
   const sp = Math.sin( p );
   const cp = Math.cos( p );
   return { c: sign*(0.5 + f*sp - g*cp), s: sign*(0.5 - f*cp - g*sp) };
}

// ----------------------------------------------------------------------------
// Seeded pseudo-random generator
// ----------------------------------------------------------------------------

/*
 * 32-bit left rotation.
 */
function MLRRotl32( x, k )
{
   return ((x << k) | (x >>> (32 - k))) >>> 0;
}

/*
 * xoshiro128** (Blackman and Vigna), 128-bit state, period 2^128 - 1.
 *
 *    new MLRRandom( seed )     seed: an integer, expanded to the state with a
 *                              SplitMix32-style mixer (default 0)
 *    new MLRRandom( [ s0, s1, s2, s3 ] )   explicit state (not all zero)
 *
 *    nextUint32()       integer in [0, 2^32)
 *    uniform( a, b )    real in [a, b), default [0, 1); 32-bit resolution
 *    gaussian( mean, sigma )   normal deviate, default N(0, 1); Box-Muller,
 *                              each pair of uniforms gives two deviates
 */
var MLRRandom = class
{
   constructor( seed )
   {
      this.state = new Uint32Array( 4 );
      this.spare = 0;
      this.hasSpare = false;
      if ( seed !== undefined && seed !== null && typeof seed === "object" )
      {
         if ( seed.length !== 4 )
            throw new Error( "MLRRandom: an explicit state needs four 32-bit words" );
         for ( let i = 0; i < 4; ++i )
            this.state[i] = seed[i] >>> 0;
      }
      else
      {
         let s = ((seed === undefined || seed === null) ? 0 : seed) >>> 0;
         for ( let i = 0; i < 4; ++i )
         {
            s = (s + 0x9E3779B9) >>> 0;
            let z = s;
            z = Math.imul( z ^ (z >>> 16), 0x85EBCA6B );
            z = Math.imul( z ^ (z >>> 13), 0xC2B2AE35 );
            this.state[i] = (z ^ (z >>> 16)) >>> 0;
         }
      }
      if ( (this.state[0] | this.state[1] | this.state[2] | this.state[3]) === 0 )
         throw new Error( "MLRRandom: the state must not be all zero" );
   }

   nextUint32()
   {
      const s = this.state;
      const result = Math.imul( MLRRotl32( Math.imul( s[1], 5 ) >>> 0, 7 ), 9 ) >>> 0;
      const t = s[1] << 9;
      s[2] ^= s[0];
      s[3] ^= s[1];
      s[1] ^= s[2];
      s[0] ^= s[3];
      s[2] ^= t;
      s[3] = MLRRotl32( s[3], 11 );
      return result;
   }

   uniform( a, b )
   {
      const u = this.nextUint32()*MLR_UINT32_TO_UNIT;
      if ( a === undefined )
         return u;
      return a + (b - a)*u;
   }

   gaussian( mean, sigma )
   {
      let z;
      if ( this.hasSpare )
      {
         this.hasSpare = false;
         z = this.spare;
      }
      else
      {
         const u1 = 1 - this.uniform(); // (0, 1]
         const u2 = this.uniform();
         const r = Math.sqrt( -2*Math.log( u1 ) );
         const theta = 2*Math.PI*u2;
         z = r*Math.cos( theta );
         this.spare = r*Math.sin( theta );
         this.hasSpare = true;
      }
      if ( mean === undefined )
         return z;
      return mean + ((sigma === undefined) ? 1 : sigma)*z;
   }
};

#endif   // __MLRNumerics_js

// ----------------------------------------------------------------------------
// EOF MLRNumerics.js - Released 2026-12-29
