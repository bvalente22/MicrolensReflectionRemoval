// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRNumerics.test.js - Released 2026-11-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 0.0.1
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Closed-form tests of src/core/MLRNumerics.js (milestone M1).
 *
 * Reference computations here (brute-force NNLS, Gaussian elimination, the
 * BigInt xoshiro128**) are written independently of the core code.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near, ArrayNear, ArrayIdentical } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const N = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRNumerics.js" ) ).context;

// ----------------------------------------------------------------------------
// Independent reference helpers
// ----------------------------------------------------------------------------

/*
 * Solves the dense k x k system S z = r (row-major) by Gaussian elimination
 * with partial pivoting. Returns null when singular.
 */
function GaussSolve( S, r, k )
{
   const a = Array.from( { length: k }, ( _, i ) => Array.from( { length: k }, ( _, j ) => S[i*k + j] ).concat( [ r[i] ] ) );
   for ( let c = 0; c < k; ++c )
   {
      let p = c;
      for ( let i = c + 1; i < k; ++i )
         if ( Math.abs( a[i][c] ) > Math.abs( a[p][c] ) )
            p = i;
      if ( Math.abs( a[p][c] ) < 1e-300 )
         return null;
      [ a[c], a[p] ] = [ a[p], a[c] ];
      for ( let i = c + 1; i < k; ++i )
      {
         const f = a[i][c]/a[c][c];
         for ( let j = c; j <= k; ++j )
            a[i][j] -= f*a[c][j];
      }
   }
   const z = new Array( k ).fill( 0 );
   for ( let i = k - 1; i >= 0; --i )
   {
      let s = a[i][k];
      for ( let j = i + 1; j < k; ++j )
         s -= a[i][j]*z[j];
      z[i] = s/a[i][i];
   }
   return z;
}

function NormalMatrix( columns, y )
{
   const m = columns.length;
   const n = y.length;
   const NN = new Array( m*m ).fill( 0 );
   const b = new Array( m ).fill( 0 );
   for ( let j = 0; j < m; ++j )
   {
      for ( let k = 0; k < m; ++k )
         for ( let i = 0; i < n; ++i )
            NN[j*m + k] += columns[j][i]*columns[k][i];
      for ( let i = 0; i < n; ++i )
         b[j] += columns[j][i]*y[i];
   }
   return { NN, b };
}

function Objective( NN, b, x, m )
{
   let q = 0;
   let l = 0;
   for ( let j = 0; j < m; ++j )
   {
      l += b[j]*x[j];
      for ( let k = 0; k < m; ++k )
         q += x[j]*NN[j*m + k]*x[k];
   }
   return 0.5*q - l;
}

/*
 * Exact NNLS by enumeration of all 2^m supports: the minimiser of a strictly
 * convex quadratic over x >= 0 is the unconstrained minimiser on its support.
 */
function BruteForceNNLS( NN, b, m )
{
   let best = new Array( m ).fill( 0 );
   let bestValue = 0;
   for ( let mask = 1; mask < (1 << m); ++mask )
   {
      const index = [];
      for ( let j = 0; j < m; ++j )
         if ( mask & (1 << j) )
            index.push( j );
      const k = index.length;
      const S = [];
      const r = [];
      for ( let p = 0; p < k; ++p )
      {
         r.push( b[index[p]] );
         for ( let q = 0; q < k; ++q )
            S.push( NN[index[p]*m + index[q]] );
      }
      const z = GaussSolve( S, r, k );
      if ( z === null || z.some( v => v < 0 ) )
         continue;
      const x = new Array( m ).fill( 0 );
      index.forEach( ( j, p ) => { x[j] = z[p]; } );
      const value = Objective( NN, b, x, m );
      if ( value < bestValue )
      {
         bestValue = value;
         best = x;
      }
   }
   return { x: best, value: bestValue };
}

/*
 * xoshiro128** in BigInt arithmetic, straight from the published algorithm.
 */
