// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRSynthetic.test.js - Released 2026-11-29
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
 * Tests of src/core/MLRSynthetic.js (milestone M4): reproducibility, the
 * composite identity, the R5 and R3 numbers of the standard scenes, the
 * geometry of the artifact layer measured back from its pixels (disc radius
 * and centre by an edge-circle fit, the annulus hole, the lattice spacing
 * from first-order disc edges), scaling, mismatch mode and runtime.
 *
 * The measurements here use the artifact pixels and the plate map only,
 * never the renderer, so they check what was drawn against what was asked.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near, ArrayIdentical } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const M = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRMetrics.js" ) ).context;

const RUNTIME_BUDGET_S = 3;   // per scene at its default scale

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

const s_scenes = {};
const s_seconds = {};

/*
 * Builds (once) and caches a scene, recording its build time.
 */
function Scene( name, options )
{
   const key = name + JSON.stringify( options || {} );
   if ( s_scenes[key] === undefined )
   {
      const t = process.hrtime.bigint();
      s_scenes[key] = S.MLRStandardScene( name, options || {} );
      s_seconds[key] = Number( process.hrtime.bigint() - t )/1e9;
   }
   return s_scenes[key];
}

/*
 * Builds a scene from a standard spec after modifying it.
 */
function Modified( name, options, change )
{
   const spec = S.MLRSyntheticSceneSpec( name, options );
   change( spec );
   return S.MLRSyntheticScene( spec );
}

function Bilinear( img, width, height, x, y )
{
   const i = Math.floor( x );
   const j = Math.floor( y );
   if ( i < 0 || j < 0 || i + 1 >= width || j + 1 >= height )
      return NaN;
   const fx = x - i;
   const fy = y - j;
   const k = j*width + i;
   return (1 - fy)*((1 - fx)*img[k] + fx*img[k + 1]) + fy*((1 - fx)*img[k + width] + fx*img[k + width + 1]);
}

/*
 * First radius along the ray from (cx, cy) at angle theta, between r0 and
 * r1, where the profile crosses level going in the direction given
 * (falling: from above to below). Linear interpolation between 0.05 px
 * samples.
 */
function Crossing( img, width, height, cx, cy, theta, r0, r1, level, falling )
{
   const step = 0.05;
   const c = Math.cos( theta );
   const s = Math.sin( theta );
   let prev = Bilinear( img, width, height, cx + r0*c, cy + r0*s );
   for ( let r = r0 + step; r <= r1; r += step )
   {
      const v = Bilinear( img, width, height, cx + r*c, cy + r*s );
      if ( falling ? (prev >= level && v < level) : (prev <= level && v > level) )
         return r - step + step*(prev - level)/(prev - v);
      prev = v;
   }
   return NaN;
}

/*
 * Least-squares circle r(theta) = R + dx cos + dy sin from 72 edge
 * crossings about a guess centre. Returns { R, x, y, rms }.
 */
function EdgeCircle( img, width, height, cx, cy, r0, r1, level, falling )
{
   const rows = [];
   for ( let k = 0; k < 72; ++k )
   {
      const t = 2*Math.PI*(k + 0.5)/72;
      const r = Crossing( img, width, height, cx, cy, t, r0, r1, level, falling );
      if ( r === r )
         rows.push( [ t, r ] );
   }
   assert.ok( rows.length >= 60, "edge found on " + rows.length + " of 72 rays" );
   const fit = S.MLRSolveWeightedLeastSquares( [ rows.map( () => 1 ), rows.map( q => Math.cos( q[0] ) ),
                                                 rows.map( q => Math.sin( q[0] ) ) ], rows.map( q => q[1] ), null );
   let ss = 0;
   for ( const [ t, r ] of rows )
      ss += Math.pow( r - fit.x[0] - fit.x[1]*Math.cos( t ) - fit.x[2]*Math.sin( t ), 2 );
   return { R: fit.x[0], x: cx + fit.x[1], y: cy + fit.x[2], rms: Math.sqrt( ss/rows.length ) };
}

/*
 * First-order spacing measured from the (1,0), (-1,0), (0,1) and (0,-1)
 * disc edges of a lattice-only artifact: along the line through each order
 * centre, the half-level crossings bound the disc; their midpoint, taken
 * back to direction cosines with the reflector's K, is the order direction,
 * and S = K s/sqrt( 1 - s^2 ) with s its distance from the tilt.
 */
