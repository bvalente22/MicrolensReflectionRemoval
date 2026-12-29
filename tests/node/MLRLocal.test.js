// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRLocal.test.js - Released 2026-11-29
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
 * Tests of src/core/MLRLocal.js (milestone M3): sector profiles, streak
 * mask, halo estimate and sky model, on seeded synthetic scenes built here;
 * and (milestone M5) the star centre and core of design section 7.3, also on
 * the standard scenes of MLRSynthetic.js.
 *
 * The halo scene follows R5: a bright star whose halo carries narrow
 * two-fold symmetric telescope streaks (about 5 % rms around a ring) and
 * sits partly inside nebulosity, here wedges covering 40 % of the sectors.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near, ArrayIdentical } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const L = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRLocal.js" ) ).context;

const DEG = Math.PI/180;

// ----------------------------------------------------------------------------
// Scenes
// ----------------------------------------------------------------------------

/*
 * Signed angle a - b in degrees, in (-180, 180].
 */
function AngleDiff( a, b )
{
   return ((a - b) % 360 + 540) % 360 - 180;
}

function HaloTruth( r )
{
   return 1/Math.pow( 1 + (r/20)*(r/20), 1.25 );
}

const NEBULA_WEDGES = [ [ 40, 100 ], [ 150, 190 ], [ 250, 294 ] ];   // 144 degrees = 40 %

function NebulaWeight( t )
{
   let s = 0;
   for ( const [ a, b ] of NEBULA_WEDGES )
   {
      const rise = 1/(1 + Math.exp( -AngleDiff( t, a ) ));
      const fall = 1/(1 + Math.exp( AngleDiff( t, b ) ));
      s = Math.max( s, Math.min( rise, fall ) );
   }
   return s;
}

const HALO_W = 1600;
const HALO_H = 1200;
const HALO_F = 4;
const HALO_CX = 701.5;
const HALO_CY = 561.5;

function HaloSky( x, y )
{
   return 0.01 + 0.002*(x - 800)/800 + 0.001*Math.pow( (y - 600)/600, 2 );
}

/*
 * Full-resolution halo scene. streaks: [ [ angle in degrees, amplitude ] ]
 * multiplying the halo with a Gaussian of 1.2 degrees; nebula: wedges of
 * NEBULA_WEDGES with the brightness of the halo at 150 px, modulated in r
 * and angle, out to 1100 px. Returns the mean map (factor 4), the true sky
 * on the same grid and the star centre in reduced pixels.
 */
function HaloScene( options )
{
   const streaks = options.streaks || [];
   const nebula = options.nebula || false;
   const noise = options.noise || 2e-4;
   const rng = new L.MLRRandom( options.seed || 2026 );
   const W = HALO_W;
   const H = HALO_H;
   const N0 = HaloTruth( 150 );
   const img = new Float32Array( W*H );
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         const dx = x - HALO_CX;
         const dy = y - HALO_CY;
         const r = Math.hypot( dx, dy );
         let t = Math.atan2( dy, dx )/DEG;
         if ( t < 0 )
            t += 360;
         let m = 1;
         for ( const [ a, amplitude ] of streaks )
         {
            const d = AngleDiff( t, a )/1.2;
            m += amplitude*Math.exp( -0.5*d*d );
         }
         let neb = 0;
         if ( nebula && r < 1100 )
            neb = N0*(0.7 + 0.3*Math.sin( r/60 + 3*t*DEG ))*NebulaWeight( t );
         img[y*W + x] = HaloSky( x, y ) + HaloTruth( r )*m + neb + rng.gaussian( 0, noise );
      }
   const maps = L.MLRBuildMaps( [ img ], W, H, HALO_F, { meanOnly: true } );
   const sky = new Float32Array( maps.width*maps.height );
   for ( let py = 0; py < maps.height; ++py )
      for ( let px = 0; px < maps.width; ++px )
         sky[py*maps.width + px] = HaloSky( L.MLRBlockCentre( px, HALO_F, W ), L.MLRBlockCentre( py, HALO_F, H ) );
   return { maps, mean: maps.mean[0], sky, cx: L.MLRToReduced( HALO_CX, HALO_F ), cy: L.MLRToReduced( HALO_CY, HALO_F ) };
}

const s_scenes = {};

function CachedScene( key, options )
{
   if ( s_scenes[key] === undefined )
      s_scenes[key] = HaloScene( options );
   return s_scenes[key];
}

