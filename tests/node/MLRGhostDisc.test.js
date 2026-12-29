// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRGhostDisc.test.js - Released 2026-11-29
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
 * Tests of src/core/MLRGhostDisc.js (milestone M5): the ghost-disc
 * measurement of design section 7.5, measure-only, against the M5
 * acceptance criteria of design section 12 on the standard synthetic scenes
 * (MLRStandardScene() at their default scale 8; lengths below are in the
 * scene's working pixels):
 *
 *    window       both edges found, R0 within 1 px, centre within 1.5 px,
 *                 offsets grouped as one train, tilt within 5 % (also in
 *                 mismatch mode)
 *    obstructed   the hole edge found at epsilon R0
 *    null         no edge at z >= 5
 *    injected     an unrelated edge is "unassigned"
 *    module       exports no subtraction and changes no input
 *
 * The saturated-centre criterion is tested with MLRLocal.js (MLRLocal.test.js).
 * The measured values are printed with each test name's numbers in the
 * assertion messages.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const G = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRGhostDisc.js" ) ).context;

const TARGET_R0 = 1;          // px, design 9.2
const TARGET_CENTRE = 1.5;    // px
const TARGET_TILT = 0.05;     // relative, design 12 (M5)
const GHOST_Z = 5;

// ----------------------------------------------------------------------------
// Scenes and the measurement
// ----------------------------------------------------------------------------

const s_scenes = {};

function Scene( name, options )
{
   const key = name + JSON.stringify( options || {} );
   if ( s_scenes[key] === undefined )
      s_scenes[key] = S.MLRStandardScene( name, Object.assign( { keepLayers: false }, options || {} ) );
   return s_scenes[key];
}

/*
 * The scene's own instrument: pitch of the camera (2x2-binned C5A-100M for
 * the IC2220 train), times the scene scale.
 */
function SceneOptions( scene )
{
   const mono = scene.channelCount === 1;
   return {
      focalRatio: scene.truth.instrument.focalRatio,
      obstruction: scene.truth.instrument.obstruction,
      sImgUm: (mono ? 7.52 : 3.76)*scene.scale,
      lengthScale: scene.scale,
      reflectors: scene.truth.reflectors
   };
}

/*
 * Star measurement and ghost-disc measurement of channels (default: the
 * scene's composite), starting from the rounded true star position.
 */
function Measure( scene, channels )
{
   const ch = channels || scene.composite;
   const t = scene.truth.star;
   const star = G.MLRMeasureStar( ch, scene.width, scene.height, Math.round( t.x ), Math.round( t.y ), {} );
   const result = G.MLRMeasureGhostDiscs( ch, scene.width, scene.height, star,
                                          Object.assign( SceneOptions( scene ), { levels: star.levels } ) );
   return { star, result };
}

const s_measured = {};

function Measured( name, options )
{
   const key = name + JSON.stringify( options || {} );
   if ( s_measured[key] === undefined )
      s_measured[key] = Measure( Scene( name, options ) );
   return s_measured[key];
}

function ZeroTruth( scene, reflectorId )
{
   return S.MLRSyntheticComponent( scene, reflectorId, "zero" );
}

/*
 * The ghost edge nearest a truth disc (by its first channel's radius).
 */
function EdgeFor( result, truth )
{
   let best = null;
   for ( const e of result.edges )
      if ( e.isGhost && (best === null || Math.abs( e.R0 - truth.R0[truth.R0.length - 1] ) <
                                          Math.abs( best.R0 - truth.R0[truth.R0.length - 1] )) )
         best = e;
   return best;
}

function TiltError( train, truth )
{
   return Math.hypot( train.tilt.a0 - truth.a0, train.tilt.b0 - truth.b0 )/Math.hypot( truth.a0, truth.b0 );
}

/*
 * Checks one scene against the window-class criteria: every truth disc
 * found as a ghost edge, per-channel R0 within 1 px of its own truth in the
 * counted channels, centre within 1.5 px, all discs in the train, tilt
 * within 5 %.
 */
function CheckDiscs( scene, result, label )
{
   const zero = scene.truth.components.filter( c => c.part === "zero" );
   const members = [];
   for ( const z of zero )
   {
      const e = EdgeFor( result, z );
      assert.ok( e !== null, label + ": " + z.reflectorId + " found" );
      let counted = 0;
      for ( let c = 0; c < scene.channelCount; ++c )
      {
         const p = e.perChannel[c];
         if ( !p.counted )
            continue;
         ++counted;
         Near( p.R0, z.R0[c], TARGET_R0, label + ": " + z.reflectorId + " R0, channel " + c );
      }
      assert.ok( counted > 0, label + ": " + z.reflectorId + " has a counted channel" );
      Near( Math.hypot( e.cx - z.centre.x, e.cy - z.centre.y ), 0, TARGET_CENTRE, label + ": " + z.reflectorId + " centre" );
      assert.ok( e.z >= GHOST_Z, label + ": " + z.reflectorId + " step z " + e.z );
      members.push( result.edges.indexOf( e ) );
   }
   assert.ok( result.train !== null, label + ": a train" );
   assert.deepEqual( Array.from( result.train.members ).sort(), members.sort(), label + ": every disc in the train" );
   Near( TiltError( result.train, scene.truth.tilt ), 0, TARGET_TILT, label + ": tilt" );
}

// ----------------------------------------------------------------------------
// Building blocks
// ----------------------------------------------------------------------------

Test( "search range: R0 = h/(N sImg) for h in 3 ... 45 mm, never inside rCore + 5", () =>
{
   const r = G.MLRGhostSearchRange( { focalRatio: 6.08, sImgUm: 3.76, rCore: 55, width: 9544, height: 6361 } );
   Near( r.rMin, 3000/(6.08*3.76), 1e-9, "rMin" );
   Near( r.rMax, 45000/(6.08*3.76), 1e-9, "rMax (45 mm since M6, R7)" );
   assert.ok( r.fromPhysics );
   const near = G.MLRGhostSearchRange( { focalRatio: 6.08, sImgUm: 3.76, rCore: 200 } );
   Near( near.rMin, 205, 1e-12, "rCore + 5" );
   const blind = G.MLRGhostSearchRange( { rCore: 10, width: 300, height: 400, lengthScale: 5 } );
   Near( blind.rMin, 11, 1e-12, "rCore + 5/lengthScale" );
   Near( blind.rMax, 250, 1e-12, "half diagonal" );
   assert.ok( !blind.fromPhysics );
} );

Test( "polar circle fit: exact on clean points, outliers rejected", () =>
{
   const n = 72;
   const theta = new Float64Array( n );
   const r = new Float64Array( n );
   for ( let i = 0; i < n; ++i )
   {
      theta[i] = (i + 0.5)*2*Math.PI/n;
      r[i] = 40 + 3*Math.cos( theta[i] ) - 1.5*Math.sin( theta[i] ) + ((i % 9 === 0) ? 6 : 0);
   }
   const f = G.MLRGhostPolarCircleFit( theta, r, true, 1e-6 );
   Near( f.R, 40, 1e-6, "R" );
   Near( f.dx, 3, 1e-6, "dx" );
   Near( f.dy, -1.5, 1e-6, "dy" );
   assert.equal( f.used, n - 8, "the 8 outliers get zero weight" );
} );

/*
 * A disc of radius R about (cx, cy) with a linear ramp of width w on a flat
 * background or a power-law halo about (hx, hy).
 */
function DiscImage( W, H, cx, cy, R, A, w, halo )
{
   const img = new Float32Array( W*H );
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         let p = 0.5 - (Math.hypot( x - cx, y - cy ) - R)/w;
         p = (p < 0) ? 0 : ((p > 1) ? 1 : p);
         let v = 4e-3 + A*p;
         if ( halo !== null )
            v += halo.level*Math.pow( 1 + ((x - halo.x)*(x - halo.x) + (y - halo.y)*(y - halo.y))/2.25, -1.3 );
         img[y*W + x] = v;
      }
   return img;
}

