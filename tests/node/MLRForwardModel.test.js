// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRForwardModel.test.js - Released 2026-11-29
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
 * Tests of src/core/MLRForwardModel.js (milestone M2): the geometry of
 * design section 4 against the published numbers of R5 (Sirius, window
 * class) and R3 (cover-glass class), the order classes and the reflectors.
 *
 * Tolerances follow the precision of the published figures: R5 quotes h and
 * lambda to 0.01, R3's table is rounded to whole pixels (0.5 px), and the
 * R5 IC2220 and section 4.3 figures are rounded to 10 px (5 px).
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const F = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRForwardModel.js" ) ).context;

const HALPHA_UM = 0.65628;
const OIII_UM = 0.5007;
const SII_UM = 0.6724;

// ----------------------------------------------------------------------------
// Plate map and basic optics
// ----------------------------------------------------------------------------

Test( "the plate map and its inverse are inverse; NA gives R0 = K/(2N) exactly", () =>
{
   const K = 4110.08;
   for ( const [ a, b ] of [ [ 0, 0 ], [ 0.2, -0.1 ], [ -0.6, 0.5 ], [ 0.01, 0.9 ] ] )
   {
      const p = F.MLRPlateMap( a, b, K );
      const q = F.MLRInversePlateMap( p.x, p.y, K );
      Near( q.a, a, 1e-12, "a" );
      Near( q.b, b, 1e-12, "b" );
   }
   assert.equal( F.MLRPlateMap( 0.8, 0.6, K ), null, "a^2 + b^2 = 1 does not propagate" );
   for ( const N of [ 2, 4, 6.08, 10 ] )
   {
      const NA = F.MLRNumericalAperture( N );
      Near( F.MLRFocalRatioFromNA( NA ), N, 1e-12, "N round trip" );
      Near( F.MLRPlateMap( NA, 0, K ).x, K/(2*N), 1e-9, "edge of the on-axis zero order" );
      Near( F.MLRPupilRadiusOnAxis( K, NA, 1 ), F.MLRZeroOrderRadius( K, N ), 1e-9, "pupil radius 1" );
   }
} );

Test( "pitch is XPIXSZ/XBINNING and sImg is pitch x binning / resample scale", () =>
{
   Near( F.MLRNativePitch( 7.52, 2 ), 3.76, 1e-12, "IC2220 header" );
   Near( F.MLRNativePitch( 3.76, 1 ), 3.76, 1e-12, "Sirius header" );
   Near( F.MLRNativePitch( 3.76, 2, false ), 3.76, 1e-12, "a writer that stores the unbinned size" );
   Near( F.MLRImageSampling( 3.76, 2, 1 ), 7.52, 1e-12, "binned" );
   Near( F.MLRImageSampling( 3.76, 2, 2 ), 3.76, 1e-12, "binned, then up-sampled 2x" );
   Near( F.MLRImageSampling( 3.76 ), 3.76, 1e-12, "defaults" );
} );

// ----------------------------------------------------------------------------
// R5: Sirius, window class
// ----------------------------------------------------------------------------

Test( "R5 Sirius: R0 338 px at N 6.08 and 3.76 um gives h 7.73 mm, and back", () =>
{
   const phys = F.MLRPhysicalFromPixel( { R0: 338, N: 6.08, pitchUm: 3.76, binning: 1 } );
   Near( phys.hMm, 7.73, 0.005, "h" );
   Near( phys.K, 2*6.08*338, 1e-9, "K = 2 N R0" );
   const px = F.MLRPixelFromPhysical( { hMm: 7.73, N: 6.08, pitchUm: 3.76, binning: 1 } );
   Near( px.R0, 338, 0.5, "R0 from h" );
} );