const STREAKS = [ [ 30, 0.35 ], [ 210, 0.35 ], [ 117, 0.30 ], [ 297, 0.02 ] ];

function SectorOf( degrees )
{
   return Math.floor( degrees/5 ) % 72;
}

function MaskedList( mask )
{
   const out = [];
   for ( let s = 0; s < mask.length; ++s )
      if ( mask[s] )
         out.push( s );
   return out;
}

/*
 * Worst relative halo error over bin centres within [r0, r1] full-resolution
 * pixels. Returns { worst, at }.
 */
function WorstHaloError( halo, values, r0, r1 )
{
   let worst = 0;
   let at = NaN;
   for ( let k = 0; k < halo.centres.length; ++k )
   {
      const r = halo.centres[k]*HALO_F;
      if ( r < r0 || r > r1 )
         continue;
      const e = values[k]/HaloTruth( r ) - 1;
      if ( !(Math.abs( e ) <= Math.abs( worst )) )
      {
         worst = e;
         at = r;
      }
   }
   return { worst, at };
}

// ----------------------------------------------------------------------------
// Sector profiles
// ----------------------------------------------------------------------------

Test( "profiles of a radial field are flat across sectors, thanks to the radial correction", () =>
{
   const w = 201, h = 181, cx = 100.3, cy = 90.6;
   const map = new Float32Array( w*h );
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x )
         map[y*w + x] = HaloTruth( 4*Math.hypot( x - cx, y - cy ) );
   function Spread( p )
   {
      let worst = 0;
      for ( let k = 0; k < p.binCount; ++k )
      {
         if ( p.centres[k] < 8 || p.edges[k + 1] > 85 )
            continue;
         let lo = Infinity;
         let hi = -Infinity;
         for ( let s = 0; s < 72; ++s )
         {
            lo = Math.min( lo, p.values[k*72 + s] );
            hi = Math.max( hi, p.values[k*72 + s] );
         }
         worst = Math.max( worst, (hi - lo)/HaloTruth( 4*p.centres[k] ) );
      }
      return worst;
   }
   const corrected = Spread( L.MLRSectorProfiles( map, w, h, cx, cy ) );
   const plain = Spread( L.MLRSectorProfiles( map, w, h, cx, cy, { radialCorrection: false } ) );
   assert.ok( corrected < 0.02, "sector spread " + corrected );
   assert.ok( plain > 3*corrected, "without the correction " + plain );
} );

Test( "profile cell counts agree with MLRRingSectorIndices, and standard errors match the noise", () =>
{
   const w = 320, h = 240, cx = 151.3, cy = 117.8, sigma = 0.01;
   const rng = new L.MLRRandom( 17 );
   const map = new Float32Array( w*h );
   for ( let i = 0; i < map.length; ++i )
      map[i] = 1 + rng.gaussian( 0, sigma );
   const p = L.MLRSectorProfiles( map, w, h, cx, cy );
   const idx = L.MLRRingSectorIndices( w, h, cx, cy );
   const counts = new Int32Array( p.binCount*72 );
   for ( let i = 0; i < w*h; ++i )
      if ( idx.ring[i] >= 0 )
         ++counts[idx.ring[i]*72 + idx.sector[i]];
   assert.equal( idx.binCount, p.binCount );
   ArrayIdentical( p.counts, counts, "counts" );
   // standard errors of cells with at least 20 pixels: sigma/sqrt( n )
   const ratios = [];
   for ( let c = 0; c < counts.length; ++c )
      if ( counts[c] >= 20 )
         ratios.push( p.standardErrors[c]*Math.sqrt( counts[c] )/sigma );
   assert.ok( ratios.length > 100 );
   Near( L.MLRMedian( ratios ), 1, 0.05, "median standard error / (sigma/sqrt(n))" );
} );

Test( "profile cells outside the image are NaN and drop out; a constant sky is subtracted", () =>
{
   const w = 60, h = 40;
   const map = new Float32Array( w*h ).fill( 3 );
   const p = L.MLRSectorProfiles( map, w, h, 5, 5, { sky: 1, rMax: 30 } );
   for ( let k = 0; k < p.binCount; ++k )
      for ( let s = 0; s < 72; ++s )
      {
         const v = p.values[k*72 + s];
         if ( v === v )
            Near( v, 2, 1e-6, "cell " + k + "," + s );
      }
   // the sector pointing away from the corner (45 degrees) is complete
   const s45 = SectorOf( 45 );
   for ( let k = 0; k < p.binCount; ++k )
      assert.ok( p.values[k*72 + s45] === p.values[k*72 + s45], "bin " + k );
   // the opposite direction leaves the image after 5 px
   const s225 = SectorOf( 225 );
   assert.ok( Number.isNaN( p.values[20*72 + s225] ) );
} );