Test( "full-resolution refinement: sharp and wide edges on a flat field and on a halo", () =>
{
   const W = 300;
   const H = 300;
   const cx = 150.3;
   const cy = 149.6;
   const halo = { x: cx - 4.3, y: cy + 0.7, level: 8.1e-3*Math.pow( 42.25*42.25/2.25, 1.3 ) };
   for ( const [ w, h, rTol, sTol ] of [ [ 1.1, null, 0.01, 0.005 ], [ 4.4, null, 0.02, 0.06 ],
                                         [ 1.1, halo, 0.02, 0.01 ], [ 4.4, halo, 0.75, 0.2 ] ] )
   {
      const img = DiscImage( W, H, cx, cy, 42.25, 4e-4, w, h );
      const r = G.MLRGhostRefineEdge( img, W, H, { cx: cx + 0.6, cy: cy - 0.4, R: 41.8 },
                                      { lengthScale: 8, trendCentre: (h !== null) ? { x: h.x, y: h.y } : null } );
      const label = "w " + w + (h !== null ? " on a halo" : "");
      Near( r.R, 42.25, rTol, label + ": R" );
      Near( Math.hypot( r.cx - cx, r.cy - cy ), 0, rTol, label + ": centre" );
      Near( r.step/4e-4, 1, sTol, label + ": step" );
      assert.ok( r.z > 50, label + ": z " + r.z );
   }
   // a hole edge: polarity -1, centre held
   const ring = DiscImage( W, H, cx, cy, 42.25, 4e-4, 1.1, null );
   const hole = DiscImage( W, H, cx, cy, 16.5, -4e-4, 1.1, null );
   for ( let k = 0; k < ring.length; ++k )
      ring[k] += hole[k] - 4e-3;
   const rh = G.MLRGhostRefineEdge( ring, W, H, { cx, cy, R: 16 },
                                    { lengthScale: 8, polarity: -1, fitCentre: false, adaptBand: false, band: 5 } );
   Near( rh.R, 16.5, 0.02, "hole R" );
   assert.equal( rh.cx, cx, "hole centre held" );
   Near( rh.step/-4e-4, 1, 0.03, "hole step" );
   assert.ok( rh.z > 50, "hole z" );
} );