Test( "R5 Sirius: S 868 px gives lambdaEff 0.78 um on the inner face, 0.66 um on the 9.15 mm face", () =>
{
   const inner = F.MLRPhysicalFromPixel( { R0: 338, S: 868, N: 6.08, pitchUm: 3.76, binning: 1 } );
   Near( inner.lambdaUm, 0.78, 0.005, "lambda, inner face" );
   Near( inner.s, inner.lambdaUm/3.76, 1e-12, "s = lambda/p" );
   // the same spacing read against the outer face (h 9.15 mm, R0 400 px)
   const Kouter = F.MLRPlateConstant( 9.15, 3.76 );
   const sOuter = F.MLRGratingSineFromSpacing( 868, Kouter );
   Near( sOuter*3.76, 0.66, 0.005, "lambda, outer face" );
   // and forwards: lambda 0.777 um at h 7.727 mm reproduces S
   const px = F.MLRPixelFromPhysical( { hMm: inner.hMm, lambdaUm: inner.lambdaUm, N: 6.08, pitchUm: 3.76, binning: 1 } );
   Near( px.S, 868, 1e-9, "S round trip" );
   Near( px.R0, 338, 1e-9, "R0 round trip" );
} );

Test( "R5 Sirius: the 2 mm window predicts the outer face at 396 px (measured 400, R5 section 4)", () =>
{
   const faces = F.MLRWindowFaceHeights( 7.73, 2.0, 1.52 );
   Near( faces.outerMm, 7.73 + 2/1.52, 1e-12, "outer height" );
   const R0outer = F.MLRPixelFromPhysical( { hMm: faces.outerMm, N: 6.08, pitchUm: 3.76, sImgUm: 3.76 } ).R0;
   Near( R0outer, 396, 0.5, "predicted outer R0" );
   // design section 4.4 calls this "within about 1 %": it is 4.3 px, 1.1 %
   Near( 400 - R0outer, 4.3, 0.05, "short of the measured 400 px" );
   // the 9.15 mm face that R5 measured
   Near( F.MLRPixelFromPhysical( { hMm: 9.15, N: 6.08, pitchUm: 3.76, sImgUm: 3.76 } ).R0, 400, 0.5, "9.15 mm" );
} );

Test( "R5 Sirius: the 34.7 px offset is a 0.48 degree chief ray, and the offset round-trips", () =>
{
   const K = 2*6.08*338;
   const t = F.MLRTiltFromOffset( 34.3, -5.5, K );
   const back = F.MLROffsetFromTilt( t.a, t.b, K );
   Near( back.x, 34.3, 1e-9, "dx" );
   Near( back.y, -5.5, 1e-9, "dy" );
   Near( Math.asin( Math.hypot( t.a, t.b ) )*180/Math.PI, 0.48, 0.005, "angle" );
   // paraxial (dx, dy)/K differs by under 0.01 %
   Near( t.a, 34.3/K, 1e-4*34.3/K, "paraxial agreement" );
} );

Test( "R5 IC2220 reading A: S 843 px binned 2x2 in Halpha gives h 17.9 mm and a 700 px annulus with a 270 px hole", () =>
{
   const p = F.MLRNativePitch( 7.52, 2 );
   const sImg = F.MLRImageSampling( p, 2, 1 );
   const s = F.MLRGratingSine( HALPHA_UM, p );
   const K = F.MLRPlateConstantFromSpacing( 843, s );
   const h = F.MLRHeightFromPlateConstant( K, sImg );
   Near( h, 17.9, 0.05, "h" );
   Near( 2*s/Math.sqrt( 1 - s*s ), 0.3544, 0.0005, "R5's 0.3544 factor" );
   const N = 3456.5415/508;
   Near( N, 6.80, 0.005, "CDK20 focal ratio" );
   const diameter = 2*F.MLRZeroOrderRadius( K, N );
   Near( diameter, 700, 5, "2h/N" );
   Near( 0.39*diameter, 270, 5, "hole at 39 % obstruction" );
} );

// ----------------------------------------------------------------------------
// R3: cover-glass class
// ----------------------------------------------------------------------------

/*
 * R3 section 1 table, 3.8 um sensor, on-axis star: order distances from the
 * star for Halpha (1,0), (1,1), (2,0), OIII (1,0), SII (1,0), and zero-order
 * disc diameters at f/4, f/5, f/7.
 */
const R3_TABLE = [
   { hMm: 0.45,  values: [ 42, 60, 87, 31, 43, 59, 47, 34 ] },
   { hMm: 0.60,  values: [ 55, 80, 116, 42, 57, 79, 63, 45 ] },
   { hMm: 1.025, values: [ 95, 136, 199, 72, 97, 135, 108, 77 ] }
];