// ----------------------------------------------------------------------------
// Streak mask
// ----------------------------------------------------------------------------

Test( "MLRStreakAnnulus converts the section 7.4 radii to reduced pixels", () =>
{
   const a = L.MLRStreakAnnulus( 55, 338, 5 );
   Near( a.rInner, 13, 1e-12 );
   Near( a.rOuter, 0.9*338/5, 1e-12 );
   const b = L.MLRStreakAnnulus( 20, null, 4 );
   Near( b.rInner, 7.5, 1e-12 );
   Near( b.rOuter, 75, 1e-12 );
} );

Test( "injected two-fold streaks are masked, a weak partner through the 180-degree rule", () =>
{
   const scene = CachedScene( "streaks", { streaks: STREAKS } );
   const p = L.MLRSectorProfiles( scene.mean, scene.maps.width, scene.maps.height, scene.cx, scene.cy, { sky: scene.sky } );
   const m = L.MLRStreakMask( p, L.MLRStreakAnnulus( 20, null, HALO_F ) );
   assert.ok( m.evaluated );
   const masked = MaskedList( m.masked );
   for ( const [ a ] of STREAKS )
      assert.equal( m.masked[SectorOf( a )], 1, "streak at " + a + " degrees; masked " + masked );
   // the 2 % side of the 117/297 pair is below 3 sigma on its own
   assert.equal( m.streak[SectorOf( 297 )], 0, "297 is not a streak by its own z (" + m.z[SectorOf( 297 )] + ")" );
   assert.equal( m.streak[SectorOf( 117 )], 1 );
   // nothing far from a streak is masked
   const near = new Set();
   for ( const [ a ] of STREAKS )
      for ( const d of [ -1, 0, 1 ] )
         near.add( (SectorOf( a ) + d + 72) % 72 );
   const stray = masked.filter( s => !near.has( s ) );
   assert.ok( stray.length <= 2, "stray masked sectors " + stray );
} );

Test( "a halo without streaks or nebula masks no sector", () =>
{
   const scene = CachedScene( "clean", {} );
   const p = L.MLRSectorProfiles( scene.mean, scene.maps.width, scene.maps.height, scene.cx, scene.cy, { sky: scene.sky } );
   const m = L.MLRStreakMask( p, L.MLRStreakAnnulus( 20, null, HALO_F ) );
   assert.ok( MaskedList( m.masked ).length <= 1, "masked " + MaskedList( m.masked ) );
   assert.ok( m.binsUsed > 50 );
} );

Test( "spider angles are masked with their partners", () =>
{
   const scene = CachedScene( "clean", {} );
   const p = L.MLRSectorProfiles( scene.mean, scene.maps.width, scene.maps.height, scene.cx, scene.cy, { sky: scene.sky } );
   const m = L.MLRStreakMask( p, { rInner: 7.5, rOuter: 75, spiderAngles: [ 40.0, 129.5 ] } );
   for ( const a of [ 40.0, 129.5, 220.0, 309.5, 37.6, 42.4, 127.1, 131.9 ] )
      assert.equal( m.masked[SectorOf( a )], 1, "angle " + a );
   assert.equal( m.masked[SectorOf( 80 )], 0 );
   assert.throws( () => L.MLRStreakMask( p, {} ), /required/ );
} );

// ----------------------------------------------------------------------------
// Halo
// ----------------------------------------------------------------------------

Test( "the halo is recovered within 3 % under nebula covering 40 % of the sectors, with streaks", () =>
{
   // 40 % of the sector centres lie in the nebula wedges
   let covered = 0;
   for ( let s = 0; s < 72; ++s )
      if ( NebulaWeight( L.MLRSectorAngle( s, 72 )/DEG ) > 0.5 )
         ++covered;
   Near( covered/72, 0.40, 0.015, "nebula coverage" );

   const scene = CachedScene( "nebula", { streaks: STREAKS, nebula: true } );
   const p = L.MLRSectorProfiles( scene.mean, scene.maps.width, scene.maps.height, scene.cx, scene.cy, { sky: scene.sky } );
   const m = L.MLRStreakMask( p, L.MLRStreakAnnulus( 20, null, HALO_F ) );
   // the streaks are still masked under the nebula
   for ( const [ a ] of STREAKS )
      assert.equal( m.masked[SectorOf( a )], 1, "streak at " + a + " degrees under nebula" );
   const halo = L.MLRHaloEstimate( p, m.masked );
   assert.ok( !halo.maskIgnored );
   const e = WorstHaloError( halo, halo.halo, 60, 600 );
   assert.ok( Math.abs( e.worst ) <= 0.03, "worst halo error " + (100*e.worst).toFixed( 2 ) + " % at r = " + e.at );

   // the same data through an azimuthal median fails: the test has teeth
   const median = L.MLRHaloEstimate( p, null, { percentile: 0.5, monotone: false } );
   const em = WorstHaloError( median, median.halo, 60, 600 );
   assert.ok( Math.abs( em.worst ) > 0.10, "azimuthal median error " + em.worst );
} );