Test( "grouping: offsets that scale with radius form the train; the strongest group wins", () =>
{
   const edges = [
      { R0: 338, dx: 34.3, dy: -5.5, u: { x: 34.3/338, y: -5.5/338 }, sigmaU: 0.002, z: 40 },
      { R0: 400, dx: 40.6, dy: -6.5, u: { x: 40.6/400, y: -6.5/400 }, sigmaU: 0.003, z: 12 },
      { R0: 259, dx: 0.5, dy: 0.2, u: { x: 0.5/259, y: 0.2/259 }, sigmaU: 0.002, z: 8 },
      { R0: 470, dx: -20, dy: 25, u: { x: -20/470, y: 25/470 }, sigmaU: 0.002, z: 9 }
   ];
   const g = G.MLRGhostGroupTrains( edges, { focalRatio: 6.08 } );
   assert.deepEqual( Array.from( g.train.members ), [ 0, 1 ] );
   assert.deepEqual( Array.from( g.unassigned ), [ 2, 3 ] );
   const expected = G.MLRTiltFromOffset( 34.3, -5.5, 2*6.08*338 );
   Near( g.train.tilt.a0, expected.a, 2e-4, "a0" );
   Near( g.train.tilt.b0, expected.b, 2e-4, "b0" );
   // a stronger unrelated edge would be the train: the summed z decides
   const swapped = edges.map( e => Object.assign( {}, e ) );
   swapped[2].z = 60;
   assert.deepEqual( Array.from( G.MLRGhostGroupTrains( swapped, { focalRatio: 6.08 } ).train.members ), [ 2 ] );
   // without a focal ratio there is no tilt, the grouping is the same
   const noN = G.MLRGhostGroupTrains( edges, {} );
   assert.equal( noN.train.tilt, null );
   assert.deepEqual( Array.from( noN.train.members ), [ 0, 1 ] );
} );

// ----------------------------------------------------------------------------
// M5 acceptance on the standard scenes
// ----------------------------------------------------------------------------

Test( "window: both edges found, R0 within 1 px, centre within 1.5 px, one train, tilt within 5 %", () =>
{
   const scene = Scene( "window" );
   const { result } = Measured( "window" );
   CheckDiscs( scene, result, "window" );
   assert.equal( result.edges.filter( e => e.isGhost ).length, 2, "exactly the two discs" );
   assert.equal( result.unassigned.length, 0 );
   // the reflector ids and the MLRSource.ghost entries of design 6.3
   assert.deepEqual( Array.from( result.ghost, g => g.reflectorId ), [ "windowInner", "windowOuter" ] );
   for ( const g of result.ghost )
   {
      assert.equal( g.step.length, 3 );
      assert.equal( g.edgeWidth.length, 3 );
      assert.ok( g.z >= GHOST_Z );
   }
   // the red disc is 3.5 % larger than G and B (R5), and kept per channel
   const inner = EdgeFor( result, ZeroTruth( scene, "windowInner" ) );
   assert.ok( inner.perChannel[0].R0 - inner.perChannel[1].R0 > 1, "red rim: " + inner.perChannel[0].R0 + " vs " +
                                                                  inner.perChannel[1].R0 );
}, { slow: true } );

