// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRMaps.test.js - Released 2026-11-29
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
 * Tests of src/core/MLRMaps.js (milestone M3): block statistics, strips,
 * star suppression, bilinear up-sampling and the ring and sector helpers.
 * Synthetic images are generated here with seeded MLRRandom generators;
 * reference statistics are computed independently by sorting.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near, ArrayNear, ArrayIdentical } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const L = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRMaps.js" ) ).context;

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

function RandomImage( width, height, seed, mean, sigma )
{
   const rng = new L.MLRRandom( seed );
   const a = new Float32Array( width*height );
   for ( let i = 0; i < a.length; ++i )
      a[i] = rng.gaussian( mean, sigma );
   return a;
}

function SortedCopy( values )
{
   return Array.from( values ).sort( ( p, q ) => p - q );
}

function RefQuantile( values, p )
{
   const s = SortedCopy( values );
   const pos = p*(s.length - 1);
   const k = Math.floor( pos );
   return (k + 1 < s.length) ? s[k] + (pos - k)*(s[k + 1] - s[k]) : s[k];
}

function RefMedian( values )
{
   const s = SortedCopy( values );
   const n = s.length;
   return (n & 1) ? s[n >> 1] : (s[n/2 - 1] + s[n/2])/2;
}

/*
 * Pixels of block (bx, by) of a width x height image.
 */
function BlockPixels( img, width, height, factor, bx, by )
{
   const out = [];
   for ( let y = by*factor; y < Math.min( (by + 1)*factor, height ); ++y )
      for ( let x = bx*factor; x < Math.min( (bx + 1)*factor, width ); ++x )
         out.push( img[y*width + x] );
   return out;
}

/*
 * Adds a Moffat star (beta, FWHM) of total flux to img (Float64Array);
 * returns the flux that landed inside the image.
 */
function AddMoffat( img, width, height, x0, y0, flux, fwhm, beta )
{
   const alpha = fwhm/(2*Math.sqrt( Math.pow( 2, 1/beta ) - 1 ));
   const norm = (beta - 1)/(Math.PI*alpha*alpha);
   const R = Math.ceil( 8*fwhm );
   let sum = 0;
   for ( let y = Math.max( 0, Math.floor( y0 - R ) ); y <= Math.min( height - 1, Math.ceil( y0 + R ) ); ++y )
      for ( let x = Math.max( 0, Math.floor( x0 - R ) ); x <= Math.min( width - 1, Math.ceil( x0 + R ) ); ++x )
      {
         const r2 = ((x - x0)*(x - x0) + (y - y0)*(y - y0))/(alpha*alpha);
         const v = flux*norm*Math.pow( 1 + r2, -beta );
         img[y*width + x] += v;
         sum += v;
      }
   return sum;
}

/*
 * Field-star scene: smooth sky with a gradient, Gaussian noise (sigma), and
 * starCount Moffat stars (beta 3.5, FWHM 2.5 to 5 px) whose peaks follow
 * N(>peak) ~ peak^-0.8 from 3 sigma to 0.8 (bright stars carry most of the
 * flux, as in galactic star counts; faint ones are numerous).
 */
function FieldStarScene( width, height, seed, starCount, sigma )
{
   const rng = new L.MLRRandom( seed );
   const base = new Float32Array( width*height );
   for ( let y = 0; y < height; ++y )
      for ( let x = 0; x < width; ++x )
         base[y*width + x] = 0.02 + 0.004*x/width + 0.002*(y/height)*(y/height) + rng.gaussian( 0, sigma );
   const stars = new Float64Array( width*height );
   let flux = 0;
   const a = 0.8;
   const lo = Math.pow( 3*sigma, -a );
   const hi = Math.pow( 0.8, -a );
   for ( let k = 0; k < starCount; ++k )
   {
      const fwhm = rng.uniform( 2.5, 5 );
      const beta = 3.5;
      const peak = Math.pow( lo - rng.uniform()*(lo - hi), -1/a );
      const alpha = fwhm/(2*Math.sqrt( Math.pow( 2, 1/beta ) - 1 ));
      const total = peak*Math.PI*alpha*alpha/(beta - 1);
      flux += AddMoffat( stars, width, height, rng.uniform( 0, width - 1 ), rng.uniform( 0, height - 1 ), total, fwhm, beta );
   }
   const image = new Float32Array( width*height );
   for ( let i = 0; i < image.length; ++i )
      image[i] = base[i] + stars[i];
   return { base, image, flux };
}

