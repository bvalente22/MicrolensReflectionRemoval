// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRRenderer.test.js - Released 2026-11-29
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
 * Tests of src/core/MLRRenderer.js (milestone M2): flux conservation of
 * filled and annular discs on full and reduced grids, edges, tiles, the
 * passband smear, the lattice basis and determinism.
 *
 * The off-axis reference areas are computed here by point-sampling the pupil
 * condition |(a,b)(x) - c| <= NA on a fine grid, independently of the
 * renderer's edge ramps.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near, ArrayIdentical } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const R = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRenderer.js" ) ).context;

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

function Sum( image )
{
   let s = 0;
   for ( let k = 0; k < image.length; ++k )
      s += image[k];
   return s;
}

/*
 * Flux of a reduced image in full-resolution pixel units.
 */
function Flux( image, tile )
{
   return Sum( image )*tile.scale*tile.scale;
}

/*
 * A tile of the given scale whose reduced pixels cover the full-resolution
 * square [cx - half, cx + half]^2.
 */
function TileAround( cx, cy, half, scale )
{
   const x0 = Math.floor( (cx - half)/scale );
   const y0 = Math.floor( (cy - half)/scale );
   const n = Math.ceil( 2*half/scale ) + 2;
   return R.MLRNewTile( x0, y0, n, n, scale );
}

/*
 * Area and centroid (relative to the star) of the pupil set of
 * ReferenceArea(), by the same point sampling.
 */
function ReferenceMoments( K, NA, ca, cb, halfBox, step )
{
   const c = R.MLRPlateMap( ca, cb, K );
   let count = 0;
   let sx = 0;
   let sy = 0;
   for ( let y = c.y - halfBox; y <= c.y + halfBox; y += step )
      for ( let x = c.x - halfBox; x <= c.x + halfBox; x += step )
      {
         const r = Math.sqrt( x*x + y*y + K*K );
         if ( Math.hypot( x/r - ca, y/r - cb ) <= NA )
         {
            ++count;
            sx += x;
            sy += y;
         }
      }
   return { area: count*step*step, x: sx/count, y: sy/count };
}

/*
 * Area in full-resolution pixels of the set { X : |(a,b)(X) - (ca,cb)| <= NA }
 * (minus the hole |...| < epsilon NA), by point sampling with the given step
 * over a box about the plate-mapped centre.
 */
function ReferenceArea( K, NA, ca, cb, epsilon, halfBox, step )
{
   const c = R.MLRPlateMap( ca, cb, K );
   let count = 0;
   for ( let y = c.y - halfBox; y <= c.y + halfBox; y += step )
      for ( let x = c.x - halfBox; x <= c.x + halfBox; x += step )
      {
         const r = Math.sqrt( x*x + y*y + K*K );
         const d = Math.hypot( x/r - ca, y/r - cb )/NA;
         if ( d <= 1 && !(epsilon > 0 && d < epsilon) )
            ++count;
      }
   return count*step*step;
}

const SIRIUS = { x: 5405.2, y: 3007.6, a0: 0, b0: 0 };

// ----------------------------------------------------------------------------
// Flux conservation
// ----------------------------------------------------------------------------

Test( "filled on-axis discs conserve flux within 1 % (R0 5 to 60 px, full resolution)", () =>
{
   for ( const R0 of [ 5, 13, 20, 60 ] )
   {
      const g = R.MLRGeometryFromPixel( { R0, N: 5 } );
      const star = { x: 100.3, y: 99.6 };
      const tile = TileAround( star.x, star.y, R0 + 10, 1 );
      const img = R.MLRRenderZeroOrder( tile, star, g );
      const expected = Math.PI*R0*R0;
      Near( Flux( img, tile )/expected, 1, 0.01, "R0 " + R0 );
   }
} );