Test( "with streaks only the halo is within 1 %; the noise correction is what keeps the outer bins unbiased", () =>
{
   const scene = CachedScene( "streaks", { streaks: STREAKS } );
   const p = L.MLRSectorProfiles( scene.mean, scene.maps.width, scene.maps.height, scene.cx, scene.cy, { sky: scene.sky } );
   const m = L.MLRStreakMask( p, L.MLRStreakAnnulus( 20, null, HALO_F ) );
   const halo = L.MLRHaloEstimate( p, m.masked );
   const e = WorstHaloError( halo, halo.halo, 60, 600 );
   assert.ok( Math.abs( e.worst ) <= 0.01, "worst " + e.worst + " at " + e.at );
   const plain = L.MLRHaloEstimate( p, m.masked, { noiseZ: 0 } );
   const ep = WorstHaloError( plain, plain.halo, 60, 600 );
   assert.ok( ep.worst < -0.015, "without the noise correction the outer halo is low by " + ep.worst );
   // non-increasing where defined
   let last = Infinity;
   for ( let k = 0; k < halo.halo.length; ++k )
      if ( halo.halo[k] === halo.halo[k] )
      {
         assert.ok( halo.halo[k] <= last, "bin " + k );
         last = halo.halo[k];
      }
} );

Test( "MLRNonIncreasingFit pools adjacent violators and skips NaN", () =>
{
   const out = L.MLRNonIncreasingFit( [ 1, 3, 2, 0 ], [ 1, 1, 1, 1 ] );
   assert.deepEqual( Array.from( out ), [ 2, 2, 2, 0 ] );
   const w = L.MLRNonIncreasingFit( [ 1, NaN, 4, 5, -1 ], [ 3, 1, 1, 1, 1 ] );
   Near( w[0], 2.4, 1e-12 );   // (3 x 1 + 4 + 5)/5
   assert.ok( Number.isNaN( w[1] ) );
   Near( w[2], 2.4, 1e-12 );
   Near( w[3], 2.4, 1e-12 );
   assert.equal( w[4], -1 );
} );

Test( "too few unmasked sectors fall back to all sectors", () =>
{
   const scene = CachedScene( "clean", {} );
   const p = L.MLRSectorProfiles( scene.mean, scene.maps.width, scene.maps.height, scene.cx, scene.cy, { sky: scene.sky } );
   const mask = new Uint8Array( 72 ).fill( 1 );
   mask[3] = 0;
   const halo = L.MLRHaloEstimate( p, mask );
   assert.ok( halo.maskIgnored );
   assert.equal( halo.sectors[40], 72 );
   Near( L.MLRHaloValue( halo, 100/HALO_F )/HaloTruth( 100 ), 1, 0.03 );
} );

Test( "profiles, streak mask and halo are bit-identical on repeat", () =>
{
   const scene = CachedScene( "streaks", { streaks: STREAKS } );
   function Run()
   {
      const p = L.MLRSectorProfiles( scene.mean, scene.maps.width, scene.maps.height, scene.cx, scene.cy, { sky: scene.sky } );
      const m = L.MLRStreakMask( p, L.MLRStreakAnnulus( 20, null, HALO_F ) );
      return { p, m, h: L.MLRHaloEstimate( p, m.masked ) };
   }
   const a = Run();
   const b = Run();
   ArrayIdentical( a.p.values, b.p.values, "profiles" );
   ArrayIdentical( a.m.z, b.m.z, "z" );
   ArrayIdentical( a.h.halo, b.h.halo, "halo" );
} );

// ----------------------------------------------------------------------------
// Sky model
// ----------------------------------------------------------------------------

const SKY_W = 1200;
const SKY_H = 900;
const SKY_F = 8;
const SKY_SIGMA = 1e-3;