function ReferenceXoshiro128ss( state )
{
   const s = state.map( v => BigInt( v ) );
   const M = 0xFFFFFFFFn;
   const rotl = ( x, k ) => ((x << BigInt( k )) | (x >> BigInt( 32 - k ))) & M;
   return () =>
   {
      const result = (rotl( (s[1]*5n) & M, 7 )*9n) & M;
      const t = (s[1] << 9n) & M;
      s[2] ^= s[0];
      s[3] ^= s[1];
      s[1] ^= s[2];
      s[0] ^= s[3];
      s[2] ^= t;
      s[3] = rotl( s[3], 11 );
      return Number( result );
   };
}

function Moments( values )
{
   const n = values.length;
   let mean = 0;
   for ( const v of values )
      mean += v;
   mean /= n;
   let m2 = 0;
   let m3 = 0;
   let m4 = 0;
   for ( const v of values )
   {
      const d = v - mean;
      m2 += d*d;
      m3 += d*d*d;
      m4 += d*d*d*d;
   }
   m2 /= n;
   m3 /= n;
   m4 /= n;
   return { mean, variance: m2, skewness: m3/Math.pow( m2, 1.5 ), kurtosis: m4/(m2*m2) };
}

function GaussianSample( seed, n, mean, sigma )
{
   const rng = new N.MLRRandom( seed );
   const x = new Float64Array( n );
   for ( let i = 0; i < n; ++i )
      x[i] = rng.gaussian( mean, sigma );
   return x;
}

// ----------------------------------------------------------------------------
// Robust statistics
// ----------------------------------------------------------------------------

Test( "median of odd and even counts, typed input, input untouched", () =>
{
   assert.equal( N.MLRMedian( [ 3, 1, 2 ] ), 2 );
   assert.equal( N.MLRMedian( [ 4, 1, 3, 2 ] ), 2.5 );
   assert.equal( N.MLRMedian( [ 7 ] ), 7 );
   assert.equal( N.MLRMedian( new Float32Array( [ 5, 5, 1, 9, 5, 2 ] ) ), 5 );
   const x = [ 9, -1, 4, 4, 0 ];
   assert.equal( N.MLRMedian( x ), 4 );
   assert.deepEqual( x, [ 9, -1, 4, 4, 0 ] );
   assert.throws( () => N.MLRMedian( [] ), /empty/ );
} );

Test( "selection and median agree with a full sort on random data with ties", () =>
{
   const rng = new N.MLRRandom( 11 );
   for ( let trial = 0; trial < 200; ++trial )
   {
      const n = 1 + (rng.nextUint32() % 40);
      const x = Array.from( { length: n }, () => Math.floor( rng.uniform( 0, 8 ) ) ); // many ties
      const sorted = x.slice().sort( ( a, b ) => a - b );
      const k = rng.nextUint32() % n;
      const a = Float64Array.from( x );
      assert.equal( N.MLRSelectInPlace( a, k ), sorted[k] );
      for ( let i = 0; i < n; ++i )
         assert.ok( i < k ? a[i] <= a[k] : (i > k ? a[i] >= a[k] : true), "partition order" );
      const h = n >>> 1;
      assert.equal( N.MLRMedian( x ), (n & 1) ? sorted[h] : (sorted[h - 1] + sorted[h])/2 );
   }
} );

Test( "MAD and its normal-sigma scaling", () =>
{
   // median 3; |x - 3| = 2 1 0 1 97 -> median 1
   assert.equal( N.MLRMAD( [ 1, 2, 3, 4, 100 ] ), 1 );
   assert.equal( N.MLRMAD( [ 1, 2, 3, 4, 100 ], 0 ), 3 );
   Near( N.MLRMADSigma( [ 1, 2, 3, 4, 100 ] ), 1.4826, 1e-15 );
   Near( N.MLRMADSigma( GaussianSample( 5, 100000, 10, 3 ) ), 3, 0.03 );
} );