Test( "window in mismatch mode (ray-summed discs, pupil, jitter): the same targets", () =>
{
   const scene = Scene( "window", { mismatch: true } );
   CheckDiscs( scene, Measured( "window", { mismatch: true } ).result, "window mismatch" );
}, { slow: true } );

Test( "obstructed: annular disc measured, hole edge found at epsilon R0", () =>
{
   const scene = Scene( "obstructed" );
   const { result } = Measured( "obstructed" );
   CheckDiscs( scene, result, "obstructed" );
   const z = ZeroTruth( scene, "filter" );
   const e = EdgeFor( result, z );
   assert.ok( e.hole !== null && e.hole.found, "hole found, z " + (e.hole && e.hole.z) );
   assert.ok( e.hole.z >= GHOST_Z );
   Near( e.hole.R, z.holeRadius[0], TARGET_R0, "hole radius vs pupil radius epsilon" );
   Near( e.hole.R/e.R0, scene.truth.instrument.obstruction, 0.01, "hole/R0 = epsilon" );
} );

Test( "null: no edge at z >= 5, no train, nothing to hand on", () =>
{
   for ( const seed of [ 1, 2 ] )
   {
      const { result } = Measured( "null", { seed } );
      for ( const e of result.edges )
         assert.ok( e.z < GHOST_Z, "seed " + seed + ": edge at R0 " + e.R0 + " has z " + e.z );
      assert.equal( result.train, null );
      assert.equal( result.ghost.length, 0 );
   }
}, { slow: true } );

Test( "an injected unrelated edge is unassigned; the train keeps the two window discs", () =>
{
   const scene = Scene( "window" );
   const t = scene.truth.star;
   const channels = Array.from( scene.composite, a => Float32Array.from( a ) );
   // a ring centred on the star (Sirius's unexplained 259 px edge, scaled)
   // and a disc offset the other way (the 470 px edge)
   const extra = [ DiscImage( scene.width, scene.height, t.x, t.y, 259/8, 6e-4, 1.2, null ),
                   DiscImage( scene.width, scene.height, t.x - 2.94, t.y + 2.94, 470/8, 1.5e-4, 1.2, null ) ];
   for ( const c of channels )
      for ( const img of extra )
         for ( let k = 0; k < c.length; ++k )
            c[k] += img[k] - 4e-3;
   const { result } = Measure( scene, channels );
   CheckDiscs( scene, result, "injected" );
   const unassigned = Array.from( result.unassigned, i => result.edges[i].R0 ).sort( ( a, b ) => a - b );
   assert.equal( unassigned.length, 2, "both injected edges are ghost-strength and unassigned: " + unassigned );
   Near( unassigned[0], 259/8, TARGET_R0, "the centred ring" );
   Near( unassigned[1], 470/8, TARGET_R0, "the opposite-offset disc" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// Measure-only
// ----------------------------------------------------------------------------

Test( "measure-only: no subtraction or rendering function, and the input is not modified", () =>
{
   const fs = require( "node:fs" );
   const source = fs.readFileSync( path.join( ROOT, "src", "core", "MLRGhostDisc.js" ), "utf8" );
   const names = Array.from( source.matchAll( /^function\s+(\w+)/gm ), m => m[1] );
   assert.ok( names.indexOf( "MLRMeasureGhostDiscs" ) >= 0 && names.length >= 8, names.join( ", " ) );
   for ( const k of names )
      assert.ok( !/subtract|remove|correct|apply|render|inpaint|clean|write/i.test( k ), "exports " + k );
   const scene = Scene( "obstructed" );
   const before = Array.from( scene.composite, a => Float32Array.from( a ) );
   Measured( "obstructed" );
   for ( let c = 0; c < before.length; ++c )
      assert.ok( before[c].every( ( v, k ) => Object.is( v, scene.composite[c][k] ) ), "channel " + c + " unchanged" );
} );

Test( "determinism: a repeated measurement is identical", () =>
{
   const scene = Scene( "obstructed" );
   const a = Measure( scene );
   const b = Measure( scene );
   const strip = r => JSON.stringify( r.result, ( k, v ) => (k === "edgeSearch") ? undefined :
                                      ((v !== null && typeof v === "object" && typeof v.length === "number" && !Array.isArray( v )) ?
                                       Array.from( v ) : v) );
   assert.equal( strip( a ), strip( b ) );
   assert.equal( a.star.x, b.star.x );
} );

// ----------------------------------------------------------------------------
// EOF MLRGhostDisc.test.js - Released 2026-11-29