function SkyTruth( x, y )
{
   const u = (x - 600)/600;
   const v = (y - 450)/600;
   return 0.02 + 0.003*u - 0.002*v + 0.002*u*u - 0.001*u*v + 0.0015*v*v;
}

/*
 * Quadratic sky, noise, 300 Gaussian field stars, a nebula blob of 3 sigma
 * and a bright star with a confined halo.
 */
function SkyScene()
{
   const rng = new L.MLRRandom( 99 );
   const W = SKY_W;
   const H = SKY_H;
   const img = new Float32Array( W*H );
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         const r = Math.hypot( x - 800, y - 600 );
         img[y*W + x] = SkyTruth( x, y ) + 0.003*Math.exp( -((x - 300)*(x - 300) + (y - 250)*(y - 250))/(2*120*120) ) +
                        0.5*Math.pow( 1 + (r/10)*(r/10), -1.5 ) + rng.gaussian( 0, SKY_SIGMA );
      }
   for ( let k = 0; k < 300; ++k )
   {
      const x0 = rng.uniform( 0, W - 1 );
      const y0 = rng.uniform( 0, H - 1 );
      const peak = 0.003/Math.pow( rng.uniform( 0.003, 1 ), 1.2 );
      const s = rng.uniform( 1, 2 );
      for ( let y = Math.max( 0, Math.floor( y0 - 12 ) ); y <= Math.min( H - 1, Math.ceil( y0 + 12 ) ); ++y )
         for ( let x = Math.max( 0, Math.floor( x0 - 12 ) ); x <= Math.min( W - 1, Math.ceil( x0 + 12 ) ); ++x )
            img[y*W + x] += peak*Math.exp( -((x - x0)*(x - x0) + (y - y0)*(y - y0))/(2*s*s) );
   }
   return L.MLRBuildMaps( [ img ], W, H, SKY_F );
}

Test( "the sky model recovers a quadratic sky under stars, a halo and a nebula blob", () =>
{
   const maps = SkyScene();
   const model = L.MLRFitSkyModel( maps.suppressed[0], maps.width, maps.height,
                                   { factor: SKY_F, fullWidth: SKY_W, fullHeight: SKY_H, mask: maps.suppressedMask[0],
                                     sigmaMap: maps.sigma[0], meanMap: maps.mean[0] } );
   let worst = 0;
   let ss = 0;
   let n = 0;
   const rendered = L.MLRRenderSkyModel( model, SKY_F );
   for ( let py = 0; py < maps.height; ++py )
      for ( let px = 0; px < maps.width; ++px )
      {
         const x = L.MLRBlockCentre( px, SKY_F, SKY_W );
         const y = L.MLRBlockCentre( py, SKY_F, SKY_H );
         const e = (L.MLRSkyModelValue( model, x, y ) - SkyTruth( x, y ))/SKY_SIGMA;
         Near( rendered[py*maps.width + px], L.MLRSkyModelValue( model, x, y ), 1e-8, "render" );
         worst = Math.max( worst, Math.abs( e ) );
         ss += e*e;
         ++n;
      }
   assert.ok( Math.sqrt( ss/n ) < 0.2, "rms error " + Math.sqrt( ss/n ) + " pixel sigma" );
   assert.ok( worst < 0.5, "worst error " + worst + " pixel sigma" );
   // the 25th percentile of normal noise sits 0.674 sigma below the mean
   Near( model.levelOffset/SKY_SIGMA, 0.674, 0.05, "level offset" );
   Near( model.suppressedOffset, -model.levelOffset, 0 );
   const se = 1.3617*SKY_SIGMA/SKY_F;
   assert.ok( model.sigma > 0.8*se && model.sigma < 1.3*se, "sigma " + model.sigma/se + " block standard errors" );
   Near( model.pixelSigma/SKY_SIGMA, 1, 0.05, "pixel sigma" );

   // a plain least-squares quadratic through the mean map is pulled up
   const plain = L.MLRSolveWeightedLeastSquares( (() =>
   {
      const cols = [ [], [], [], [], [], [] ];
      for ( let py = 0; py < maps.height; ++py )
         for ( let px = 0; px < maps.width; ++px )
         {
            const u = (L.MLRBlockCentre( px, SKY_F, SKY_W ) - model.xc)/model.scale;
            const v = (L.MLRBlockCentre( py, SKY_F, SKY_H ) - model.yc)/model.scale;
            cols[0].push( 1 );
            cols[1].push( u );
            cols[2].push( v );
            cols[3].push( u*u );
            cols[4].push( u*v );
            cols[5].push( v*v );
         }
      return cols;
   })(), maps.mean[0], null );
   // at the frame centre u = v = 0, so the model is its constant term
   const naive = Math.abs( plain.x[0] - SkyTruth( model.xc, model.yc ) )/SKY_SIGMA;
   assert.ok( naive > 2*worst, "naive fit error at the centre " + naive + " sigma" );
} );