Test( "biweight weights at known points", () =>
{
   const w = N.MLRBiweightWeights( [ 0, 0.5*4.685, -0.5*4.685, 4.685, 10 ], 1 );
   ArrayNear( w, [ 1, 0.5625, 0.5625, 0, 0 ], 1e-15 );
   ArrayNear( N.MLRBiweightWeights( [ 0, 1 ], 0 ), [ 1, 0 ], 0 );
   ArrayNear( N.MLRBiweightWeights( [ 1 ], 1, 2 ), [ 0.5625 ], 1e-15 );
} );

Test( "biweight location: exact on a symmetric sample with a rejected outlier", () =>
{
   // inliers symmetric about 5; the outlier lies far beyond c x 1.4826 x MAD
   Near( N.MLRBiweightLocation( [ 4, 5, 6, 4.5, 5.5, 1e6 ] ), 5, 1e-10 );
   assert.equal( N.MLRBiweightLocation( [ 2, 2, 2, 2, 9 ] ), 2, "zero MAD returns the median" );
} );

Test( "biweight location and scale on normal data, clean and with 10 % outliers", () =>
{
   const clean = GaussianSample( 21, 20000, 0, 2 );
   Near( N.MLRBiweightLocation( clean ), 0, 0.05 );
   Near( N.MLRBiweightScale( clean ), 2, 0.04 );

   const dirty = Float64Array.from( clean );
   for ( let i = 0; i < dirty.length; i += 10 )
      dirty[i] = 50 + (i % 7);
   Near( N.MLRBiweightLocation( dirty ), 0, 0.05 );
   Near( N.MLRBiweightScale( dirty ), 2, 0.06 );
   assert.equal( N.MLRBiweightScale( [ 3, 3, 3, 3 ] ), 0 );
} );

Test( "biweight scale normaliser matches an independent fine integration", () =>
{
   const c = 4.685;
   const phi = x => Math.exp( -x*x/2 )/Math.sqrt( 2*Math.PI );
   const steps = 200000;
   const h = 2*c/steps;
   let num = 0;
   let den = 0;
   let p = 0;
   for ( let i = 0; i < steps; ++i ) // midpoint rule over [-c, c]
   {
      const x = -c + (i + 0.5)*h;
      const u = x/c;
      const a = 1 - u*u;
      num += x*x*a*a*a*a*phi( x )*h;
      den += a*(1 - 5*u*u)*phi( x )*h;
      p += phi( x )*h;
   }
   Near( N.MLRBiweightScaleNormalizer( c ), Math.sqrt( p*num )/den, 1e-9 );
   Near( N.MLRBiweightScaleNormalizer(), 1.025978, 2e-6 );
} );

Test( "weighted mean", () =>
{
   assert.equal( N.MLRWeightedMean( [ 1, 2, 3 ], [ 1, 1, 2 ] ), 2.25 );
   assert.ok( Number.isNaN( N.MLRWeightedMean( [ 1, 2 ], [ 0, 0 ] ) ) );
   assert.throws( () => N.MLRWeightedMean( [ 1, 2 ], [ 1 ] ), /weights/ );
} );

// ----------------------------------------------------------------------------
// Linear algebra and least squares
// ----------------------------------------------------------------------------

Test( "Cholesky factor of a classic SPD matrix; non-SPD returns null", () =>
{
   const A = [ 4, 12, -16, 12, 37, -43, -16, -43, 98 ];
   ArrayNear( N.MLRCholesky( A, 3 ), [ 2, 0, 0, 6, 1, 0, -8, 5, 3 ], 1e-12 );
   const L = N.MLRCholesky( A, 3 );
   ArrayNear( N.MLRCholeskySolve( L, 3, [ -20, -43, 192 ] ), [ 1, 2, 3 ], 1e-9, "A x = b with x = (1, 2, 3)" );
   const inverse = N.MLRCholeskyInverse( L, 3 );
   for ( let i = 0; i < 3; ++i )
      for ( let j = 0; j < 3; ++j )
      {
         let s = 0;
         for ( let k = 0; k < 3; ++k )
            s += A[i*3 + k]*inverse[k*3 + j];
         Near( s, (i === j) ? 1 : 0, 1e-10, "A A^-1" );
      }
   assert.equal( N.MLRCholesky( [ 1, 2, 2, 1 ], 2 ), null );
   assert.equal( N.MLRCholesky( [ 1, 1, 1, 1 ], 2 ), null );
} );