function MeasuredSpacing( scene, channel, comp, level )
{
   const img = scene.artifact[channel];
   const { width, height } = scene;
   const { x: sx, y: sy, a0, b0 } = scene.truth.star;
   const K = comp.K;
   const S0 = comp.S;
   const s = [];
   for ( const [ ux, uy ] of [ [ 1, 0 ], [ -1, 0 ], [ 0, 1 ], [ 0, -1 ] ] )
   {
      // the line through the order centre, parallel to its axis
      const g = Math.sqrt( 1 - (a0 + ux*comp.s)**2 - (b0 + uy*comp.s)**2 );
      const ox = K*(a0 + ux*comp.s)/g;
      const oy = K*(b0 + uy*comp.s)/g;
      const along = ( t ) => ux !== 0 ? [ sx + ux*t, sy + oy ] : [ sx + ox, sy + uy*t ];
      const profile = [];
      // 0.3 S to 1.7 S: the revised window discs (radius 0.45 S) reach past 1.5 S
      for ( let t = 0.3*S0; t <= 1.7*S0; t += 0.02 )
      {
         const [ x, y ] = along( t );
         profile.push( [ t, Bilinear( img, width, height, x, y ) ] );
      }
      let tIn = NaN;
      let tOut = NaN;
      for ( let k = 1; k < profile.length; ++k )
      {
         const [ t0, v0 ] = profile[k - 1];
         const [ t1, v1 ] = profile[k];
         if ( tIn !== tIn && v0 <= level && v1 > level )
            tIn = t0 + (t1 - t0)*(level - v0)/(v1 - v0);
         else if ( tIn === tIn && v0 >= level && v1 < level )
         {
            tOut = t0 + (t1 - t0)*(v0 - level)/(v0 - v1);
            break;
         }
      }
      assert.ok( tIn === tIn && tOut === tOut, "both edges of order (" + ux + "," + uy + ")" );
      // back to direction cosines along the order's axis
      const DC = ( t ) =>
      {
         const [ x, y ] = along( t );
         const X = x - sx;
         const Y = y - sy;
         const r = Math.sqrt( X*X + Y*Y + K*K );
         return ux !== 0 ? X/r : Y/r;
      };
      const mid = (DC( tIn ) + DC( tOut ))/2;
      s.push( Math.abs( mid - (ux !== 0 ? a0 : b0) ) );
   }
   const sm = s.reduce( ( p, q ) => p + q, 0 )/s.length;
   return K*sm/Math.sqrt( 1 - sm*sm );
}

function CountDifferent( a, b )
{
   let n = 0;
   for ( let k = 0; k < a.length; ++k )
      if ( !Object.is( a[k], b[k] ) )
         ++n;
   return n;
}

// ----------------------------------------------------------------------------
// Reproducibility and the composite identity
// ----------------------------------------------------------------------------

Test( "every standard scene, and the mismatch mode, is bit-reproducible for the same seed", () =>
{
   for ( const [ name, options ] of [ ...S.MLR_SYNTHETIC_SCENE_NAMES.map( n => [ n, {} ] ),
                                      [ "window", { mismatch: true } ] ] )
   {
      const a = Scene( name, options );
      const b = S.MLRStandardScene( name, options );
      for ( let c = 0; c < a.channelCount; ++c )
      {
         ArrayIdentical( b.clean[c], a.clean[c], name + " clean " + c );
         ArrayIdentical( b.artifact[c], a.artifact[c], name + " artifact " + c );
         ArrayIdentical( b.composite[c], a.composite[c], name + " composite " + c );
      }
      assert.equal( b.truth.fieldStars.length, a.truth.fieldStars.length );
      assert.deepEqual( JSON.stringify( b.truth.fieldStars ), JSON.stringify( a.truth.fieldStars ) );
   }
}, { slow: true } );

Test( "different seeds give different scenes; the matched artifact does not depend on the seed", () =>
{
   const a = Scene( "window" );
   const b = Scene( "window", { seed: 2 } );
   for ( let c = 0; c < 3; ++c )
   {
      const n = CountDifferent( a.clean[c], b.clean[c] );
      assert.ok( n > 0.99*a.clean[c].length, "channel " + c + ": " + n + " pixels differ" );
      // the stored artifact is fround( clean + a ) - clean, so it carries the
      // rounding of the composite pixel: each differs from the rendered value
      // by at most half a float32 ulp of its composite, so two seeds by one
      let worst = 0;
      for ( let k = 0; k < a.artifact[c].length; ++k )
      {
         const ulp = Math.pow( 2, -23 )*Math.max( a.composite[c][k], b.composite[c][k] );
         worst = Math.max( worst, Math.abs( a.artifact[c][k] - b.artifact[c][k] )/ulp );
      }
      assert.ok( worst <= 1, "matched artifact " + c + " differs by " + worst + " ulp" );
   }
   assert.notEqual( a.truth.fieldStars[0].x, b.truth.fieldStars[0].x );
   // the jitter of mismatch mode is seeded
   const ma = Scene( "window", { mismatch: true } );
   const mb = S.MLRStandardScene( "window", { mismatch: true, seed: 2 } );
   assert.ok( CountDifferent( ma.artifact[0], mb.artifact[0] ) > 1000, "mismatch artifact depends on the seed" );
}, { slow: true } );