Test( "R3 cover-glass table reproduced within 0.5 px", () =>
{
   const pitch = 3.8;
   const labels = [ "Ha (1,0)", "Ha (1,1)", "Ha (2,0)", "OIII (1,0)", "SII (1,0)", "dia f/4", "dia f/5", "dia f/7" ];
   let worst = 0;
   for ( const row of R3_TABLE )
   {
      const at = ( lambda, m, n, N ) =>
      {
         const g = F.MLRGeometryFromPhysical( { hMm: row.hMm, lambdaUm: lambda, N: N || 5, pitchUm: pitch, sImgUm: pitch } );
         const p = F.MLROrderPosition( m, n, g, 0, 0 );
         return Math.hypot( p.x, p.y );
      };
      const K = F.MLRPlateConstant( row.hMm, pitch );
      const computed = [
         at( HALPHA_UM, 1, 0 ), at( HALPHA_UM, 1, 1 ), at( HALPHA_UM, 2, 0 ), at( OIII_UM, 1, 0 ), at( SII_UM, 1, 0 ),
         2*F.MLRZeroOrderRadius( K, 4 ), 2*F.MLRZeroOrderRadius( K, 5 ), 2*F.MLRZeroOrderRadius( K, 7 )
      ];
      for ( let i = 0; i < computed.length; ++i )
      {
         Near( computed[i], row.values[i], 0.5, "h " + row.hMm + " mm, " + labels[i] );
         worst = Math.max( worst, Math.abs( computed[i] - row.values[i] ) );
      }
   }
   assert.ok( worst > 0.3, "the table is rounded, so some residuals approach 0.5 px (worst " + worst.toFixed( 2 ) + ")" );
} );

Test( "R3: a 1 degree chief ray moves the 0.60 mm lattice 5.5 px and the 1.025 mm lattice 9.4 px", () =>
{
   const a0 = Math.sin( Math.PI/180 );
   for ( const [ h, expected ] of [ [ 0.60, 5.5 ], [ 1.025, 9.4 ] ] )
   {
      const g = F.MLRGeometryFromPhysical( { hMm: h, lambdaUm: HALPHA_UM, N: 5, pitchUm: 3.8, sImgUm: 3.8 } );
      const z = F.MLROrderPosition( 0, 0, g, a0, 0 );
      Near( z.x, expected, 0.05, "zero order, h " + h );
      // every order moves the same way, by about the same amount
      const p0 = F.MLROrderPosition( 1, 0, g, 0, 0 );
      const p1 = F.MLROrderPosition( 1, 0, g, a0, 0 );
      assert.ok( p1.x - p0.x > expected, "first order moves at least as much" );
   }
} );

Test( "design section 4.3: R0 ranges of the reflector classes at f/6 and 3.76 um", () =>
{
   const R0 = h => F.MLRPixelFromPhysical( { hMm: h, N: 6, pitchUm: 3.76, sImgUm: 3.76 } ).R0;
   Near( R0( 0.3 ), 13, 0.5, "cover glass, low" );
   Near( R0( 1.5 ), 66, 0.5, "cover glass, high" );
   Near( R0( 5 ), 220, 5, "window, low" );
   Near( R0( 12 ), 530, 5, "window, high" );
   Near( R0( 10 ), 440, 5, "filter, low" );
   Near( R0( 25 ), 1100, 10, "filter, high" );
   assert.deepEqual( Array.from( F.MLRReflectorClassesForHeight( 0.6 ) ), [ "coverGlass" ] );
   assert.deepEqual( Array.from( F.MLRReflectorClassesForHeight( 7.73 ) ), [ "window" ] );
   assert.deepEqual( Array.from( F.MLRReflectorClassesForHeight( 11 ) ), [ "window", "filter" ] );
   assert.deepEqual( Array.from( F.MLRReflectorClassesForHeight( 17.9 ) ), [ "filter" ] );
   assert.equal( F.MLRDefaultMaxOrder( "coverGlass" ), 3 );
   assert.equal( F.MLRDefaultMaxOrder( "windowOuter" ), 2 );
   assert.equal( F.MLRDefaultMaxOrder( "other" ), 2 );
} );

// ----------------------------------------------------------------------------
// Grid shape, rotation, order classes
// ----------------------------------------------------------------------------