Test( "annular (obstructed) discs conserve flux within 1 %", () =>
{
   for ( const [ R0, epsilon ] of [ [ 20, 0.39 ], [ 60, 0.39 ], [ 60, 0.6 ] ] )
   {
      const g = R.MLRGeometryFromPixel( { R0, N: 6.8, epsilon } );
      const star = { x: 200.5, y: 180.25 };
      const tile = TileAround( star.x, star.y, R0 + 10, 1 );
      const img = R.MLRRenderZeroOrder( tile, star, g );
      const Rh = R.MLRPupilRadiusOnAxis( g.K, g.NA, epsilon );
      // the exact hole radius differs from epsilon R0 by about NA^2 (1 - epsilon^2)/2
      Near( Rh/(epsilon*R0), 1 - g.NA*g.NA*(1 - epsilon*epsilon)/2, 1e-5, "hole radius is close to epsilon R0" );
      const expected = Math.PI*(R0*R0 - Rh*Rh);
      Near( Flux( img, tile )/expected, 1, 0.01, "R0 " + R0 + ", epsilon " + epsilon );
      // the centre is empty
      const ic = Math.round( star.x/tile.scale - tile.x0 );
      const jc = Math.round( star.y/tile.scale - tile.y0 );
      assert.equal( img[jc*tile.width + ic], 0, "hole" );
   }
} );

Test( "window-class discs on reduced grids conserve flux within 1 % (Sirius 338 px; obstructed 7x7 binned)", () =>
{
   for ( const [ scale, epsilon ] of [ [ 8, 0 ], [ 4, 0 ], [ 8, 0.39 ], [ 3, 0.39 ] ] )
   {
      const g = R.MLRGeometryFromPixel( { R0: 338, N: 6.08, epsilon } );
      const tile = TileAround( SIRIUS.x, SIRIUS.y, 360, scale );
      const img = R.MLRRenderZeroOrder( tile, SIRIUS, g );
      const Rh = R.MLRPupilRadiusOnAxis( g.K, g.NA, epsilon );
      Near( Flux( img, tile )/(Math.PI*(338*338 - Rh*Rh)), 1, 0.01, "scale " + scale + ", epsilon " + epsilon );
   }
} );

Test( "off-axis and first-order discs (elliptical) match a point-sampled reference area within 1 %", () =>
{
   const g = R.MLRGeometryFromPixel( { R0: 338, S: 868, N: 6.08 } );
   const tilt = R.MLRTiltFromOffset( 34.3, -5.5, g.K );
   const star = { x: SIRIUS.x, y: SIRIUS.y, a0: tilt.a, b0: tilt.b };
   const scale = 4;
   // zero order, tilted
   const tz = TileAround( star.x + 34.3, star.y - 5.5, 380, scale );
   const z = R.MLRRenderZeroOrder( tz, star, g );
   const refZ = ReferenceArea( g.K, g.NA, tilt.a, tilt.b, 0, 360, 0.5 );
   Near( Flux( z, tz )/refZ, 1, 0.01, "tilted zero order" );
   // orders (1,0) and (2,1), tilted
   for ( const [ m, n ] of [ [ 1, 0 ], [ 2, 1 ] ] )
   {
      const d = R.MLROrderDirection( m, n, g.s, tilt.a, tilt.b, 0 );
      const c = R.MLRPlateMap( d.a, d.b, g.K );
      const half = 520;
      const t = TileAround( star.x + c.x, star.y + c.y, half, scale );
      const img = R.MLRRenderOrder( t, star, g, m, n );
      const ref = ReferenceArea( g.K, g.NA, d.a, d.b, 0, half - 20, 0.5 );
      Near( Flux( img, t )/ref, 1, 0.01, "order (" + m + "," + n + ")" );
      assert.ok( ref > Math.PI*338*338*1.02, "outer discs are larger than the zero order" );
   }
} );

Test( "edge width softens the edge without changing the flux", () =>
{
   const R0 = 60;
   const g = R.MLRGeometryFromPixel( { R0, N: 5 } );
   const star = { x: 100, y: 100 };
   const tile = TileAround( star.x, star.y, R0 + 30, 1 );
   const sharp = R.MLRRenderZeroOrder( tile, star, g );
   const soft = R.MLRRenderZeroOrder( tile, star, g, { edgeWidth: 10 } );
   Near( Flux( soft, tile )/Flux( sharp, tile ), 1, 0.01, "flux" );
   // along the row through the star: 0.5 at the edge, a linear ramp of width sqrt(1 + 10^2)
   const j = star.y - tile.y0;
   const at = x => soft[j*tile.width + (x - tile.x0)];
   const W = Math.sqrt( 101 );
   Near( at( star.x + R0 ), 0.5, 0.01, "half height at R0" );
   Near( at( star.x + R0 - 3 ), 0.5 + 3/W, 0.01, "ramp inside" );
   Near( at( star.x + R0 + 3 ), 0.5 - 3/W, 0.01, "ramp outside" );
   assert.equal( at( star.x + R0 - 6 ), 1, "full inside the ramp" );
   assert.equal( at( star.x + R0 + 6 ), 0, "empty outside the ramp" );
   // sharp edge: one-pixel antialiasing
   const s = x => sharp[j*tile.width + (x - tile.x0)];
   assert.equal( s( star.x + R0 - 1 ), 1 );
   Near( s( star.x + R0 ), 0.5, 0.01, "antialiased edge pixel" );
   assert.equal( s( star.x + R0 + 1 ), 0 );
} );