Test( "composite equals clean plus artifact exactly; the artifact is non-negative and never exceeds saturation", () =>
{
   for ( const name of S.MLR_SYNTHETIC_SCENE_NAMES )
   {
      const sc = Scene( name );
      const sat = sc.truth.saturation;
      for ( let c = 0; c < sc.channelCount; ++c )
      {
         const cl = sc.clean[c];
         const ar = sc.artifact[c];
         const co = sc.composite[c];
         let bad = 0;
         let inexact = 0;
         let saturated = 0;
         for ( let k = 0; k < cl.length; ++k )
         {
            if ( co[k] !== Math.fround( cl[k] + ar[k] ) || !(ar[k] >= 0) || co[k] > sat || cl[k] > sat )
               ++bad;
            if ( co[k] - cl[k] !== ar[k] )
               ++inexact;
            if ( cl[k] >= sat )
            {
               ++saturated;
               if ( ar[k] !== 0 )
                  ++bad;
            }
         }
         assert.equal( bad, 0, name + " channel " + c );
         assert.equal( inexact, 0, name + " channel " + c + ": composite - clean is the artifact exactly" );
         // M7: the starless, offFrame and tiltedCoreless scenes have no
         // saturated core in the frame by design (no star light, the star
         // outside the frame, a replaced core); every other scene's star
         // saturates
         const st = sc.truth.star;
         const coreInFrame = st.visible && st.core === null && st.x >= 0 && st.y >= 0 &&
                             st.x <= sc.width - 1 && st.y <= sc.height - 1;
         if ( coreInFrame )
            assert.ok( saturated > 0, name + ": the bright star saturates" );
         else
            assert.equal( saturated, 0, name + ": no saturated core in the frame" );
      }
   }
}, { slow: true } );

Test( "the layers and the noise make up the clean image", () =>
{
   for ( const name of [ "window", "obstructed" ] )
   {
      const sc = Scene( name );
      const L = sc.layers;
      for ( let c = 0; c < sc.channelCount; ++c )
      {
         let s1 = 0;
         let s2 = 0;
         let n = 0;
         for ( let k = 0; k < sc.clean[c].length; ++k )
         {
            if ( sc.clean[c][k] >= sc.truth.saturation )
               continue;
            const d = sc.clean[c][k] - (L.sky[c][k] + L.nebula[c][k] + L.fieldStars[c][k] + L.star[c][k]);
            s1 += d;
            s2 += d*d;
            ++n;
         }
         const sigma = sc.truth.noiseSigma[c];
         Near( s1/n/sigma, 0, 0.01, name + " noise mean, channel " + c );
         Near( Math.sqrt( s2/n - (s1/n)**2 )/sigma, 1, 0.01, name + " noise sigma, channel " + c );
      }
   }
   const nul = Scene( "null" );
   let nebulaPeak = 0;
   for ( const v of nul.layers.nebula[0] )
      nebulaPeak = Math.max( nebulaPeak, v );
   assert.ok( nebulaPeak > 20*nul.truth.noiseSigma[0], "the null scene has a nebula" );
} );

// ----------------------------------------------------------------------------
// The standard scenes against R5 and R3
// ----------------------------------------------------------------------------