Test( "the grid is hyperbolic: order positions follow the exact map, and evanescent orders vanish", () =>
{
   const g = F.MLRGeometryFromPixel( { R0: 338, S: 868, N: 6.08 } );
   const p10 = F.MLROrderPosition( 1, 0, g, 0, 0 );
   const p20 = F.MLROrderPosition( 2, 0, g, 0, 0 );
   const p11 = F.MLROrderPosition( 1, 1, g, 0, 0 );
   Near( p10.x, 868, 1e-9, "(1,0) at S" );
   Near( p10.y, 0, 1e-12, "(1,0) on the axis" );
   assert.ok( p20.x > 2*868, "(2,0) beyond twice the first-order spacing" );
   Near( p20.x, g.K*2*g.s/Math.sqrt( 1 - 4*g.s*g.s ), 1e-9, "(2,0)" );
   Near( p11.x, g.K*g.s/Math.sqrt( 1 - 2*g.s*g.s ), 1e-9, "(1,1)" );
   assert.ok( p11.x > p10.x, "the diagonal order is pushed outwards" );
   // s near 0.4: (3,0) has |a| > 1
   const wide = F.MLRGeometryFromPixel( { R0: 30, S: 100, s: 0.4 } );
   assert.notEqual( F.MLROrderPosition( 2, 0, wide, 0, 0 ), null );
   assert.equal( F.MLROrderPosition( 3, 0, wide, 0, 0 ), null );
} );

Test( "lattice rotation turns the orders about the tilt, not the tilt itself", () =>
{
   const phi = 0.1;
   const g0 = F.MLRGeometryFromPixel( { R0: 338, S: 868, N: 6.08 } );
   const g = F.MLRGeometryFromPixel( { R0: 338, S: 868, N: 6.08, phi } );
   const p = F.MLROrderPosition( 1, 0, g, 0, 0 );
   Near( Math.atan2( p.y, p.x ), phi, 1e-12, "(1,0) direction" );
   Near( Math.hypot( p.x, p.y ), 868, 1e-9, "(1,0) distance" );
   const z0 = F.MLROrderPosition( 0, 0, g0, 0.01, 0.002 );
   const z = F.MLROrderPosition( 0, 0, g, 0.01, 0.002 );
   Near( z.x, z0.x, 1e-12, "zero order unchanged" );
   Near( z.y, z0.y, 1e-12, "zero order unchanged" );
} );

Test( "order classes: five for maxOrder 2, nine for 3, and every order in exactly one", () =>
{
   for ( const M of [ 1, 2, 3, 4 ] )
   {
      const classes = F.MLROrderClasses( M );
      assert.equal( classes.length, F.MLROrderClassCount( M ), "count, maxOrder " + M );
      const seen = new Map();
      for ( const c of classes )
         for ( const [ m, n ] of c.orders )
         {
            const key = m + "," + n;
            assert.ok( !seen.has( key ), "order " + key + " in two classes" );
            seen.set( key, c.id );
            assert.equal( Math.max( Math.abs( m ), Math.abs( n ) ), c.i );
            assert.equal( Math.min( Math.abs( m ), Math.abs( n ) ), c.j );
         }
      assert.equal( seen.size, (2*M + 1)*(2*M + 1) - 1, "all orders but (0,0)" );
   }
   const two = F.MLROrderClasses( 2 );
   assert.deepEqual( Array.from( two, c => c.id ), [ "1,0", "1,1", "2,0", "2,1", "2,2" ] );
   assert.deepEqual( Array.from( two, c => c.orders.length ), [ 4, 4, 4, 8, 4 ] );
   assert.equal( F.MLROrderClasses( 3 ).length, 9 );
   assert.throws( () => F.MLROrderClasses( 0 ) );
} );

// ----------------------------------------------------------------------------
// Geometry from pixel space, passband, reflectors
// ----------------------------------------------------------------------------