Test( "a reduced grid approximates the block mean of the full-resolution render", () =>
{
   const R0 = 60;
   const g = R.MLRGeometryFromPixel( { R0, N: 5, epsilon: 0.3 } );
   const star = { x: 128.4, y: 127.7 };
   const f = 4;
   const full = R.MLRNewTile( 0, 0, 256, 256, 1 );
   const reduced = R.MLRNewTile( 0, 0, 64, 64, f );
   const a = R.MLRRenderZeroOrder( full, star, g );
   const b = R.MLRRenderZeroOrder( reduced, star, g );
   let maxDiff = 0;
   for ( let j = 0; j < 64; ++j )
      for ( let i = 0; i < 64; ++i )
      {
         let s = 0;
         for ( let v = 0; v < f; ++v )
            for ( let u = 0; u < f; ++u )
               s += a[(j*f + v)*256 + i*f + u];
         maxDiff = Math.max( maxDiff, Math.abs( s/(f*f) - b[j*64 + i] ) );
      }
   assert.ok( maxDiff < 0.1, "largest block difference " + maxDiff );
   Near( Flux( b, reduced )/Flux( a, full ), 1, 0.01, "flux" );
} );

// ----------------------------------------------------------------------------
// Tiles
// ----------------------------------------------------------------------------

Test( "a tile at an offset equals the same region of a larger tile, bit for bit", () =>
{
   const g = R.MLRGeometryFromPixel( { R0: 338, S: 868, N: 6.08, band: 0.1, epsilon: 0.2 } );
   const scale = 8;
   const big = R.MLRNewTile( 520, 230, 320, 260, scale );
   const sub = R.MLRNewTile( 560, 300, 100, 60, scale );
   const A = R.MLRRenderLatticeBasis( big, SIRIUS, g ).images;
   const B = R.MLRRenderLatticeBasis( sub, SIRIUS, g ).images;
   const zA = R.MLRRenderZeroOrder( big, SIRIUS, g, { edgeWidth: 12 } );
   const zB = R.MLRRenderZeroOrder( sub, SIRIUS, g, { edgeWidth: 12 } );
   for ( const [ fromBig, fromSub, label ] of [ [ A[0], B[0], "class (1,0)" ], [ A[1], B[1], "class (1,1)" ], [ zA, zB, "zero order" ] ] )
   {
      const cut = new Float32Array( sub.width*sub.height );
      for ( let j = 0; j < sub.height; ++j )
         for ( let i = 0; i < sub.width; ++i )
            cut[j*sub.width + i] = fromBig[(j + sub.y0 - big.y0)*big.width + (i + sub.x0 - big.x0)];
      ArrayIdentical( fromSub, cut, label );
      assert.ok( Sum( fromSub ) > 0, label + " is not empty in the sub-tile" );
   }
} );

Test( "tile centres follow (x0 + i) scale + (scale - 1)/2", () =>
{
   assert.equal( R.MLRTileCentre( 0, 0, 1 ), 0 );
   assert.equal( R.MLRTileCentre( 10, 2, 1 ), 12 );
   assert.equal( R.MLRTileCentre( 0, 0, 8 ), 3.5 );
   assert.equal( R.MLRTileCentre( 3, 1, 8 ), 35.5 );
   assert.throws( () => R.MLRNewTile( 0, 0, 0, 10, 1 ) );
   assert.throws( () => R.MLRNewTile( 0, 0, 10.5, 10, 1 ) );
} );

// ----------------------------------------------------------------------------
// Passband
// ----------------------------------------------------------------------------

/*
 * Extent of the pixels above a threshold along one row or column through a
 * full-resolution point: [ first, last ] full-resolution coordinates.
 */