Test( "window scene carries R6's Sirius numbers (revised in M6): ghosts at 338 and 400 px, lattice on its own reflector", () =>
{
   const sc = Scene( "window" );
   const f = sc.scale;
   assert.equal( f, 8 );
   assert.deepEqual( [ sc.width, sc.height, sc.channelCount ], [ 1193, 795, 3 ] );
   const inner = S.MLRSyntheticComponent( sc, "windowInner", "zero" );
   const outer = S.MLRSyntheticComponent( sc, "windowOuter", "zero" );
   const lattice = S.MLRSyntheticComponent( sc, "windowLattice", "lattice" );
   assert.equal( S.MLRSyntheticComponent( sc, "windowInner", "lattice" ), null, "the ghost faces carry no lattice" );
   assert.equal( S.MLRSyntheticComponent( sc, "windowLattice", "zero" ), null, "the lattice reflector has no zero order" );
   Near( inner.R0[1]*f, 338, 1e-9, "inner disc (G)" );
   Near( inner.R0[0]*f, 350, 1e-9, "inner disc (R), 3.5 % larger" );
   Near( outer.R0[1]*f, 400, 1e-9, "outer disc" );
   Near( inner.offset.x*f, 34.3, 1e-6, "disc offset x" );
   Near( inner.offset.y*f, -5.5, 1e-6, "disc offset y" );
   // offsets scale with h: the outer face is displaced 400/338 as far
   Near( outer.offset.x/inner.offset.x, 400/338, 1e-9 );
   // the lattice: K 5569 px, s 0.1604, disc radius 408 px (R6 section 5), not
   // the ghost's K 2 N 338 = 4110 px or its 338 px disc
   Near( lattice.K*f, 5569, 1e-6, "lattice K" );
   Near( lattice.s, 0.1604, 1e-12, "lattice s" );
   Near( lattice.discRadius*f, 408, 1e-6, "lattice disc radius" );
   Near( lattice.ladder[0]*f, 905, 1, "ladder, order 1" );
   Near( lattice.ladder[1]*f, 1886, 1, "ladder, order 2" );
   Near( lattice.ladder[2]*f, 3057, 1, "ladder, order 3" );
   assert.ok( Math.abs( lattice.K*f - 2*6.08*338 ) > 1000, "K is not the ghost's" );
   assert.equal( lattice.maxOrder, 4 );
   assert.equal( lattice.classes.length, 14 );
   Near( lattice.band, 0.046, 1e-12, "band +/- 2.3 %" );
   assert.equal( lattice.bandShape, "gaussian" );
   // red only; the third order (3,0) is the brightest class
   assert.ok( lattice.amplitudes[1].every( v => v === 0 ) && lattice.amplitudes[2].every( v => v === 0 ), "G and B zero" );
   const red = Array.from( lattice.amplitudes[0] );
   assert.equal( lattice.classes[red.indexOf( Math.max( ...red ) )], "3,0" );
   assert.ok( red[5] > 2.6e-5 && red[5] < 8.9e-5, "(3,0) at about one native-pixel sigma: " + red[5] );
   // the pattern centre is the plate map of the tilt with the lattice's K
   Near( (lattice.patternCentre.x - sc.truth.star.x)/inner.offset.x, lattice.K/inner.K, 1e-6 );
   // the lattice layer is the lattice part of the artifact
   let latticeOnly = 0;
   let outside = 0;
   for ( let k = 0; k < sc.artifact[0].length; ++k )
   {
      if ( sc.latticeArtifact[0][k] > sc.artifact[0][k] + 1e-12 )
         ++outside;
      latticeOnly += sc.latticeArtifact[0][k];
   }
   assert.equal( outside, 0, "lattice share never exceeds the artifact" );
   assert.ok( latticeOnly > 0 && sc.latticeArtifact[1].every( v => v === 0 ), "R lattice only" );
   // zero-order steps 20 %, 5 %, 8 % of the local halo (one halo for all channels)
   const halo = S.MLRSyntheticHaloValue( sc.truth.star.halo, 338/f );
   Near( inner.amplitude[0]/halo, 0.20, 1e-9 );
   Near( inner.amplitude[1]/halo, 0.05, 1e-9 );
   Near( inner.amplitude[2]/halo, 0.08, 1e-9 );
   // the star layer is that halo away from the streaks
   const x = Math.round( sc.truth.star.x - 338/f );
   const y = Math.round( sc.truth.star.y );
   Near( sc.layers.star[0][y*sc.width + x]/S.MLRSyntheticHaloValue( sc.truth.star.halo,
         Math.hypot( x - sc.truth.star.x, y - sc.truth.star.y ) ), 1, 1e-3, "halo away from the streaks" );
   // saturated radius about 52 px at full scale
   Near( sc.truth.star.rSaturated*f, 52, 6, "saturated radius" );
   // the streaks are two-fold
   const r = 300;
   function StarAt( deg )
   {
      const t = deg*Math.PI/180;
      return Bilinear( sc.layers.star[0], sc.width, sc.height, sc.truth.star.x + r*Math.cos( t ), sc.truth.star.y + r*Math.sin( t ) );
   }
   Near( StarAt( 30 )/StarAt( 60 ), 1.35, 0.02, "streak at 30 degrees" );
   Near( StarAt( 210 )/StarAt( 240 ), 1.35, 0.02, "its partner at 210 degrees" );
   // field stars inside the pattern
   assert.ok( sc.truth.fieldStars.filter( s => s.inPattern ).length >= 40 );
} );