/*
 * Sum over reduced pixels of (b - a) x pixels per block: the full-resolution
 * flux that map b holds beyond map a.
 */
function ExcessFlux( a, b, maps )
{
   let sum = 0;
   for ( let by = 0, i = 0; by < maps.height; ++by )
      for ( let bx = 0; bx < maps.width; ++bx, ++i )
      {
         const n = Math.min( maps.factor, maps.fullWidth - bx*maps.factor )*Math.min( maps.factor, maps.fullHeight - by*maps.factor );
         sum += (b[i] - a[i])*n;
      }
   return sum;
}

function Count( mask )
{
   let n = 0;
   for ( let i = 0; i < mask.length; ++i )
      n += mask[i] ? 1 : 0;
   return n;
}

// ----------------------------------------------------------------------------
// Factors, selection
// ----------------------------------------------------------------------------

Test( "MLRMapFactors follows section 7.2", () =>
{
   const sirius = L.MLRMapFactors( 9544, 6361, 338 );
   assert.deepEqual( [ sirius.overview, sirius.fit, sirius.search ], [ 5, 8, 16 ] );
   assert.equal( L.MLRMapFactors( 9544, 6361, 160 ).fit, 4 );
   assert.equal( L.MLRMapFactors( 4000, 3000, 50 ).fit, 1 );
   assert.equal( L.MLRMapFactors( 4000, 3000, 50 ).overview, 2 );
   assert.equal( L.MLRMapFactors( 2048, 1000, 20 ).fit, 1 );
   assert.equal( L.MLRMapFactors( 2048, 1000, 20 ).overview, 1 );
   assert.equal( L.MLRMapFactors( 2048, 1000 ).fit, 8, "unknown R0min: window class" );
   assert.equal( L.MLRMapFactors( 2048, 1000, 5000 ).fit, 8, "clamped at 8" );
} );

Test( "MLRSelectRange and MLRPercentileOfPrefix agree with sorting", () =>
{
   const rng = new L.MLRRandom( 7 );
   const scratch = new Float64Array( 80 );
   for ( let trial = 0; trial < 200; ++trial )
   {
      const n = 1 + Math.floor( rng.uniform( 0, 64 ) );
      const values = [];
      for ( let i = 0; i < n; ++i )
         values.push( (trial % 3 === 0) ? Math.floor( rng.uniform( 0, 5 ) ) : rng.gaussian() );
      for ( const p of [ 0, 0.25, 0.5, 0.9, 1 ] )
      {
         scratch.set( values );
         Near( L.MLRPercentileOfPrefix( scratch, n, p ), RefQuantile( values, p ), 1e-12, "n " + n + " p " + p );
      }
      scratch.set( values );
      Near( L.MLRMedianOfPrefix( scratch, n ), RefMedian( values ), 1e-12, "median n " + n );
      const k = Math.floor( rng.uniform( 0, n ) );
      scratch.set( values );
      assert.equal( L.MLRSelectRange( scratch, 0, n - 1, k ), SortedCopy( values )[k] );
   }
} );

// ----------------------------------------------------------------------------
// Block statistics and strips
// ----------------------------------------------------------------------------

Test( "block mean, 25th percentile and sigma are exact on a hand-made image with partial blocks", () =>
{
   // v = 10 y + x on 5 x 3, factor 2: blocks of 2x2, 1x2, 2x1 and 1x1
   const W = 5, H = 3;
   const img = new Float32Array( W*H );
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
         img[y*W + x] = 10*y + x;
   const m = L.MLRBuildMaps( [ img ], W, H, 2, { growPasses: 0 } );
   assert.deepEqual( [ m.width, m.height, m.fullWidth, m.fullHeight, m.factor ], [ 3, 2, 5, 3, 2 ] );
   ArrayNear( m.mean[0], [ 5.5, 7.5, 9, 20.5, 22.5, 24 ], 1e-6, "mean" );
   ArrayNear( m.quantile[0], [ 0.75, 2.75, 6.5, 20.25, 22.25, 24 ], 1e-6, "25th percentile" );
   ArrayNear( m.sigma[0], [ 5*1.4826, 5*1.4826, 5*1.4826, 0.5*1.4826, 0.5*1.4826, 0 ], 1e-5, "sigma" );
} );