function Extent( image, tile, x, y, horizontal, threshold )
{
   const i0 = Math.round( (x - (tile.scale - 1)/2)/tile.scale - tile.x0 );
   const j0 = Math.round( (y - (tile.scale - 1)/2)/tile.scale - tile.y0 );
   const count = horizontal ? tile.width : tile.height;
   let first = null;
   let last = null;
   for ( let k = 0; k < count; ++k )
   {
      const v = horizontal ? image[j0*tile.width + k] : image[k*tile.width + i0];
      if ( v > threshold )
      {
         if ( first === null )
            first = k;
         last = k;
      }
   }
   const origin = horizontal ? tile.x0 : tile.y0;
   return [ R.MLRTileCentre( origin, first, tile.scale ), R.MLRTileCentre( origin, last, tile.scale ) ];
}

Test( "passband smear widens the first orders radially, and leaves the zero order unchanged", () =>
{
   const narrow = R.MLRGeometryFromPixel( { R0: 338, S: 868, N: 6.08 } );
   const wide = R.MLRGeometryFromPixel( { R0: 338, S: 868, N: 6.08, band: 0.1 } );
   assert.equal( wide.passbandSamples, 5 );
   const scale = 4;

   // zero order: bit-identical with and without a band
   const tz = TileAround( SIRIUS.x, SIRIUS.y, 360, scale );
   ArrayIdentical( R.MLRRenderOrder( tz, SIRIUS, wide, 0, 0 ), R.MLRRenderZeroOrder( tz, SIRIUS, narrow ), "zero order" );

   // order (1,0): centre about S to the right of the star
   const t = TileAround( SIRIUS.x + 868, SIRIUS.y, 520, scale );
   const a = R.MLRRenderOrder( t, SIRIUS, narrow, 1, 0 );
   const b = R.MLRRenderOrder( t, SIRIUS, wide, 1, 0 );
   Near( Flux( b, t )/Flux( a, t ), 1, 0.02, "the smear redistributes, it does not add flux" );
   const ra = Extent( a, t, SIRIUS.x + 868, SIRIUS.y, true, 1e-3 );
   const rb = Extent( b, t, SIRIUS.x + 868, SIRIUS.y, true, 1e-3 );
   const ta = Extent( a, t, SIRIUS.x + 868, SIRIUS.y, false, 1e-3 );
   const tb = Extent( b, t, SIRIUS.x + 868, SIRIUS.y, false, 1e-3 );
   const radialGrowth = (rb[1] - rb[0]) - (ra[1] - ra[0]);
   const tangentialGrowth = (tb[1] - tb[0]) - (ta[1] - ta[0]);
   // sub-band centres at 0.96 ... 1.04 lambdaEff move the disc by about 0.08 S
   assert.ok( radialGrowth > 0.06*868, "radial growth " + radialGrowth );
   assert.ok( Math.abs( tangentialGrowth ) < 0.02*868, "tangential growth " + tangentialGrowth );
} );

// ----------------------------------------------------------------------------
// Lattice basis and model
// ----------------------------------------------------------------------------

Test( "lattice basis: one image per class; class (1,0) holds four discs at the predicted positions", () =>
{
   const g = R.MLRGeometryFromPixel( { R0: 20, S: 55.37, N: 5 } );
   const star = { x: 150, y: 150 };
   const tile = R.MLRNewTile( 0, 0, 300, 300, 1 );
   const basis = R.MLRRenderLatticeBasis( tile, star, g );
   assert.equal( basis.images.length, 5 );
   assert.deepEqual( Array.from( basis.classes, c => c.id ), [ "1,0", "1,1", "2,0", "2,1", "2,2" ] );
   const img = basis.images[0];
   // centroid of the right-hand disc
   let s = 0;
   let sx = 0;
   let sy = 0;
   for ( let j = 0; j < 300; ++j )
      for ( let i = 178; i < 300; ++i )
      {
         const v = img[j*300 + i];
         s += v;
         sx += v*(i - star.x);
         sy += v*(j - star.y);
      }
   // the disc centroid lies outside the plate-mapped order direction (the
   // map stretches the outer edge more): compare with the sampled pupil set
   const p = R.MLROrderPosition( 1, 0, g, 0, 0 );
   const ref = ReferenceMoments( g.K, g.NA, g.s, 0, 40, 0.05 );
   Near( sx/s, ref.x, 0.05, "x of (1,0)" );
   assert.ok( ref.x > p.x + 0.5, "centroid " + ref.x + " outside the order position " + p.x );
   Near( sy/s, 0, 1e-3, "y of (1,0)" );
   // four separate discs (S/2R0 = 1.38), each larger than the zero order
   Near( Flux( img, tile )/(4*ref.area), 1, 0.01, "four (1,0) discs" );
   assert.ok( ref.area > 1.1*Math.PI*20*20, "a (1,0) disc is larger than the zero order" );
} );