Test( "obstructed and sub-threshold scenes: the IC2220 train; 0.7 sigma per pixel and 0.9 % of sky", () =>
{
   const ob = Scene( "obstructed" );
   const zero = S.MLRSyntheticComponent( ob, "filter", "zero" );
   assert.equal( ob.channelCount, 1 );
   Near( zero.R0[0]*ob.scale, 350, 1e-9 );
   Near( zero.epsilon, 0.39, 0 );
   Near( zero.holeRadius[0]/(0.39*zero.R0[0]), 1, 0.01, "hole radius about epsilon R0" );
   Near( S.MLRSyntheticComponent( ob, "filter", "lattice" ).S*ob.scale, 843, 1e-9 );

   const st = Scene( "subThreshold" );
   assert.equal( S.MLRSyntheticComponent( st, "filter", "zero" ), null, "no zero-order disc" );
   const lat = S.MLRSyntheticComponent( st, "filter", "lattice" );
   Near( lat.amplitudes[0][0]/st.truth.noiseSigma[0], 0.7, 1e-12, "0.7 sigma per pixel" );
   Near( lat.amplitudes[0][0]/st.truth.skyLevel[0], 0.009, 1e-12, "0.9 % of sky" );
   Near( lat.amplitudes[0][0], 4.6e-6, 0.05e-6, "R5 amplitude" );
   Near( st.truth.latticeSNRPerPixel[0], 0.7, 1e-12 );
   // per-pixel noise is kept at any scale
   const st16 = S.MLRStandardScene( "subThreshold", { scale: 16 } );
   Near( st16.truth.noiseSigma[0], st.truth.noiseSigma[0], 0 );
   // the nebula has the contrast of the pattern or more
   let peak = 0;
   for ( const v of st.layers.nebula[0] )
      peak = Math.max( peak, v );
   assert.ok( peak > 3*lat.amplitudes[0][0], "nebula peak " + peak );
} );

Test( "cover-glass scene reproduces R3's table (3.8 um, H-alpha): S 55 and 95 px, disc diameter 45 px at f/7", () =>
{
   const sc = Scene( "coverGlass" );
   assert.equal( sc.scale, 1 );
   const inner = S.MLRSyntheticComponent( sc, "coverInner", "lattice" );
   const outer = S.MLRSyntheticComponent( sc, "coverOuter", "lattice" );
   Near( inner.S, 55, 0.5, "0.60 mm (1,0)" );
   Near( outer.S, 95, 0.5, "1.025 mm (1,0)" );
   Near( 2*S.MLRSyntheticComponent( sc, "coverInner", "zero" ).R0[0], 45, 0.5, "disc diameter at f/7" );
   assert.equal( inner.maxOrder, 3 );
   assert.equal( inner.classes.length, 9 );
   // (1,1) and (2,0) positions of R3's table: 80 and 116 px on axis
   const g = { K: inner.K, s: inner.s, phi: 0 };
   const p11 = S.MLROrderPosition( 1, 1, g, 0, 0 );
   const p20 = S.MLROrderPosition( 2, 0, g, 0, 0 );
   Near( Math.hypot( p11.x, p11.y ), 80, 1, "(1,1)" );
   Near( p20.x, 116, 1, "(2,0)" );
} );

Test( "the null scene has no artifact, a strong nebula and stronger streaks", () =>
{
   const sc = Scene( "null" );
   for ( let c = 0; c < 3; ++c )
   {
      assert.ok( sc.artifact[c].every( v => v === 0 ), "artifact channel " + c );
      ArrayIdentical( sc.composite[c], sc.clean[c], "composite is clean" );
      Near( sc.truth.matchedSNR[c], 0, 0 );
   }
   assert.equal( sc.truth.patternRadius, 0 );
   const r = 300;
   const t30 = 30*Math.PI/180;
   const t60 = 60*Math.PI/180;
   const v30 = Bilinear( sc.layers.star[0], sc.width, sc.height, sc.truth.star.x + r*Math.cos( t30 ), sc.truth.star.y + r*Math.sin( t30 ) );
   const v60 = Bilinear( sc.layers.star[0], sc.width, sc.height, sc.truth.star.x + r*Math.cos( t60 ), sc.truth.star.y + r*Math.sin( t60 ) );
   assert.ok( v30/v60 > 1.5, "streak contrast " + v30/v60 );
} );

// ----------------------------------------------------------------------------
// Geometry measured back from the artifact layer
// ----------------------------------------------------------------------------

Test( "window scene: the inner ghost disc's radius and centre, fitted from its edge, match the reflector", () =>
{
   const sc = Scene( "window" );
   const inner = S.MLRSyntheticComponent( sc, "windowInner", "zero" );
   const outer = S.MLRSyntheticComponent( sc, "windowOuter", "zero" );
   for ( const [ c, tol ] of [ [ 1, 0.15 ], [ 2, 0.15 ], [ 0, 0.3 ] ] )
   {
      // inside both discs: inner + outer step; between the edges: outer only
      const level = outer.amplitude[c] + inner.amplitude[c]/2;
      const fit = S.MLRSyntheticComponent( sc, "windowInner", "zero" ).centre;
      const e = EdgeCircle( sc.artifact[c], sc.width, sc.height, fit.x, fit.y, 0.6*inner.R0[c],
                            0.5*(inner.R0[c] + outer.R0[c]), level, true );
      const errors = M.MLRParameterErrors( { R0: e.R, x: e.x, y: e.y },
                                           S.MLRSyntheticParameterTruth( sc, "windowInner", "zero", c ) );
      assert.ok( errors.radius <= tol, "channel " + c + ": radius " + e.R + " vs " + inner.R0[c] );
      assert.ok( errors.centre <= tol, "channel " + c + ": centre error " + errors.centre );
      assert.ok( e.rms < 0.2, "channel " + c + ": the edge is a circle, rms " + e.rms );
   }
   // the outer face: between its edge and the first orders only it is drawn
   const e = EdgeCircle( sc.artifact[1], sc.width, sc.height, outer.centre.x, outer.centre.y,
                         0.5*(inner.R0[1] + outer.R0[1]), outer.R0[1] + 8, outer.amplitude[1]/2, true );
   Near( e.R, outer.R0[1], 0.15, "outer disc radius" );
   Near( e.x, outer.centre.x, 0.15, "outer disc centre x" );
   Near( e.y, outer.centre.y, 0.15, "outer disc centre y" );
} );