Test( "the sky model honours the exclusion mask and is deterministic", () =>
{
   const W = 400, H = 300, f = 4;
   const rng = new L.MLRRandom( 3 );
   const img = new Float32Array( W*H );
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
         img[y*W + x] = 0.05 + 1e-5*x + ((x < 100) ? 0.02 : 0) + rng.gaussian( 0, 1e-3 );
   const maps = L.MLRBuildMaps( [ img ], W, H, f );
   const exclude = new Uint8Array( maps.width*maps.height );
   for ( let py = 0; py < maps.height; ++py )
      for ( let px = 0; px < 25; ++px )
         exclude[py*maps.width + px] = 1;
   const options = { factor: f, fullWidth: W, fullHeight: H, mask: maps.suppressedMask[0], exclude, meanMap: maps.mean[0] };
   const a = L.MLRFitSkyModel( maps.suppressed[0], maps.width, maps.height, options );
   const b = L.MLRFitSkyModel( maps.suppressed[0], maps.width, maps.height, options );
   ArrayIdentical( a.coefficients, b.coefficients, "coefficients" );
   for ( const x of [ 150, 250, 399 ] )
      Near( L.MLRSkyModelValue( a, x, 150 ), 0.05 + 1e-5*x, 2e-4, "x " + x );
   assert.throws( () => L.MLRFitSkyModel( new Float32Array( 4 ).fill( NaN ), 2, 2 ), /usable pixels/ );
} );

// ----------------------------------------------------------------------------
// Star centre and core (milestone M5, design section 7.3)
// ----------------------------------------------------------------------------

const Syn = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;

Test( "saturation levels: 0.98 x the channel maximum when at least 5 pixels reach it, per channel", () =>
{
   const rng = new L.MLRRandom( 11 );
   const a = new Float32Array( 1000 );
   const b = new Float32Array( 1000 );
   for ( let k = 0; k < 1000; ++k )
   {
      a[k] = 0.8*rng.uniform();
      b[k] = 0.4*rng.uniform();
   }
   for ( let k = 0; k < 6; ++k )
      a[100 + k] = 1;          // six clipped pixels
   for ( let k = 0; k < 3; ++k )
      b[200 + k] = 0.5;        // three: not saturated
   const s = L.MLRSaturationLevels( [ a, b ], {} );
   Near( s.levels[0], 0.98, 1e-7, "channel 0" );
   assert.equal( s.levels[1], Infinity, "channel 1" );
   assert.equal( s.counts[0], 6 );
   assert.equal( s.counts[1], 3 );
   assert.ok( s.isSaturated && s.automatic );
   const given = L.MLRSaturationLevels( [ a, b ], { satLevel: [ 0.9, 0.45 ] } );
   assert.deepEqual( Array.from( given.levels ), [ 0.9, 0.45 ] );
   assert.ok( !given.automatic );
   assert.equal( L.MLRSaturationLevels( [ b ], { satLevel: 0.3 } ).levels[0], 0.3 );
   assert.ok( !L.MLRSaturationLevels( [ b ], {} ).isSaturated );
} );

/*
 * A clipped Moffat-like star at (x0, y0) with two-fold streaks, on a sky
 * with a gradient and a field star.
 */
function ClippedStar( W, H, x0, y0 )
{
   const img = new Float32Array( W*H );
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         const dx = x - x0;
         const dy = y - y0;
         const t = Math.atan2( dy, dx );
         let v = 40*Math.pow( 1 + (dx*dx + dy*dy)/2.25, -1.3 )*(1 + 0.3*Math.exp( -Math.pow( Math.sin( t - 0.5 )/0.03, 2 ) ));
         v += 0.004 + 2e-5*x - 1e-5*y;
         v += 0.05*Math.exp( -((x - x0 - 14)*(x - x0 - 14) + (y - y0 + 9)*(y - y0 + 9))/4 );
         img[y*W + x] = Math.min( 1, v );
      }
   return img;
}