Test( "least squares recovers an exact quadratic", () =>
{
   const x = Array.from( { length: 10 }, ( _, i ) => i );
   const columns = [ x.map( () => 1 ), x, x.map( v => v*v ) ];
   const y = x.map( v => 2 + 3*v - 0.5*v*v );
   const r = N.MLRSolveWeightedLeastSquares( columns, y, null );
   ArrayNear( r.x, [ 2, 3, -0.5 ], 1e-10 );
   Near( r.rss, 0, 1e-18 );
   assert.equal( r.inverse, null );
   assert.equal( r.lambda, 0 );
} );

Test( "weighted straight line matches the closed-form solution and covariance", () =>
{
   const rng = new N.MLRRandom( 3 );
   const n = 50;
   const xs = [];
   const ys = [];
   const ws = [];
   for ( let i = 0; i < n; ++i )
   {
      const x = i/5;
      xs.push( x );
      ys.push( 1.5 - 0.75*x + rng.gaussian( 0, 0.3 ) );
      ws.push( 0.5 + rng.uniform() );
   }
   let S = 0, Sx = 0, Sxx = 0, Sy = 0, Sxy = 0, Syy = 0;
   for ( let i = 0; i < n; ++i )
   {
      S += ws[i];
      Sx += ws[i]*xs[i];
      Sxx += ws[i]*xs[i]*xs[i];
      Sy += ws[i]*ys[i];
      Sxy += ws[i]*xs[i]*ys[i];
      Syy += ws[i]*ys[i]*ys[i];
   }
   const D = S*Sxx - Sx*Sx;
   const a = (Sxx*Sy - Sx*Sxy)/D;
   const b = (S*Sxy - Sx*Sy)/D;
   const r = N.MLRSolveWeightedLeastSquares( [ xs.map( () => 1 ), xs ], ys, ws, { inverse: true } );
   ArrayNear( r.x, [ a, b ], 1e-12 );
   ArrayNear( r.inverse, [ Sxx/D, -Sx/D, -Sx/D, S/D ], 1e-12 );
   Near( r.rss, Syy - a*Sy - b*Sxy, 1e-9 );
   const ne = N.MLRNormalEquations( [ xs.map( () => 1 ), xs ], ys, ws );
   ArrayNear( ne.N, [ S, Sx, Sx, Sxx ], 1e-9 );
   ArrayNear( ne.b, [ Sy, Sxy ], 1e-9 );
   Near( ne.yWy, Syy, 1e-9 );
} );

Test( "relative ridge: closed form for one parameter and for duplicated columns", () =>
{
   // min |y - a x|^2 + lambda x^2, lambda = ridge x a'a  ->  x = a'y/(a'a (1 + ridge))
   const a = [ 1, 2, 3 ];
   const y = [ 2, 4, 7 ];
   const r = N.MLRSolveWeightedLeastSquares( [ a ], y, null, { ridge: 0.1 } );
   Near( r.lambda, 0.1*14, 1e-12 );
   Near( r.x[0], 31/(14*1.1), 1e-12 );

   // identical columns: singular without a ridge, an even split with one
   assert.throws( () => N.MLRSolveWeightedLeastSquares( [ a, a ], y, null ), /not positive definite/ );
   const s = N.MLRSolveWeightedLeastSquares( [ a, a ], y, null, { ridge: 1e-4 } );
   Near( s.x[0], s.x[1], 1e-12 );
   Near( s.x[0] + s.x[1], 31/14, 1e-3 );
} );