Test( "obstructed scene: the annulus has the requested outer radius, hole and centre", () =>
{
   const sc = Scene( "obstructed" );
   const z = S.MLRSyntheticComponent( sc, "filter", "zero" );
   const outer = EdgeCircle( sc.artifact[0], sc.width, sc.height, z.centre.x, z.centre.y, 0.7*z.R0[0], 1.3*z.R0[0],
                             z.amplitude[0]/2, true );
   const hole = EdgeCircle( sc.artifact[0], sc.width, sc.height, z.centre.x, z.centre.y, 0.3*z.holeRadius[0],
                            0.5*(z.holeRadius[0] + z.R0[0]), z.amplitude[0]/2, false );
   Near( outer.R, z.R0[0], 0.15, "outer radius" );
   Near( hole.R, z.holeRadius[0], 0.15, "hole radius" );
   for ( const e of [ outer, hole ] )
   {
      Near( e.x, z.centre.x, 0.15, "centre x" );
      Near( e.y, z.centre.y, 0.15, "centre y" );
   }
   // the hole is empty
   const k = Math.round( z.centre.y )*sc.width + Math.round( z.centre.x );
   assert.equal( sc.artifact[0][k], 0 );
} );

Test( "the lattice spacing measured from first-order disc edges matches S (window band 0.046 Gaussian, cover glass)", () =>
{
   // window, R channel, lattice only
   const win = Modified( "window", {}, spec =>
   {
      spec.amplitudes.windowInner.zero = [ 0, 0, 0 ];
      spec.amplitudes.windowOuter.zero = [ 0, 0, 0 ];
   } );
   const lw = S.MLRSyntheticComponent( win, "windowLattice", "lattice" );
   const Sw = MeasuredSpacing( win, 0, lw, lw.amplitudes[0][0]/2 );
   assert.ok( Math.abs( Sw/lw.S - 1 ) < 0.002, "window S " + Sw + " vs " + lw.S );

   // cover glass, inner face alone
   const cov = Modified( "coverGlass", {}, spec =>
   {
      spec.amplitudes.coverInner.zero = [ 0 ];
      delete spec.amplitudes.coverOuter;
   } );
   const lc = S.MLRSyntheticComponent( cov, "coverInner", "lattice" );
   const Sc = MeasuredSpacing( cov, 0, lc, lc.amplitudes[0][0]/2 );
   assert.ok( Math.abs( Sc/lc.S - 1 ) < 0.002, "cover-glass S " + Sc + " vs " + lc.S );
   const errors = M.MLRParameterErrors( { S: Sc }, S.MLRSyntheticParameterTruth( cov, "coverInner", "lattice" ) );
   assert.ok( errors.spacing < 0.002 );
} );