Test( "point-symmetry centre: sub-pixel on a clipped star with streaks, a gradient and a field star", () =>
{
   for ( const [ x0, y0 ] of [ [ 60.37, 59.81 ], [ 61.0, 58.5 ], [ 59.74, 60.26 ] ] )
   {
      const img = ClippedStar( 121, 121, x0, y0 );
      const m = L.MLRMeasureStar( [ img ], 121, 121, Math.round( x0 ) + 3, Math.round( y0 ) - 2, {} );
      assert.ok( m.isSaturated, "saturated" );
      Near( m.x, x0, 0.1, "x of " + x0 + "," + y0 );
      Near( m.y, y0, 0.1, "y of " + x0 + "," + y0 );
      assert.ok( m.symmetry.converged );
      // rSaturated: the farthest clipped pixel from the measured centre
      let r = 0;
      for ( let k = 0; k < img.length; ++k )
         if ( img[k] >= m.levels[0] )
            r = Math.max( r, Math.hypot( (k % 121) - m.x, Math.floor( k/121 ) - m.y ) );
      Near( m.rSaturated, r, 1e-9, "rSaturated" );
      Near( m.rCore, r + 3, 1e-9, "rCore = rSaturated + 3" );
   }
} );

Test( "saturated star of the window and null scenes: centre within 0.3 px, rCore as the scene defines it", () =>
{
   for ( const [ name, seed ] of [ [ "window", 1 ], [ "window", 2 ], [ "null", 1 ] ] )
   {
      const sc = Syn.MLRStandardScene( name, { seed, keepLayers: false } );
      const t = sc.truth.star;
      const m = L.MLRMeasureStar( sc.composite, sc.width, sc.height, Math.round( t.x ) + 3, Math.round( t.y ) - 2, {} );
      const label = name + " seed " + seed;
      assert.ok( m.isSaturated, label + ": saturated" );
      Near( Math.hypot( m.x - t.x, m.y - t.y ), 0, 0.3, label + ": centre (design 7.3 target)" );
      Near( m.rSaturated, t.rSaturated, 1, label + ": rSaturated" );
      Near( m.rCore, t.rCore, 1, label + ": rCore" );
      assert.equal( m.levels.length, 3 );
   }
}, { slow: true } );

Test( "unsaturated star: started at the brightest pixel, centre within 0.3 px", () =>
{
   const sc = Syn.MLRStandardScene( "obstructed", { keepLayers: false } );
   const t = sc.truth.star;
   const m = L.MLRMeasureStar( sc.composite, sc.width, sc.height, Math.round( t.x ) - 2, Math.round( t.y ) + 1, {} );
   assert.ok( !m.isSaturated, "fewer than 5 clipped pixels: not saturated" );
   assert.equal( m.centroid, null );
   Near( Math.hypot( m.x - t.x, m.y - t.y ), 0, 0.3, "centre" );
   assert.ok( m.rCore >= 5 && m.rCore < 15, "rCore " + m.rCore );
} );

// ----------------------------------------------------------------------------
// M11g (design 7.28, D138): a flat top under the saturation level
// ----------------------------------------------------------------------------

/*
 * A 160 x 160 mono image (saturation level 1) with one star at (80.3,
 * 79.6): kind "clipped" (a Gaussian of sigma 8 clipped at 0.979 with a
 * ramp of 0.5 % across its core, noise after the clip), "gauss4" and
 * "gauss20" (unclipped, FWHM 4 and 20 px, peak 0.95), "saturated" (clipped
 * at 1, no noise inside), "constant" (a painted disc at 0.97), "half"
 * (clipped at 0.5). Returns { img, clean } (clean: without the noise).
 */
function FlatTopStar( kind )
{
   const W = 160;
   const x0 = 80.3;
   const y0 = 79.6;
   const img = new Float32Array( W*W );
   const clean = new Float64Array( W*W );
   let seed = 12345;
   const Rand = () =>
   {
      seed = (Math.imul( seed, 1103515245 ) + 12345) >>> 0;
      return seed/4294967296;
   };
   for ( let y = 0; y < W; ++y )
      for ( let x = 0; x < W; ++x )
      {
         const r2 = (x - x0)*(x - x0) + (y - y0)*(y - y0);
         let v = 0.01;
         let noisy = true;
         if ( kind === "clipped" || kind === "half" || kind === "saturated" )
         {
            const top = (kind === "half") ? 0.5 : ((kind === "saturated") ? 1 : 0.979);
            const star = 2.65*Math.exp( -r2/128 );
            if ( star > top )
            {
               v += (kind === "clipped") ? top*(1 + 0.005*((x - x0)/24)) : top - 0.01;
               noisy = kind !== "saturated";
            }
            else
               v += star;
         }
         else if ( kind === "gauss4" || kind === "gauss20" )
         {
            const sigma = ((kind === "gauss4") ? 4 : 20)/2.3548;
            v += 0.94*Math.exp( -r2/(2*sigma*sigma) );
         }
         else if ( kind === "constant" )
         {
            if ( r2 < 120 )
            {
               v = 0.97;
               noisy = false;
            }
         }
         clean[y*W + x] = v;
         // uniform noise of sigma 1e-3 (the stack's), after the clip
         img[y*W + x] = Math.min( 1, v + (noisy ? (Rand() - 0.5)*3.46e-3 : 0) );
      }
   return { img, clean, W, x0, y0 };
}