Test( "geometry from pixel space: with N, or with s when N is unknown, give the same K and NA", () =>
{
   const withN = F.MLRGeometryFromPixel( { R0: 338, S: 868, N: 6.08 } );
   const withS = F.MLRGeometryFromPixel( { R0: 338, S: 868, s: withN.s } );
   Near( withS.K, withN.K, 1e-6, "K" );
   Near( withS.NA, withN.NA, 1e-12, "NA" );
   Near( withN.S, 868, 1e-9, "S" );
   assert.equal( withN.passbandSamples, 1, "no band: one sample" );
   assert.equal( F.MLRGeometryFromPixel( { R0: 338, S: 868, N: 6.08, band: 0.1 } ).passbandSamples, 5 );
   assert.equal( F.MLRGeometryFromPixel( { R0: 338, S: 868, N: 6.08, band: 0.02 } ).passbandSamples, 1 );
   assert.throws( () => F.MLRGeometryFromPixel( { R0: 338, S: 868 } ), /needs N/ );
   const forced = F.MLRGeometryFromPixel( { R0: 338, S: 868, N: 6.08, discRadiusOverride: 195 } );
   Near( F.MLRPupilRadiusOnAxis( forced.K, forced.latticeNA, 1 ), 195, 1e-9, "disc radius override" );
   Near( forced.K, withN.K, 1e-9, "override keeps K" );
} );

Test( "passband samples: equal weights summing to 1, centred on lambdaEff, spanning the band", () =>
{
   const p = F.MLRPassbandSamples( 0.1, 5 );
   assert.equal( p.factors.length, 5 );
   let sw = 0;
   let swf = 0;
   for ( let k = 0; k < 5; ++k )
   {
      sw += p.weights[k];
      swf += p.weights[k]*p.factors[k];
   }
   Near( sw, 1, 1e-15, "weights" );
   Near( swf, 1, 1e-15, "mean factor" );
   Near( p.factors[0], 0.96, 1e-15, "first sub-band centre" );
   Near( p.factors[4], 1.04, 1e-15, "last sub-band centre" );
   const narrow = F.MLRPassbandSamples( 0, 5 );
   assert.equal( narrow.factors.length, 1, "zero band: one sample" );
   assert.equal( narrow.factors[0], 1 );
} );

Test( "reflectors: constructor defaults, validation and physical seeding", () =>
{
   const r = F.MLRNewReflector( { id: "windowInner", kind: "windowInner", R0: 338, lattice: { S: 868 } } );
   assert.equal( r.zeroOrder, true );
   assert.equal( r.source, "user" );
   assert.equal( r.lattice.maxOrder, 2 );
   assert.equal( r.lattice.tiedTo, null );
   assert.equal( r.lattice.band, 0 );
   assert.deepEqual( Array.from( F.MLRValidateReflector( r ) ), [] );
   assert.equal( F.MLRNewReflector( { id: "c", kind: "coverGlass", R0: 20, lattice: {} } ).lattice.maxOrder, 3 );
   assert.throws( () => F.MLRNewReflector( { id: "x", kind: "lens" } ), /unknown kind/ );
   assert.throws( () => F.MLRNewReflector( { id: "x", R0: -1 } ), /R0/ );
   assert.throws( () => F.MLRNewReflector( { id: "x", zeroOrder: false } ), /neither/ );
   assert.ok( F.MLRValidateReflector( { id: "x", kind: "other", R0: 1, zeroOrder: true, source: "fit",
                                        lattice: { S: 10, s: 1.5, band: 0, maxOrder: 2, tiedTo: null, discRadiusOverride: null } } ).length > 0,
              "s >= 1 is rejected" );
   // JSON round trip keeps a valid reflector valid
   assert.deepEqual( Array.from( F.MLRValidateReflector( JSON.parse( JSON.stringify( r ) ) ) ), [] );

   const instrument = { pitchUm: 3.76, binning: 1, resampleScale: 1, focalRatio: 6.08, obstruction: 0 };
   const seeded = F.MLRReflectorFromHeight( { id: "windowInner", kind: "windowInner", hMm: 7.727, lambdaUm: 0.777 }, instrument );
   Near( seeded.R0, 338, 0.1, "R0" );
   Near( seeded.lattice.S, 868, 0.5, "S" );
   assert.equal( seeded.source, "profile" );
   const noN = F.MLRReflectorFromHeight( { id: "f", kind: "filter", hMm: 17.9 }, { pitchUm: 3.76, binning: 2 } );
   assert.equal( noN.R0, null, "no focal ratio: no R0" );
   assert.equal( noN.lattice.S, null, "no wavelength: no S" );
} );