Test( "scaled variants keep the geometry ratios and the tilt", () =>
{
   const a = Scene( "window" );
   const b = Scene( "window", { scale: 16 } );
   assert.deepEqual( [ b.width, b.height ], [ Math.round( 9544/16 ), Math.round( 6361/16 ) ] );
   Near( b.truth.tilt.a0, a.truth.tilt.a0, 1e-15 );
   Near( b.truth.tilt.b0, a.truth.tilt.b0, 1e-15 );
   for ( const [ id, part ] of [ [ "windowInner", "zero" ], [ "windowOuter", "zero" ] ] )
   {
      const ca = S.MLRSyntheticComponent( a, id, part );
      const cb = S.MLRSyntheticComponent( b, id, part );
      Near( cb.R0[0]*16, ca.R0[0]*8, 1e-9 );
      Near( cb.offset.x*16, ca.offset.x*8, 1e-9 );
   }
   const la = S.MLRSyntheticComponent( a, "windowLattice", "lattice" );
   const lb = S.MLRSyntheticComponent( b, "windowLattice", "lattice" );
   Near( lb.S*16, la.S*8, 1e-9 );
   Near( lb.s, la.s, 1e-12 );
   Near( b.truth.patternRadius*16, a.truth.patternRadius*8, 1e-6 );
   // the significance of the pattern is kept (noise sigma / scale)
   for ( let c = 0; c < 2; ++c )
      Near( b.truth.matchedSNR[c]/a.truth.matchedSNR[c], 1, 0.02, "matched SNR, channel " + c );
   // the nebula is the same structure
   const fa = a.layers.nebula[0];
   const fb = b.layers.nebula[0];
   let num = 0, da = 0, db = 0;
   for ( let y = 0; y < b.height; ++y )
      for ( let x = 0; x < b.width; ++x )
      {
         const va = Bilinear( fa, a.width, a.height, 2*x + 0.5, 2*y + 0.5 );
         if ( va !== va )
            continue;
         const vb = fb[y*b.width + x];
         num += va*vb;
         da += va*va;
         db += vb*vb;
      }
   assert.ok( num/Math.sqrt( da*db ) > 0.98, "nebula correlation across scales " + num/Math.sqrt( da*db ) );
} );

// ----------------------------------------------------------------------------
// Mismatch mode
// ----------------------------------------------------------------------------

Test( "mismatch mode: ray-summed discs keep flux and geometry but differ from the renderer", () =>
{
   const matched = Scene( "window" );
   const raysOnly = S.MLRStandardScene( "window", { mismatch: { pupil: 0, jitter: 0 } } );
   const full = Scene( "window", { mismatch: true } );
   function Flux( img )
   {
      let s = 0;
      for ( const v of img )
         s += v;
      return s;
   }
   function Difference( a, b )
   {
      let d = 0;
      let n = 0;
      for ( let k = 0; k < a.length; ++k )
      {
         d += (a[k] - b[k])**2;
         n += b[k]*b[k];
      }
      return Math.sqrt( d/n );
   }
   for ( let c = 0; c < 3; ++c )
   {
      const d = Difference( raysOnly.artifact[c], matched.artifact[c] );
      assert.ok( d > 0.01 && d < 0.25, "ray-summed against rendered, channel " + c + ": " + d );
   }
   // Flux: the revised window scene (M6) draws orders to 4, and the frame
   // cuts the outer discs, whose ray-summed brightness follows the plate-map
   // Jacobian; so flux is compared, as in M4, with every disc inside the
   // frame: the same scene with the lattice cut to orders 1 and 2.
   function InFrame( spec )
   {
      spec.reflectors[2].lattice.maxOrder = 2;
      spec.amplitudes.windowLattice.lattice = spec.amplitudes.windowLattice.lattice.map( row => row.slice( 0, 5 ) );
   }
   const matched2 = Modified( "window", {}, InFrame );
   const rays2 = Modified( "window", { mismatch: { pupil: 0, jitter: 0 } }, InFrame );
   for ( let c = 0; c < 3; ++c )
      Near( Flux( rays2.artifact[c] )/Flux( matched2.artifact[c] ), 1, 0.01, "ray-summed flux, channel " + c );
   // the ray-summed inner disc has the requested radius and centre (G)
   const inner = S.MLRSyntheticComponent( raysOnly, "windowInner", "zero" );
   const outer = S.MLRSyntheticComponent( raysOnly, "windowOuter", "zero" );
   const e = EdgeCircle( raysOnly.artifact[1], raysOnly.width, raysOnly.height, inner.centre.x, inner.centre.y,
                         0.6*inner.R0[1], 0.5*(inner.R0[1] + outer.R0[1]), outer.amplitude[1] + inner.amplitude[1]/2, true );
   Near( e.R, inner.R0[1], 0.3, "ray-summed disc radius" );
   Near( e.x, inner.centre.x, 0.3, "ray-summed disc centre x" );
   // the full mismatch (pupil profile, jitter) is further from the model
   const dFull = Difference( full.artifact[0], matched.artifact[0] );
   assert.ok( dFull > Difference( raysOnly.artifact[0], matched.artifact[0] ), "full mismatch " + dFull );
   assert.ok( dFull < 0.5, "full mismatch stays a perturbation: " + dFull );
   // jitter factors are recorded and differ from 1
   const factors = S.MLRSyntheticComponent( full, "windowLattice", "lattice" ).orderFactors;
   assert.ok( factors.some( f => Array.from( f ).some( v => Math.abs( v - 1 ) > 0.02 ) ) );
}, { slow: true } );

// ----------------------------------------------------------------------------
// Runtime and the entry script
// ----------------------------------------------------------------------------