Test( "block statistics match a sorting reference on a random image", () =>
{
   const W = 37, H = 23, f = 4;
   const img = RandomImage( W, H, 11, 0.1, 0.01 );
   const m = L.MLRBuildMaps( [ img ], W, H, f );
   for ( let by = 0; by < m.height; ++by )
      for ( let bx = 0; bx < m.width; ++bx )
      {
         const px = BlockPixels( img, W, H, f, bx, by );
         const i = by*m.width + bx;
         const mean = px.reduce( ( s, v ) => s + v, 0 )/px.length;
         const med = RefMedian( px );
         Near( m.mean[0][i], mean, 1e-7, "mean " + bx + "," + by );
         Near( m.quantile[0][i], RefQuantile( px, 0.25 ), 1e-7, "q25 " + bx + "," + by );
         Near( m.sigma[0][i], 1.4826*RefMedian( px.map( v => Math.abs( v - med ) ) ), 1e-7, "sigma " + bx + "," + by );
      }
} );

Test( "strips of any height, interleaved across channels, give bit-identical maps", () =>
{
   const W = 101, H = 67, f = 8;
   const channels = [ RandomImage( W, H, 1, 0.05, 0.002 ), RandomImage( W, H, 2, 0.08, 0.003 ) ];
   const whole = L.MLRBuildMaps( channels, W, H, f );
   const b = new L.MLRMapBuilder( W, H, 2, f );
   const heights = [ 3, 7, 1, 13, 8, 2, 16, 5 ];
   const next = [ 0, 0 ];
   for ( let step = 0; next[0] < H || next[1] < H; ++step )
      for ( let c = 0; c < 2; ++c )
      {
         const rows = Math.min( heights[(step + 3*c) % heights.length], H - next[c] );
         if ( rows <= 0 )
            continue;
         b.addStrip( c, channels[c].subarray( next[c]*W, (next[c] + rows)*W ), next[c], rows );
         next[c] += rows;
      }
   const strips = b.finish();
   for ( const key of [ "mean", "quantile", "sigma", "suppressed", "suppressedMask" ] )
      for ( let c = 0; c < 2; ++c )
         ArrayIdentical( strips[key][c], whole[key][c], key + " channel " + c );
} );

Test( "the builder rejects gaps, overruns and unfinished channels", () =>
{
   const b = new L.MLRMapBuilder( 10, 10, 1, 4 );
   assert.throws( () => b.addStrip( 0, new Float32Array( 30 ), 3, 3 ), /expects row 0/ );
   b.addStrip( 0, new Float32Array( 60 ), 0, 6 );
   assert.throws( () => b.addStrip( 0, new Float32Array( 50 ), 6, 5 ), /exceed the image height/ );
   assert.throws( () => b.finish(), /has 6 of 10 rows/ );
   assert.throws( () => new L.MLRMapBuilder( 10, 0, 1, 4 ), /invalid geometry/ );
} );

Test( "meanOnly builds only the mean map", () =>
{
   const W = 30, H = 20;
   const img = RandomImage( W, H, 3, 0.1, 0.01 );
   const a = L.MLRBuildMaps( [ img ], W, H, 4, { meanOnly: true } );
   const b = L.MLRBuildMaps( [ img ], W, H, 4 );
   assert.equal( a.suppressed, null );
   assert.equal( a.sigma, null );
   ArrayIdentical( a.mean[0], b.mean[0], "mean" );
} );

// ----------------------------------------------------------------------------
// Star suppression
// ----------------------------------------------------------------------------