Test( "flatTopRule: a flat top for the clipped core only (centroid within 1 px, radius within 5 %); null for Gaussian stars, a saturated star, a painted patch, a core at half the level; the saturated star's measurement as without the option", () =>
{
   const levels = [ 1 ];
   const c = FlatTopStar( "clipped" );
   const ft = L.MLRStarFlatTop( [ c.img ], c.W, c.W, 81, 79, { levels, searchRadius: 6 } );
   assert.ok( ft !== null, "the clipped core" );
   Near( Math.hypot( ft.x - c.x0, ft.y - c.y0 ), 0, 1, "centroid" );
   // the expected region: the noise-free pixels within 2 % of the noise-free top
   let top = 0;
   for ( const v of c.clean )
      top = Math.max( top, v );
   let n = 0;
   for ( const v of c.clean )
      if ( v >= 0.98*top )
         ++n;
   const radius = Math.sqrt( n/Math.PI );
   assert.ok( ft.pixels >= 300 && ft.pixels <= 600, "about 400 px: " + ft.pixels );
   assert.ok( Math.abs( ft.radius/radius - 1 ) < 0.05, "radius " + ft.radius + " against " + radius );
   Near( ft.radius, Math.sqrt( ft.pixels/Math.PI ), 1e-12, "radius from the count" );
   assert.ok( ft.rCore > ft.radius, "rCore from the 10 % region" );
   for ( const kind of [ "gauss4", "gauss20", "constant", "half" ] )
   {
      const s = FlatTopStar( kind );
      assert.equal( L.MLRStarFlatTop( [ s.img ], s.W, s.W, 80, 80, { levels, searchRadius: 6 } ), null, kind );
   }
   // a truly saturated star has a flat top too (its shoulder is within 2 %
   // of the level), but under 4 times its saturated pixels (design 7.28:
   // 0.96 to 1.6 times on the eleven real stars), so it is measured as today
   {
      const s = FlatTopStar( "saturated" );
      let clipped = 0;
      for ( const v of s.img )
         if ( v >= 0.98 )
            ++clipped;
      const f = L.MLRStarFlatTop( [ s.img ], s.W, s.W, 80, 80, { levels, searchRadius: 6 } );
      assert.ok( f === null || f.pixels < 4*clipped, "saturated: " + ((f !== null) ? f.pixels : 0) + " against " + clipped );
   }
   // MLRMeasureStar: the flat top replaces the measurement of the clipped
   // core; the saturated star is measured as without the option
   const m = L.MLRMeasureStar( [ c.img ], c.W, c.W, 81, 79, { levels, flatTop: true, searchRadius: 6 } );
   assert.ok( m.isSaturated && m.flatTop !== null && m.flatTop.pixels === ft.pixels, "the clipped core from its flat top" );
   Near( Math.hypot( m.x - c.x0, m.y - c.y0 ), 0, 1, "measured centre" );
   assert.equal( L.MLRMeasureStar( [ c.img ], c.W, c.W, 81, 79, { levels } ).flatTop, undefined, "no option: no field" );
   const sat = FlatTopStar( "saturated" );
   const a = L.MLRMeasureStar( [ sat.img ], sat.W, sat.W, 81, 79, { levels } );
   const b = L.MLRMeasureStar( [ sat.img ], sat.W, sat.W, 81, 79, { levels, flatTop: true } );
   assert.equal( b.flatTop, null );
   delete b.flatTop;
   assert.equal( JSON.stringify( b ), JSON.stringify( a ), "the saturated star bit for bit" );
} );

// ----------------------------------------------------------------------------
// EOF MLRLocal.test.js - Released 2026-11-29