Test( "normal equations reject mismatched lengths", () =>
{
   assert.throws( () => N.MLRNormalEquations( [ [ 1, 2 ] ], [ 1, 2, 3 ], null ), /column 0/ );
   assert.throws( () => N.MLRNormalEquations( [ [ 1, 2 ] ], [ 1, 2 ], [ 1 ] ), /weights/ );
} );

// ----------------------------------------------------------------------------
// NNLS
// ----------------------------------------------------------------------------

Test( "NNLS: identity design clips negative coefficients", () =>
{
   const r = N.MLRSolveNNLS( [ [ 1, 0, 0 ], [ 0, 1, 0 ], [ 0, 0, 1 ] ], [ 1, -2, 3 ], null );
   ArrayNear( r.x, [ 1, 0, 3 ], 1e-15 );
   Near( r.rss, 4, 1e-15 );
   assert.ok( r.converged );
   assert.deepEqual( Array.from( r.passive ), [ 1, 0, 1 ] );
} );

Test( "NNLS equals least squares when the unconstrained solution is positive", () =>
{
   const x = Array.from( { length: 12 }, ( _, i ) => i/3 );
   const columns = [ x.map( () => 1 ), x, x.map( v => Math.exp( -v ) ) ];
   const rng = new N.MLRRandom( 8 );
   const y = x.map( v => 2 + 0.5*v + 3*Math.exp( -v ) + rng.gaussian( 0, 0.01 ) );
   const ls = N.MLRSolveWeightedLeastSquares( columns, y, null );
   const nn = N.MLRSolveNNLS( columns, y, null );
   assert.ok( Array.from( ls.x ).every( v => v > 0 ) );
   ArrayNear( nn.x, ls.x, 1e-9 );
} );

Test( "NNLS matches brute-force support enumeration on 400 random problems", () =>
{
   const rng = new N.MLRRandom( 2026 );
   let activeConstraints = 0;
   for ( let trial = 0; trial < 400; ++trial )
   {
      const m = 1 + (trial % 6);
      const n = m + 2 + (rng.nextUint32() % 8);
      const columns = [];
      for ( let j = 0; j < m; ++j )
         columns.push( Array.from( { length: n }, () => rng.gaussian() ) );
      const truth = Array.from( { length: m }, () => rng.gaussian() ); // about half negative
      const y = Array.from( { length: n }, ( _, i ) =>
         columns.reduce( ( s, col, j ) => s + col[i]*truth[j], 0 ) + rng.gaussian( 0, 0.5 ) );

      const { NN, b } = NormalMatrix( columns, y );
      const reference = BruteForceNNLS( NN, b, m );
      const r = N.MLRSolveNNLS( columns, y, null );
      assert.ok( r.converged, "trial " + trial + " converged" );
      assert.ok( Array.from( r.x ).every( v => v >= 0 ), "trial " + trial + " feasible" );
      ArrayNear( r.x, reference.x, 1e-8, "trial " + trial );
      Near( Objective( NN, b, r.x, m ), reference.value, 1e-9*Math.max( 1, Math.abs( reference.value ) ), "trial " + trial + " objective" );
      activeConstraints += reference.x.filter( v => v === 0 ).length;
   }
   assert.ok( activeConstraints > 200, "the problems exercise active constraints (" + activeConstraints + ")" );
} );

Test( "NNLS on the normal equations with a ridge stays non-negative on a rank-deficient design", () =>
{
   const a = [ 1, 2, 3, 4 ];
   const r = N.MLRSolveNNLS( [ a, a, a.map( v => -v ) ], [ 1, 2, 3, 4 ], null, { ridge: 1e-4 } );
   assert.ok( r.converged );
   assert.ok( Array.from( r.x ).every( v => v >= 0 ) );
   Near( r.x[0], r.x[1], 1e-12 );
   Near( r.x[2], 0, 0 );
   Near( r.x[0] + r.x[1], 1, 1e-3 );
} );

// ----------------------------------------------------------------------------
// Golden section and Nelder-Mead
// ----------------------------------------------------------------------------