Test( "the suppressed map removes at least 95 % of synthetic field-star flux (bF = 8)", () =>
{
   const W = 1024, H = 768, f = 8, sigma = 0.001;
   const scene = FieldStarScene( W, H, 12345, 400, sigma );
   const m0 = L.MLRBuildMaps( [ scene.base ], W, H, f );
   const m1 = L.MLRBuildMaps( [ scene.image ], W, H, f );
   const kept = ExcessFlux( m0.suppressed[0], m1.suppressed[0], m1 )/scene.flux;
   const keptMean = ExcessFlux( m0.mean[0], m1.mean[0], m1 )/scene.flux;
   const keptQuantile = ExcessFlux( m0.quantile[0], m1.quantile[0], m1 )/scene.flux;
   Near( keptMean, 1, 1e-3, "the mean map keeps all the flux" );
   assert.ok( keptQuantile > 0.2, "the 25th percentile alone keeps " + keptQuantile + " (the test has teeth)" );
   assert.ok( kept <= 0.05, "suppressed map keeps " + (100*kept).toFixed( 2 ) + " % of the star flux" );
   const falseMasked = Count( m0.suppressedMask[0] )/(m0.width*m0.height);
   assert.ok( falseMasked < 0.01, "star-free field: " + (100*falseMasked).toFixed( 2 ) + " % of the pixels masked" );
} );

Test( "star suppression holds across seeds, and growth is what reaches 95 %", () =>
{
   const W = 1024, H = 768, f = 8, sigma = 0.001;
   for ( const seed of [ 1, 777 ] )
   {
      const scene = FieldStarScene( W, H, seed, 400, sigma );
      const m0 = L.MLRBuildMaps( [ scene.base ], W, H, f );
      const m1 = L.MLRBuildMaps( [ scene.image ], W, H, f );
      const kept = ExcessFlux( m0.suppressed[0], m1.suppressed[0], m1 )/scene.flux;
      assert.ok( kept <= 0.05, "seed " + seed + ": kept " + (100*kept).toFixed( 2 ) + " %" );
      if ( seed === 1 )
      {
         const p0 = L.MLRBuildMaps( [ scene.base ], W, H, f, { growPasses: 0 } );
         const p1 = L.MLRBuildMaps( [ scene.image ], W, H, f, { growPasses: 0 } );
         const plain = ExcessFlux( p0.suppressed[0], p1.suppressed[0], p1 )/scene.flux;
         assert.ok( plain > kept, "plain section 7.2 test keeps " + plain + ", with growth " + kept );
      }
   }
} );

Test( "the suppressed map leaves smooth structure alone", () =>
{
   const W = 960, H = 640, f = 8, sigma = 0.001;
   const rng = new L.MLRRandom( 5 );
   const img = new Float32Array( W*H );
   const amplitude = 0.002;   // about 12 times the noise of a block percentile
   function Truth( x, y )
   {
      return 0.02 + amplitude*Math.sin( 2*Math.PI*x/300 )*Math.cos( 2*Math.PI*y/220 );
   }
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
         img[y*W + x] = Truth( x, y ) + rng.gaussian( 0, sigma );
   const m = L.MLRBuildMaps( [ img ], W, H, f );
   const se = 1.3617*sigma/f;
   const offset = -0.6745*sigma;   // 25th percentile of the noise
   let ss = 0;
   for ( let by = 0, i = 0; by < m.height; ++by )
      for ( let bx = 0; bx < m.width; ++bx, ++i )
      {
         // block average of the truth (8 x 8)
         let t = 0;
         for ( let y = by*f; y < (by + 1)*f; ++y )
            for ( let x = bx*f; x < (bx + 1)*f; ++x )
               t += Truth( x, y );
         const e = m.suppressed[0][i] - t/(f*f) - offset;
         ss += e*e;
      }
   const rms = Math.sqrt( ss/(m.width*m.height) );
   assert.ok( rms < 1.5*se, "rms error " + (rms/se).toFixed( 3 ) + " block standard errors" );
   assert.ok( Count( m.suppressedMask[0] ) < 0.01*m.width*m.height, Count( m.suppressedMask[0] ) + " masked" );
} );