Test( "reflector geometry: a lattice tied to the inner face takes its K from that face", () =>
{
   const instrument = { pitchUm: 3.76, binning: 1, focalRatio: 6.08, obstruction: 0 };
   const inner = F.MLRNewReflector( { id: "windowInner", kind: "windowInner", R0: 338 } );
   const outer = F.MLRNewReflector( { id: "windowOuter", kind: "windowOuter", R0: 400, lattice: { S: 868, tiedTo: "windowInner" } } );
   const list = [ inner, outer ];
   const g = F.MLRReflectorGeometry( outer, list, instrument );
   Near( g.zero.K, 2*6.08*400, 1e-9, "outer zero order" );
   Near( g.lattice.K, 2*6.08*338, 1e-9, "lattice tied to the inner face" );
   Near( g.lattice.s*3.76, 0.777, 0.001, "inner-face reading of lambda" );
   const free = F.MLRNewReflector( { id: "windowOuter", kind: "windowOuter", R0: 400, lattice: { S: 868 } } );
   Near( F.MLRReflectorGeometry( free, list, instrument ).lattice.s*3.76, 0.66, 0.005, "outer-face reading" );
   assert.equal( F.MLRReflectorGeometry( inner, list, instrument ).lattice, null, "no lattice" );
   const bad = F.MLRNewReflector( { id: "b", R0: 400, lattice: { S: 868, tiedTo: "nope" } } );
   assert.throws( () => F.MLRReflectorGeometry( bad, list, instrument ), /unknown reflector/ );
   // N unknown: the grating sine supplies K for the lattice and the zero order
   const own = F.MLRNewReflector( { id: "o", R0: 338, lattice: { S: 868, s: 0.2066 } } );
   const gs = F.MLRReflectorGeometry( own, [ own ], { pitchUm: 3.76, binning: 1, obstruction: 0 } );
   Near( gs.lattice.K, 4110, 2, "K from S and s" );
   Near( gs.zero.K, gs.lattice.K, 1e-9, "zero order shares it" );
} );

Test( "user-facing reflector kinds leave out the cover-glass class (v1); validation still knows it", () =>
{
   assert.deepEqual( Array.from( F.MLR_USER_REFLECTOR_KINDS ), [ "windowInner", "windowOuter", "filter", "other" ] );
   for ( const k of F.MLR_USER_REFLECTOR_KINDS )
      assert.ok( F.MLR_REFLECTOR_KINDS.indexOf( k ) >= 0, k );
   assert.ok( F.MLR_REFLECTOR_KINDS.indexOf( "coverGlass" ) >= 0 );
} );

// ----------------------------------------------------------------------------
// Published test vectors (M9b: design 9.2 "height from spacing", R11; R13
// section 5 item 3, the steep-angle vectors of a forum thread)
// ----------------------------------------------------------------------------

/*
 * The tolerance of a published ladder radius whose inputs are rounded: the
 * sensitivity of X_m = K m s/sqrt( 1 - m^2 s^2 ) to half a unit of the last
 * digit of K and of s, plus half a unit of the printed radius. Near the
 * cut-off (m s close to 1) the rounding of s alone moves a radius by tenths
 * of a pixel, which is the only reason the outer orders get a wider band.
 */
function LadderTolerance( K, s, m, dK, ds, dX )
{
   const t = m*s;
   const g = 1 - t*t;
   const dXdK = t/Math.sqrt( g );
   const dXds = K*m/Math.pow( g, 1.5 );
   return Math.abs( dXdK )*dK + Math.abs( dXds )*ds + dX;
}

Test( "height from spacing (R11's worked example): 963.3475 px at 5.4 um and 656 nm is h 21.2524 mm, and back", () =>
{
   const s = 0.656/5.4;
   const K = F.MLRPlateConstantFromSpacing( 963.3475, s );
   Near( s, 0.121481, 5e-7, "s" );
   Near( K, 7871.26, 0.005, "K" );
   Near( F.MLRHeightFromPlateConstant( K, 5.4 ), 21.2524, 1e-4, "h (mm)" );
   Near( F.MLRFirstOrderSpacing( K, s ), 963.3475, 1e-3, "first-order spacing back" );
   // the spreadsheet's own form: h = ( X1 p/2 )/tan( asin( lambda/p ) )
   Near( (963.3475*5.4/2)/Math.tan( Math.asin( s ) )/1000, 21.2524, 1e-4, "closed form" );
} );