Test( "reflector model is A0 zero order plus the amplitude-weighted classes", () =>
{
   const g = R.MLRGeometryFromPixel( { R0: 338, S: 868, N: 6.08, band: 0.1 } );
   const tile = TileAround( SIRIUS.x, SIRIUS.y, 1800, 8 );
   const A = [ 8.1e-5, 3.1e-5, 5.9e-5, 4.7e-5, 5.7e-5 ];
   const model = R.MLRRenderReflectorModel( tile, SIRIUS, g, g, { zero: 1.6e-3, lattice: A }, { edgeWidth: 20 } );
   const z = R.MLRRenderZeroOrder( tile, SIRIUS, g, { edgeWidth: 20 } );
   const basis = R.MLRRenderLatticeBasis( tile, SIRIUS, g, { edgeWidth: 20 } ).images;
   let maxDiff = 0;
   for ( let k = 0; k < model.length; ++k )
   {
      let v = 1.6e-3*z[k];
      for ( let c = 0; c < 5; ++c )
         v += A[c]*basis[c][k];
      maxDiff = Math.max( maxDiff, Math.abs( v - model[k] ) );
   }
   assert.ok( maxDiff < 1e-9, "model differs from the sum by " + maxDiff );
} );

Test( "pupil profile table scales the disc interior", () =>
{
   assert.equal( R.MLRPupilProfile( 0.3, null ), 1 );
   Near( R.MLRPupilProfile( 0.25, [ 0, 1 ] ), 0.25, 1e-15, "linear" );
   Near( R.MLRPupilProfile( 0.6, [ 1, 1, 0 ] ), 0.8, 1e-15, "three samples" );
   Near( R.MLRPupilProfile( 2, [ 1, 0.5 ] ), 0.5, 1e-15, "clamped" );
   const g = R.MLRGeometryFromPixel( { R0: 40, N: 5 } );
   const star = { x: 50, y: 50 };
   const tile = R.MLRNewTile( 0, 0, 100, 100, 1 );
   const img = R.MLRRenderZeroOrder( tile, star, g, { profile: [ 1, 0 ] } );
   Near( img[50*100 + 70], 0.5, 0.01, "half way out" );
   // flux of a cone: pi R^2/3
   Near( Sum( img )/(Math.PI*40*40/3), 1, 0.01, "cone flux" );
} );

Test( "rendering is deterministic", () =>
{
   const g = R.MLRGeometryFromPixel( { R0: 338, S: 868, N: 6.08, band: 0.1, epsilon: 0.39 } );
   const star = { x: SIRIUS.x, y: SIRIUS.y, a0: 0.008, b0: -0.0013 };
   const tile = TileAround( SIRIUS.x, SIRIUS.y, 1500, 8 );
   const a = R.MLRRenderLatticeBasis( tile, star, g, { edgeWidth: 7 } ).images;
   const b = R.MLRRenderLatticeBasis( tile, star, g, { edgeWidth: 7 } ).images;
   for ( let c = 0; c < a.length; ++c )
      ArrayIdentical( a[c], b[c], "class " + c );
} );

// ----------------------------------------------------------------------------
// M11d (design 7.26, D108): room beyond the ramp
// ----------------------------------------------------------------------------

/*
 * One centred disc (radius 150 px, hole 0.3, an 8 px edge) drawn by one of
 * the three disc renderers: "plain", "kappa" (a vanishing kappa, so the
 * warped path) or "general" (the M9b path; tail { tau, L } optional), with
 * the room reach and vanes when given.
 */
function ReachDisc( kind, epsilon, reach, extra )
{
   const tile = R.MLRNewTile( 0, 0, 400, 400, 1 );
   const K = 2000;
   const NA = 150/Math.sqrt( 150*150 + K*K );
   const options = Object.assign( { epsilon, edgeWidth: 8 }, extra || {} );
   if ( reach !== undefined )
      options.reach = reach;
   if ( kind === "kappa" )
      options.kappa = { k: 1e-9, t1: 0.16, cx: 0, cy: 0 };
   if ( kind === "general" )
      options.general = { tau: (options.tail !== undefined) ? options.tail.tau : 0, L: (options.tail !== undefined) ? options.tail.L : 0,
                          holeWidth: -1, obliquity: false, tilt: null };
   const out = new Float32Array( 400*400 );
   R.MLRRenderDiscInto( out, tile, { x: 200, y: 200 }, K, NA, 0, 0, 1, options );
   return out;
}