Test( "MLRSuppressOutliers replaces an isolated peak by its neighbour median", () =>
{
   const w = 9, h = 7;
   const map = new Float32Array( w*h ).fill( 1 );
   for ( let i = 0; i < map.length; ++i )
      map[i] += 0.01*((i*7919) % 13 - 6);   // deterministic +-0.06 texture
   map[3*w + 4] = 5;
   map[0] = 9;   // corner: eight neighbours
   const r = L.MLRSuppressOutliers( map, w, h, { growPasses: 0 } );
   assert.equal( r.mask[3*w + 4], 1 );
   assert.equal( r.mask[0], 1 );
   assert.equal( r.count, 2 );
   assert.ok( Math.abs( r.values[3*w + 4] - 1 ) < 0.07 );
   for ( let i = 0; i < map.length; ++i )
      if ( !r.mask[i] )
         assert.equal( r.values[i], map[i] );
} );

Test( "MLRReduceMean averages whole and partial blocks", () =>
{
   const w = 5, h = 3;
   const map = Float32Array.from( { length: w*h }, ( _, i ) => i );
   const r = L.MLRReduceMean( map, w, h, 2 );
   assert.deepEqual( [ r.width, r.height ], [ 3, 2 ] );
   ArrayNear( r.values, [ 3, 5, 6.5, 10.5, 12.5, 14 ], 1e-6 );
} );

// ----------------------------------------------------------------------------
// Up-sampling and interpolation
// ----------------------------------------------------------------------------

Test( "reduce then up-sample reproduces an affine field exactly, borders and partial blocks included", () =>
{
   for ( const [ W, H, f ] of [ [ 1001, 757, 8 ], [ 64, 48, 8 ], [ 50, 31, 3 ], [ 17, 9, 1 ] ] )
   {
      const img = new Float32Array( W*H );
      for ( let y = 0; y < H; ++y )
         for ( let x = 0; x < W; ++x )
            img[y*W + x] = 0.3 + 1e-4*x - 2e-4*y;
      const m = L.MLRBuildMaps( [ img ], W, H, f, { meanOnly: true } );
      const up = L.MLRUpsampleBilinear( m.mean[0], m.width, m.height, f, W, H );
      let worst = 0;
      for ( let i = 0; i < W*H; ++i )
         worst = Math.max( worst, Math.abs( up[i] - img[i] ) );
      assert.ok( worst < 2e-6, W + "x" + H + "/" + f + ": worst error " + worst );
   }
} );

Test( "reduce then up-sample stays within the bilinear error bound on a smooth field", () =>
{
   const W = 1001, H = 757, f = 8;
   const img = new Float32Array( W*H );
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
         img[y*W + x] = 1 + 0.5*Math.sin( 2*Math.PI*x/400 )*Math.cos( 2*Math.PI*y/300 );
   const m = L.MLRBuildMaps( [ img ], W, H, f, { meanOnly: true } );
   const up = L.MLRUpsampleBilinear( m.mean[0], m.width, m.height, f, W, H );
   // second derivatives: fxx <= 0.5 (2 pi/400)^2, fyy <= 0.5 (2 pi/300)^2
   const curvature = 0.5*Math.pow( 2*Math.PI/400, 2 ) + 0.5*Math.pow( 2*Math.PI/300, 2 );
   // interpolation (f^2/8) plus block averaging ((f^2 - 1)/24), with the
   // outer half block extrapolated
   const bound = (f*f/8 + (f*f - 1)/24)*curvature;
   let worst = 0;
   let worstInner = 0;
   let ss = 0;
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         const e = Math.abs( up[y*W + x] - img[y*W + x] );
         worst = Math.max( worst, e );
         if ( x >= f && x < W - f && y >= f && y < H - f )
            worstInner = Math.max( worstInner, e );
         ss += e*e;
      }
   assert.ok( worstInner <= bound, "interior worst " + worstInner + " > bound " + bound );
   assert.ok( worst <= 2*bound, "border worst " + worst + " > 2 x bound " + bound );
   assert.ok( Math.sqrt( ss/(W*H) ) <= 0.5*bound, "rms " + Math.sqrt( ss/(W*H) ) );
} );