Test( "steep-angle ladders (R13): published order radii at direction cosines to 0.97; no order beyond the cut-off", () =>
{
   const sets = [
      { K: 274.42, s: 0.139535, dK: 0.005, ds: 5e-7, radii: { 1: 38.67, 2: 79.75, 3: 126.49, 4: 184.59, 5: 267.24 } },
      { K: 180.15, s: 0.091603, dK: 0.005, ds: 5e-7, radii: { 1: 16.57, 8: 194.03 } },
      { K: 166.154, s: 0.092308, dK: 0.0005, ds: 5e-7, radii: { 9: 247.99 }, none: 11 },
      { K: 641.221, s: 0.096947, dK: 0.0005, ds: 5e-7,
        radii: { 1: 62.46, 2: 126.73, 3: 194.92, 4: 269.77, 5: 355.36, 6: 458.54, 7: 592.46, 8: 787.81, 9: 1145.11,
                 10: 2534.96 }, none: 11 }
   ];
   for ( const set of sets )
   {
      for ( const [ key, X ] of Object.entries( set.radii ) )
      {
         const m = Number( key );
         Near( F.MLRLadderRadius( set.K, set.s, m ), X, LadderTolerance( set.K, set.s, m, set.dK, set.ds, 0.005 ),
               "K " + set.K + ", s " + set.s + ", order " + m );
      }
      if ( set.none !== undefined )
      {
         assert.ok( Number.isNaN( F.MLRLadderRadius( set.K, set.s, set.none ) ), "order " + set.none + " does not propagate" );
         assert.equal( F.MLRPlateMap( set.none*set.s, 0, set.K ), null, "no plate-map point beyond direction cosine 1" );
      }
   }
} );

Test( "the crossing identity of the hyperbola family holds on the diagonals; (3,2) and (7,4) of R13's geometry", () =>
{
   const K = 641.221;
   const s = 0.096947;
   for ( let m = -7; m <= 7; ++m )
      for ( let n = -7; n <= 7; ++n )
      {
         const p = F.MLRPlateMap( m*s, n*s, K );
         if ( p === null )
            continue;
         const X2 = p.x*p.x;
         const Y2 = p.y*p.y;
         const scale = Math.max( 1, X2*(1 + K*K) );
         Near( X2*(1 - m*m*s*s), m*m*s*s*(K*K + Y2), 1e-9*scale, "x identity (" + m + "," + n + ")" );
         Near( Y2*(1 - n*n*s*s), n*n*s*s*(K*K + X2), 1e-9*scale, "y identity (" + m + "," + n + ")" );
      }
   // the published points, inputs rounded to the printed digits: K to 5e-4
   // and s to 5e-7 move (7,4) by about 0.01 px
   const p32 = F.MLRPlateMap( 3*s, 2*s, K );
   const p74 = F.MLRPlateMap( 7*s, 4*s, K );
   Near( p32.x, 199.049, 0.003, "(3,2) x" );
   Near( p32.y, 132.699, 0.003, "(3,2) y" );
   Near( p74.x, 697.612, 0.015, "(7,4) x" );
   Near( p74.y, 398.636, 0.015, "(7,4) y" );
} );

Test( "negative vector (R13): a ladder in equal steps of angle is not the plate map", () =>
{
   const K = 274.42;
   const s = 0.139535;
   const theta = Math.asin( s );
   // equal angle steps give K tan( m theta ): 172.03 px at order 4, where the
   // plate map gives 184.59 px
   const equalAngle = K*Math.tan( 4*theta );
   Near( equalAngle, 172.03, 0.01, "the equal-angle ladder as published" );
   assert.ok( Math.abs( F.MLRLadderRadius( K, s, 4 ) - equalAngle ) > 10, "the map is not the equal-angle ladder" );
   assert.ok( Math.abs( F.MLRLadderRadius( K, s, 1 ) - K*Math.tan( theta ) ) < 1e-9, "they agree at the first order only" );
} );

// ----------------------------------------------------------------------------
// EOF MLRForwardModel.test.js - Released 2026-11-29