/*
 * The x position (px, along the row through the centre, from x0 towards
 * +dir) at which a profile first falls to level, by linear interpolation
 * between the pixel samples.
 */
function Crossing( img, x0, dir, level )
{
   const row = 200*400;
   let prev = img[row + x0];
   for ( let k = 1; k < 60; ++k )
   {
      const v = img[row + x0 + dir*k];
      if ( prev >= level && v < level )
         return x0 + dir*(k - 1 + (prev - level)/(prev - v));
      prev = v;
   }
   return NaN;
}

Test( "reachRenderer: without reach bit for bit; with it the lit side is unchanged, the dark side s times as long, the three renderers agree", () =>
{
   const reach = { outer: 2.5, hole: 2 };
   const vanes = { anglesDeg: [ 30 ], width: 0.05, depth: 0.6, flank: 0.1 };
   for ( const kind of [ "plain", "kappa", "general" ] )
      for ( const epsilon of [ 0.3, 0 ] )
      {
         const label = kind + (epsilon > 0 ? ", hole" : ", no hole");
         // without reach (absent, null, or factors of 1): the same, bit for bit
         const plain = ReachDisc( kind, epsilon, undefined, { vanes } );
         ArrayIdentical( ReachDisc( kind, epsilon, null, { vanes } ), plain, label + ": reach null" );
         ArrayIdentical( ReachDisc( kind, epsilon, { outer: 1, hole: 1 }, { vanes } ), plain, label + ": reach 1" );
         // with reach: the lit side (the bare disc's coverage above 0.5) and
         // the vane shadows on it unchanged; the dark side only ever brighter
         const wide = ReachDisc( kind, epsilon, reach, { vanes } );
         const bare = ReachDisc( kind, epsilon, undefined );
         let lit = 0;
         for ( let q = 0; q < plain.length; ++q )
            if ( bare[q] > 0.5 + 1e-6 && wide[q] !== plain[q] )
               ++lit;
            else if ( bare[q] < 0.5 - 1e-6 && wide[q] < plain[q] - 1e-7 )
               ++lit;
         assert.equal( lit, 0, label + ": " + lit + " pixels of the lit side differ or the dark side darkened" );
         // the dark side s times as long and no longer (no vanes on the row)
         const a = ReachDisc( kind, epsilon, undefined );
         const b = ReachDisc( kind, epsilon, reach );
         const edge = 200 + 150;
         for ( const level of [ 0.4, 0.25, 0.1 ] )
         {
            const da = Crossing( a, edge - 2, +1, level ) - edge;
            const db = Crossing( b, edge - 2, +1, level ) - edge;
            Near( db/da, reach.outer, 0.02*reach.outer, label + ": outer, level " + level );
         }
         let last = 0;
         for ( let k = 0; k < 40; ++k )
            if ( b[200*400 + edge + k] > 0 )
               last = k;
         assert.ok( last <= reach.outer*Math.sqrt( 65 )/2*1.01 + 1, label + ": the outer dark side ends at " + last + " px" );
         if ( epsilon > 0 )
         {
            // the hole's edge: rho = epsilon at r = eps NA K/sqrt( 1 - (eps NA)^2 ) px
            const NA = 150/Math.sqrt( 150*150 + 2000*2000 );
            const hole = 200 + epsilon*NA*2000/Math.sqrt( 1 - epsilon*NA*epsilon*NA );
            for ( const level of [ 0.4, 0.25, 0.1 ] )
            {
               const da = hole - Crossing( a, Math.round( hole ) + 2, -1, level );
               const db = hole - Crossing( b, Math.round( hole ) + 2, -1, level );
               Near( db/da, reach.hole, 0.03*reach.hole, label + ": hole, level " + level );
            }
         }
      }
   // the three renderers agree with reach as without it
   for ( const epsilon of [ 0.3, 0 ] )
   {
      const p = ReachDisc( "plain", epsilon, reach );
      for ( const kind of [ "kappa", "general" ] )
      {
         const o = ReachDisc( kind, epsilon, reach );
         let worst = 0;
         for ( let q = 0; q < p.length; ++q )
            worst = Math.max( worst, Math.abs( o[q] - p[q] ) );
         assert.ok( worst < 1e-5, kind + " against plain, eps " + epsilon + ": " + worst );
      }
   }
} );