Test( "a sub-rectangle at the border up-samples exactly like the whole image", () =>
{
   const W = 203, H = 117, f = 8;
   const img = RandomImage( W, H, 21, 0.5, 0.1 );
   const m = L.MLRBuildMaps( [ img ], W, H, f, { meanOnly: true } );
   const full = L.MLRUpsampleBilinear( m.mean[0], m.width, m.height, f, W, H );
   for ( const rect of [ { x0: 150, y0: 90, width: 53, height: 27 }, { x0: 0, y0: 0, width: 13, height: 5 }, { x0: 77, y0: 40, width: 1, height: 1 } ] )
   {
      const part = L.MLRUpsampleBilinear( m.mean[0], m.width, m.height, f, W, H, rect );
      const expected = [];
      for ( let y = rect.y0; y < rect.y0 + rect.height; ++y )
         for ( let x = rect.x0; x < rect.x0 + rect.width; ++x )
            expected.push( full[y*W + x] );
      ArrayIdentical( part, expected, JSON.stringify( rect ) );
   }
   assert.throws( () => L.MLRUpsampleBilinear( m.mean[0], m.width, m.height, f, W, H, { x0: 200, y0: 0, width: 4, height: 1 } ), /outside/ );
} );

Test( "factor 1 is the identity, and one-pixel-wide maps up-sample as constants", () =>
{
   const W = 13, H = 7;
   const img = RandomImage( W, H, 4, 0.5, 0.1 );
   const m1 = L.MLRBuildMaps( [ img ], W, H, 1, { meanOnly: true } );
   ArrayIdentical( L.MLRUpsampleBilinear( m1.mean[0], W, H, 1, W, H ), img, "factor 1" );

   const tiny = L.MLRBuildMaps( [ img ], W, H, 16, { meanOnly: true } );
   assert.deepEqual( [ tiny.width, tiny.height ], [ 1, 1 ] );
   const up = L.MLRUpsampleBilinear( tiny.mean[0], 1, 1, 16, W, H );
   for ( let i = 0; i < W*H; ++i )
      assert.equal( up[i], tiny.mean[0][0] );

   // 3 x 1 map from a 20 x 5 image: linear in x, constant in y
   const strip = new Float32Array( 20*5 );
   for ( let y = 0; y < 5; ++y )
      for ( let x = 0; x < 20; ++x )
         strip[y*20 + x] = 2*x;
   const ms = L.MLRBuildMaps( [ strip ], 20, 5, 8, { meanOnly: true } );
   assert.deepEqual( [ ms.width, ms.height ], [ 3, 1 ] );
   const ups = L.MLRUpsampleBilinear( ms.mean[0], 3, 1, 8, 20, 5 );
   for ( let y = 0; y < 5; ++y )
      for ( let x = 0; x < 20; ++x )
         Near( ups[y*20 + x], 2*x, 1e-5, "x " + x + " y " + y );
} );

Test( "block centres and coordinate conversions", () =>
{
   assert.equal( L.MLRBlockCentre( 0, 8, 100 ), 3.5 );
   assert.equal( L.MLRBlockCentre( 12, 8, 100 ), 97.5 );   // partial block 96..99
   assert.equal( L.MLRBlockCentre( 12, 8, 97 ), 96 );      // one-pixel block
   assert.equal( L.MLRReducedSize( 97, 8 ), 13 );
   Near( L.MLRToFull( L.MLRToReduced( 1234.25, 8 ), 8 ), 1234.25, 1e-12 );
   assert.equal( L.MLRToReduced( 3.5, 8 ), 0 );
} );

Test( "MLRBilinearAt is exact at pixel centres, bilinear between, NaN outside", () =>
{
   const w = 4, h = 3;
   const map = Float32Array.from( [ 0, 1, 2, 3, 10, 11, 12, 13, 20, 21, 22, 23 ] );
   assert.equal( L.MLRBilinearAt( map, w, h, 2, 1 ), 12 );
   Near( L.MLRBilinearAt( map, w, h, 2.5, 1.5 ), 17.5, 1e-12 );
   Near( L.MLRBilinearAt( map, w, h, 3.4, 2.4 ), 23, 1e-12, "outer half pixel uses the border" );
   assert.ok( Number.isNaN( L.MLRBilinearAt( map, w, h, -0.6, 1 ) ) );
   assert.ok( Number.isNaN( L.MLRBilinearAt( map, w, h, 1, 2.51 ) ) );
} );