Test( "each standard scene builds within " + RUNTIME_BUDGET_S + " s at its default scale", () =>
{
   const report = [];
   for ( const name of S.MLR_SYNTHETIC_SCENE_NAMES )
   {
      Scene( name );
      const seconds = s_seconds[name + "{}"];
      report.push( name + " " + seconds.toFixed( 2 ) + " s" );
      assert.ok( seconds < RUNTIME_BUDGET_S, name + " took " + seconds + " s" );
   }
   Scene( "window", { mismatch: true } );
   assert.ok( s_seconds["window" + JSON.stringify( { mismatch: true } )] < RUNTIME_BUDGET_S, report.join( ", " ) );
}, { slow: true } );

Test( "the entry script includes every core file and loads in library mode", () =>
{
   // M10: MLR_CORE_ONLY leaves out the platform part (session, outputs,
   // dialog), which includes PJSR headers
   const lib = PJSRNode.Load( path.join( ROOT, "src", "MicrolensReflectionRemoval.js" ), {
      defines: { MLR_LIBRARY_MODE: "", MLR_CORE_ONLY: "" },
      globals: { CoreApplication: { ensureMinimumVersion: () => {} } }
   } );
   for ( const name of [ "MLRMedian", "MLRPlateMap", "MLRRenderZeroOrder", "MLRReadMetadata", "MLRBuildMaps",
                         "MLRHaloEstimate", "MLRMeasureStar", "MLRMeasureGhostDiscs", "MLRStandardScene",
                         "MLRResidualArtifactEnergy", "MLRFitLattice", "MLRApplyRemoval", "MLRRenderMask",
                         "MLRDetectBrightStars", "MLRFitFieldMap", "MLRLocateSources", "MLRRunPipeline",
                         "MLRFitGhost", "MLRNewAdjust", "MLRSpikeSearch", "MLRCorrectionLayers", "MLRRefitHeld",
                         "MLRStackingFromLog", "MLRFloorPrepare", "MLRExclusionRaster", "MLRNebulaCells", "MLRStarFlatTop",
                         "MLRRunRecordLine", "MLRParamEncode", "MLRContrastField", "MLRNewVaneLook" ] )
      assert.equal( typeof lib.context[name], "function", name );
   // files read, in first-read order (a guarded repeat is read again, then
   // skipped); since M9b MLRGhostFit.js includes MLRRemoval.js (the
   // lattice model through the removal plan), which includes MLRAdjust.js
   // and, since M11e, MLRFloor.js (which includes MLRDisplay.js); M11g
   // adds MLRExclusion.js before MLRLatticeFit.js; M11q the run log's
   // records (MLRRunRecord.js); M12 what the tool keeps (MLRStore.js), which
   // includes the preview's contrast (MLRContrast.js, D304); D313 the nebula
   // from the other filters (MLRSky.js); D321 their own reflections taken out
   // first (MLRSkyClean.js), last; D335 the closer look for the vanes
   // (MLRVaneLook.js), after the edge fit; D339 the search by edges
   // (MLREdgeSearch.js), read by the source search; D394 the original of a
   // corrected image (MLROriginal.js)
   const files = [ ...new Set( lib.files.map( f => path.basename( f ) ) ) ];
   assert.deepEqual( files, [ "MicrolensReflectionRemoval.js", "MLRNumerics.js", "MLRForwardModel.js", "MLRRenderer.js",
                              "MLRMetadata.js", "MLRMaps.js", "MLRLocal.js", "MLRGhostDisc.js", "MLRSynthetic.js",
                              "MLRMetrics.js", "MLRVanes.js", "MLRExclusion.js", "MLRLatticeFit.js", "MLRGhostFit.js", "MLRRemoval.js", "MLRAdjust.js",
                              "MLRFloor.js", "MLRDisplay.js",
                              "MLRMask.js", "MLRDetect.js", "MLRFieldMap.js", "MLRSpikes.js", "MLRSourceEstimate.js",
                              "MLRSourceLocate.js", "MLREdgeSearch.js", "MLRVaneLines.js",
                              "MLRInterior.js", "MLRPipeline.js", "MLRMarks.js", "MLRWBPPLog.js", "MLRPlan.js", "MLRRefit.js",
                              "MLRReflections.js", "MLRStack.js", "MLRStarGhosts.js", "MLRPlacedGhosts.js", "MLREdges.js", "MLRExposures.js", "MLRVaneLook.js", "MLRGrid.js", "MLRColour.js", "MLRLadder.js", "MLRProfiles.js", "MLRPlotData.js",
                              "MLRRunRecord.js",
                              "MLRStore.js", "MLRContrast.js", "MLROriginal.js", "MLRSky.js", "MLRSkyClean.js", "MLRSurveys.js" ] );
   assert.equal( typeof lib.context.MLRDisplayMapping, "function", "MLRDisplay.js" );
} );

// ----------------------------------------------------------------------------
// EOF MLRSynthetic.test.js - Released 2026-11-29