Test( "reachRenderer: an edge with a tail keeps its lit side and is drawn at d/s on its dark side; the coverage function agrees", () =>
{
   const reach = { outer: 2, hole: 3 };
   const tail = { tau: 0.4, L: 6 };
   const a = ReachDisc( "general", 0.3, undefined, { tail } );
   const b = ReachDisc( "general", 0.3, reach, { tail } );
   const row = 200*400;
   // outer edge at x = 350: beyond it b( 350 + x ) = a( 350 + x/s ), a interpolated
   for ( let x = 1; x <= 30; ++x )
   {
      const u = x/reach.outer;
      const k = Math.floor( u );
      const want = a[row + 350 + k] + (u - k)*(a[row + 350 + k + 1] - a[row + 350 + k]);
      Near( b[row + 350 + x], want, 0.01, "outer tail at +" + x + " px" );
   }
   for ( let x = 0; x <= 40; ++x )
      assert.equal( b[row + 350 - x], a[row + 350 - x], "the lit side at -" + x + " px" );
   // MLRPupilEdgeCoverage(): continuous on the edges, lit side unchanged,
   // dark side at d/s
   const g = 1/150;
   for ( const rho of [ 0.29, 0.3, 0.31, 0.6, 0.99, 1, 1.01, 1.03 ] )
   {
      const without = R.MLRPupilEdgeCoverage( rho, g, 0.3, 8 );
      const withIt = R.MLRPupilEdgeCoverage( rho, g, 0.3, 8, reach );
      if ( rho >= 0.3 && rho <= 1 )
         assert.equal( withIt, without, "lit side at rho " + rho );
   }
   Near( R.MLRPupilEdgeCoverage( 1 + 0.01, g, 0.3, 8, reach ), R.MLRPupilEdgeCoverage( 1 + 0.005, g, 0.3, 8 ), 1e-12, "outer at d/s" );
   Near( R.MLRPupilEdgeCoverage( 0.3 - 0.012, g, 0.3, 8, reach ), R.MLRPupilEdgeCoverage( 0.3 - 0.004, g, 0.3, 8 ), 1e-12, "hole at d/s" );
   assert.equal( R.MLRPupilEdgeCoverage( 1, g, 0.3, 8, reach ), 0.5, "continuous on the outer edge" );
   assert.equal( R.MLRPupilEdgeCoverage( 0.6, g, 0.3, 8, null ), R.MLRPupilEdgeCoverage( 0.6, g, 0.3, 8 ), "null reach" );
} );

Test( "reachRenderer: MLRRenderOrder() hands interior.reach to an order with a table only", () =>
{
   const geometry = R.MLRLatticeGeometry( { K: 5000, s: 0.16, discRadius: 300, epsilon: 0.3, phi: 0.1, maxOrder: 1, gradient: 0, edgeWidth: 4 } );
   const tile = R.MLRNewTile( 0, 0, 900, 700, 4 );
   const star = { x: 1800, y: 1400, a0: 0, b0: 0 };
   const flat = R.MLRInteriorFromRamp( 0, 0, 0.05, 25, 1 );
   const Draw = ( interior, m, n ) => R.MLRRenderOrder( tile, star, Object.assign( {}, geometry, { interior } ), m, n,
                                                        { edgeWidth: geometry.edgeWidth } );
   const without = Draw( { orders: { "1,0": flat } }, 1, 0 );
   const withRoom = Draw( { orders: { "1,0": flat }, reach: { outer: 3, hole: 3 } }, 1, 0 );
   let more = 0;
   let lit = 0;
   for ( let q = 0; q < without.length; ++q )
   {
      if ( withRoom[q] > without[q] + 1e-7 )
         ++more;
      if ( without[q] >= 0.5 && withRoom[q] !== without[q] )
         ++lit;
   }
   assert.ok( more > 100, "the room draws on the dark side: " + more + " cells" );
   assert.equal( lit, 0, "the lit side is unchanged" );
   // an order without a table: the ramp, bit for bit
   ArrayIdentical( Draw( { orders: { "1,0": flat }, reach: { outer: 3, hole: 3 } }, 0, 1 ), Draw( null, 0, 1 ), "(0,1) on the ramp" );
} );

// ----------------------------------------------------------------------------
// EOF MLRRenderer.test.js - Released 2026-11-29