// ----------------------------------------------------------------------------
// Rings and sectors
// ----------------------------------------------------------------------------

Test( "sector indices, angles and 180-degree partners", () =>
{
   const S = 72;
   assert.equal( L.MLRSectorIndex( 1, 0, S ), 0 );
   assert.equal( L.MLRSectorIndex( 0, 1, S ), 18 );     // +y (down on screen) is 90 degrees
   assert.equal( L.MLRSectorIndex( -1, 0, S ), 36 );
   assert.equal( L.MLRSectorIndex( 0, -1, S ), 54 );
   assert.equal( L.MLRSectorIndex( Math.cos( 359.9*Math.PI/180 ), Math.sin( 359.9*Math.PI/180 ), S ), 71 );
   assert.equal( L.MLRSectorIndex( Math.cos( 7*Math.PI/180 ), Math.sin( 7*Math.PI/180 ), S ), 1 );
   for ( let s = 0; s < S; ++s )
   {
      const a = L.MLRSectorAngle( s, S );
      const p = (s + S/2) % S;
      assert.equal( L.MLRSectorIndex( Math.cos( a ), Math.sin( a ), S ), s );
      assert.equal( L.MLRSectorIndex( -Math.cos( a ), -Math.sin( a ), S ), p );
   }
} );

Test( "radial bins have width max( 1, 0.02 r ) and consistent edges", () =>
{
   const spec = L.MLRRadialBinSpec();
   assert.equal( spec.nLinear, 50 );
   assert.equal( L.MLRRadialBinIndex( 0, spec ), 0 );
   assert.equal( L.MLRRadialBinIndex( 0.99, spec ), 0 );
   assert.equal( L.MLRRadialBinIndex( 49.99, spec ), 49 );
   assert.equal( L.MLRRadialBinIndex( 50, spec ), 50 );
   assert.equal( L.MLRRadialBinIndex( 50.99, spec ), 50 );
   assert.equal( L.MLRRadialBinIndex( 51.01, spec ), 51 );
   const edges = L.MLRRadialBinEdges( 3000, spec );
   for ( let k = 1; k + 1 < edges.length; ++k )
   {
      const width = edges[k + 1] - edges[k];
      Near( width, Math.max( 1, 0.02*edges[k] ), 1e-9*edges[k] + 1e-12, "width of bin " + k );
   }
   assert.ok( edges[edges.length - 1] > 3000 && edges[edges.length - 2] <= 3000 );
   const rng = new L.MLRRandom( 9 );
   for ( let t = 0; t < 2000; ++t )
   {
      const r = rng.uniform( 0, 3000 );
      const k = L.MLRRadialBinIndex( r, spec );
      assert.ok( edges[k] <= r*(1 + 1e-12) && r < edges[k + 1]*(1 + 1e-12), "r " + r + " in bin " + k );
   }
} );

Test( "MLRRingSectorIndices matches the scalar helpers and honours rMax", () =>
{
   const w = 31, h = 17, cx = 10.3, cy = 7.7;
   const idx = L.MLRRingSectorIndices( w, h, cx, cy, { rMax: 12 } );
   const spec = L.MLRRadialBinSpec();
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x )
      {
         const r = Math.hypot( x - cx, y - cy );
         const i = y*w + x;
         assert.equal( idx.ring[i], (r <= 12) ? L.MLRRadialBinIndex( r, spec ) : -1 );
         assert.equal( idx.sector[i], L.MLRSectorIndex( x - cx, y - cy, 72 ) );
      }
   assert.equal( idx.binCount, 13 );
   assert.equal( idx.sectorCount, 72 );
} );

/*
 * The test of section 7.2 written out: every median of a sorted copy.
 */