Test( "golden section finds the vertex of a parabola", () =>
{
   const r = N.MLRGoldenSectionMinimize( x => (x - 1.3)*(x - 1.3) + 2, -5, 5 );
   Near( r.x, 1.3, 1e-7 );
   Near( r.fx, 2, 1e-14 );
   // bracket shrinks by 0.618 per evaluation: about 46 iterations for 1e-9 of 10
   assert.ok( r.iterations >= 40 && r.iterations <= 50, "iterations " + r.iterations );
   assert.equal( r.evaluations, r.iterations + 2 );
   const s = N.MLRGoldenSectionMinimize( x => (x - 1.3)*(x - 1.3), 5, -5, { tolerance: 1e-4 } );
   Near( s.x, 1.3, 1e-4, "reversed bracket, loose tolerance" );
   Near( N.MLRGoldenSectionMinimize( x => x, 0, 1 ).x, 0, 1e-8, "monotone: the left end" );
} );

Test( "Nelder-Mead minimises the Rosenbrock function from (-1.2, 1)", () =>
{
   const rosenbrock = p => 100*(p[1] - p[0]*p[0])*(p[1] - p[0]*p[0]) + (1 - p[0])*(1 - p[0]);
   const r = N.MLRNelderMeadMinimize( rosenbrock, [ -1.2, 1 ], { maxEvaluations: 5000, fTolerance: 1e-16, xTolerance: 1e-10 } );
   assert.ok( r.converged, "converged in " + r.evaluations + " evaluations" );
   ArrayNear( r.x, [ 1, 1 ], 1e-6 );
   assert.ok( r.fx < 1e-12, "f = " + r.fx );
} );

Test( "Nelder-Mead finds the centre of a 3-D quadratic bowl and respects the budget", () =>
{
   let calls = 0;
   const bowl = p =>
   {
      ++calls;
      return (p[0] - 1)*(p[0] - 1) + 4*(p[1] + 2)*(p[1] + 2) + 9*(p[2] - 3)*(p[2] - 3) + p[0]*p[1]*0.5;
   };
   // minimum of the coupled bowl: solve the gradient equations
   //   2(x-1) + 0.5y = 0  ->  x = 1 - 0.25y
   //   8(y+2) + 0.5x = 0  ->  7.875y + 16.5 = 0
   //   z = 3
   const y = -16.5/7.875;
   const x = 1 - 0.25*y;
   const r = N.MLRNelderMeadMinimize( bowl, [ 0, 0, 0 ], { step: 1, maxEvaluations: 3000 } );
   assert.ok( r.converged );
   ArrayNear( r.x, [ x, y, 3 ], 1e-5 );
   assert.equal( r.evaluations, calls );

   calls = 0;
   const capped = N.MLRNelderMeadMinimize( bowl, [ 0, 0, 0 ], { step: 1, maxEvaluations: 40 } );
   assert.ok( !capped.converged );
   assert.ok( capped.evaluations <= 40 && calls <= 40, "evaluations " + capped.evaluations );
   const nan = N.MLRNelderMeadMinimize( p => (p[0] < 0) ? NaN : (p[0] - 2)*(p[0] - 2), [ 1 ], { step: 0.5 } );
   Near( nan.x[0], 2, 1e-4, "NaN treated as +Infinity" );
} );

// ----------------------------------------------------------------------------
// PRNG
// ----------------------------------------------------------------------------

Test( "xoshiro128** reproduces the hand-derived and BigInt reference sequences", () =>
{
   // From state (1, 2, 3, 4): rotl( 2*5, 7 )*9 = 11520, then 0, then
   // rotl( 1029*5, 7 )*9 = 5927040 (worked through the update by hand).
   const rng = new N.MLRRandom( [ 1, 2, 3, 4 ] );
   assert.deepEqual( [ rng.nextUint32(), rng.nextUint32(), rng.nextUint32() ], [ 11520, 0, 5927040 ] );

   const seeded = new N.MLRRandom( 12345 );
   const reference = ReferenceXoshiro128ss( Array.from( seeded.state ) );
   for ( let i = 0; i < 2000; ++i )
      assert.equal( seeded.nextUint32(), reference(), "output " + i );
   assert.throws( () => new N.MLRRandom( [ 0, 0, 0, 0 ] ), /all zero/ );
} );