function PlainSuppressed( map, w, h, o )
{
   const Round = q =>
   {
      const list = [];
      for ( let y = Math.max( 0, Math.floor( q/w ) - o.radius ); y <= Math.min( h - 1, Math.floor( q/w ) + o.radius ); ++y )
         for ( let x = Math.max( 0, q%w - o.radius ); x <= Math.min( w - 1, q%w + o.radius ); ++x )
            if ( y*w + x !== q )
               list.push( y*w + x );
      return list;
   };
   const values = Float32Array.from( map );
   const mask = new Uint8Array( w*h );
   const middle = [];
   const excess = [];
   for ( let q = 0; q < w*h; ++q )
   {
      const near = Round( q );
      middle.push( (near.length < 3) ? NaN : RefMedian( near.map( k => map[k] ) ) );
      const off = (near.length < 3) ? NaN : 1.4826*RefMedian( near.map( k => Math.abs( map[k] - middle[q] ) ) );
      const size = Math.max( off, (o.noise !== null && near.length >= 3) ? RefMedian( near.map( k => o.noise[k] ) ) : 0 );
      excess.push( (map[q] > middle[q]) ? ((size > 0) ? (map[q] - middle[q])/size : Infinity) : 0 );
      if ( excess[q] > o.k )
         mask[q] = 1;
   }
   for ( let pass = 0; pass < o.growPasses; ++pass )
   {
      const before = Array.from( mask );
      for ( let q = 0; q < w*h; ++q )
         if ( excess[q] > o.growK )
            for ( let y = Math.max( 0, Math.floor( q/w ) - 1 ); y <= Math.min( h - 1, Math.floor( q/w ) + 1 ); ++y )
               for ( let x = Math.max( 0, q%w - 1 ); x <= Math.min( w - 1, q%w + 1 ); ++x )
                  if ( before[y*w + x] === 1 )
                     mask[q] = 1;
   }
   for ( let q = 0; q < w*h; ++q )
      if ( mask[q] === 1 )
         values[q] = middle[q];
   return { values, mask };
}

Test( "D389: MLRSuppressOutliers gives what every median worked out in full gives: noise, ties, borders, another radius, any thresholds", () =>
{
   const w = 41;
   const h = 27;
   const smooth = RandomImage( w, h, 11, 0.1, 0.01 ).map( ( v, q ) => (q%37 === 0) ? v + 0.08 : ((q%37 === 1) ? v + 0.02 : v) );
   const steps = RandomImage( w, h, 12, 3, 1.3 ).map( v => Math.round( v ) );
   const noise = RandomImage( w, h, 13, 0.01, 0.004 ).map( v => Math.abs( v ) );
   const cases = [ [ smooth, w, h, {} ], [ smooth, w, h, { noise } ], [ smooth, w, h, { noise: noise.map( v => 3*v ), k: 2, growK: 1 } ],
                   [ smooth, w, h, { noise, k: 1, growK: 3 } ], [ smooth, w, h, { radius: 1, k: 1.5 } ], [ smooth, w, h, { radius: 3, noise } ],
                   [ steps, w, h, {} ], [ steps, w, h, { noise: noise.map( v => 100*v ), growK: 0.75 } ],
                   [ smooth.slice( 0, w ), w, 1, {} ], [ smooth.slice( 0, 4 ), 2, 2, { k: 1 } ], [ new Float32Array( 80 ).fill( 1 ), 10, 8, {} ] ];
   for ( const [ n, [ map, cw, ch, given ] ] of cases.entries() )
   {
      const o = Object.assign( { k: 3, radius: 2, noise: null, growK: 0.5, growPasses: 2 }, given );
      const r = L.MLRSuppressOutliers( map, cw, ch, o );
      const plain = PlainSuppressed( map, cw, ch, o );
      ArrayIdentical( r.mask, plain.mask, "case " + n + ", flagged" );
      ArrayIdentical( r.values, plain.values, "case " + n + ", values" );
      assert.equal( r.count, plain.mask.reduce( ( a, v ) => a + v, 0 ), "case " + n + ", count" );
   }
} );

// ----------------------------------------------------------------------------
// EOF MLRMaps.test.js - Released 2026-11-29