Test( "same seed gives the same stream; different seeds differ", () =>
{
   const draw = seed =>
   {
      const r = new N.MLRRandom( seed );
      const out = [];
      for ( let i = 0; i < 100; ++i )
         out.push( r.uniform(), r.gaussian( 1, 2 ) );
      return out;
   };
   ArrayIdentical( draw( 7 ), draw( 7 ) );
   ArrayIdentical( draw( undefined ), draw( 0 ) );
   assert.notDeepEqual( draw( 7 ), draw( 8 ) );
} );

Test( "uniform and Gaussian draws have the right moments", () =>
{
   const rng = new N.MLRRandom( 99 );
   const n = 200000;
   const u = new Float64Array( n );
   let lo = 1;
   let hi = 0;
   for ( let i = 0; i < n; ++i )
   {
      u[i] = rng.uniform();
      lo = Math.min( lo, u[i] );
      hi = Math.max( hi, u[i] );
   }
   assert.ok( lo >= 0 && hi < 1 );
   const mu = Moments( u );
   Near( mu.mean, 0.5, 0.003 );
   Near( mu.variance, 1/12, 0.001 );
   Near( mu.skewness, 0, 0.01 );
   Near( mu.kurtosis, 1.8, 0.01 );
   const ab = rng.uniform( -3, 5 );
   assert.ok( ab >= -3 && ab < 5 );

   const g = new Float64Array( n );
   for ( let i = 0; i < n; ++i )
      g[i] = rng.gaussian();
   const mg = Moments( g );
   Near( mg.mean, 0, 0.01 );
   Near( mg.variance, 1, 0.01 );
   Near( mg.skewness, 0, 0.02 );
   Near( mg.kurtosis, 3, 0.05 );
   const scaled = Moments( GaussianSample( 4, n, 10, 3 ) );
   Near( scaled.mean, 10, 0.03 );
   Near( Math.sqrt( scaled.variance ), 3, 0.02 );
} );

// ----------------------------------------------------------------------------
// Determinism
// ----------------------------------------------------------------------------

Test( "results are bit-identical on repeat, including from a fresh load", () =>
{
   const Run = lib =>
   {
      const rng = new lib.MLRRandom( 5 );
      const x = Array.from( { length: 30 }, ( _, i ) => i/10 );
      const columns = [ x.map( () => 1 ), x, x.map( v => v*v - 1 ) ];
      const y = x.map( v => 1 - v + 0.2*v*v + rng.gaussian( 0, 0.1 ) );
      const w = x.map( () => rng.uniform( 0.5, 1.5 ) );
      const nm = lib.MLRNelderMeadMinimize( p => (p[0] - 0.3)*(p[0] - 0.3) + Math.sin( p[1] ) + p[1]*p[1], [ 1, 1 ] );
      return [].concat(
         Array.from( lib.MLRSolveWeightedLeastSquares( columns, y, w, { ridge: 1e-4 } ).x ),
         Array.from( lib.MLRSolveNNLS( columns, y, w ).x ),
         [ lib.MLRBiweightLocation( y ), lib.MLRBiweightScale( y ), lib.MLRMedian( y ) ],
         Array.from( nm.x ), [ nm.fx, lib.MLRGoldenSectionMinimize( v => Math.cos( v ), 2, 4 ).x ] );
   };
   const first = Run( N );
   ArrayIdentical( Run( N ), first );
   const fresh = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRNumerics.js" ) ).context;
   ArrayIdentical( Run( fresh ), first );
} );

// ----------------------------------------------------------------------------
// EOF MLRNumerics.test.js - Released 2026-11-29
