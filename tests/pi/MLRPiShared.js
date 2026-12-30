// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight and Node test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRPiShared.js - Released 2026-11-29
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
 * Code shared by the PixInsight tests (tests/pi/MLRPiTests.js) and their
 * Node reference (tests/pi/reference.js): the plan input and options of a
 * synthetic scene, checksums of images, the summary of a run that the two
 * sides compare, and the comparison itself. Pure ES: loaded by
 * tools/pjsr-node.js in Node and #included in PixInsight.
 */

#ifndef __MLRPiShared_js
#define __MLRPiShared_js

#include "../../src/core/MLRSynthetic.js"
#include "../../src/core/MLRPlan.js"
#include "../../src/core/MLRSky.js"
#include "../../src/core/MLRSurveys.js"

/*
 * The synthetic scene of an entry of tests/pi/scenes.json.
 */
/*
 * M11d (design 9.1, "In PixInsight"): the warped stepped scene of the
 * interior stage alone (as tools/check-regression.js's steppedWarped, with
 * the (0,-1) disc given a concentric ripple of its own so that a rings
 * table is kept): MLRSyntheticStageScene()'s spec.
 */
function MLRTestStageSpec()
{
   const H = 8;
   const count = 25;
   const stride = 2*H + 1;
   const coef = new Float64Array( count*stride );
   for ( let k = 0; k < count; ++k )
   {
      coef[k*stride] = 0.9;
      for ( let h = 1; h <= H; h += 2 )
         coef[k*stride + 2*h - 1] = -1.2*(2/Math.PI)*((((h - 1)/2) % 2 === 0) ? 1 : -1)/h;
   }
   const step = { rho0: 0, step: 0.05, count, harmonics: H, coef, mirror: false };
   return { seed: 7, noise: 0.03, edgeWidth: 16, template: () => step,
            align: ( m, n ) => (m === 1 && n === 0) ? { tx: 3, ty: -2, outer: Float64Array.from( [ 0.02, 0, 0, 0.01, 0 ] ),
                                                      hole: Float64Array.from( [ 0.015, 0, 0, 0, 0 ] ) } : null,
            sector: ( m, n, phi ) => (m === 0 && n === 1) ? 1 + 0.3*Math.sign( Math.cos( 2*phi ) ) : 1,
            factor: ( m, n, dx, dy ) => (m === 0 && n === -1) ? 1 + 0.15*Math.sin( 2*Math.PI*Math.hypot( dx, dy )/30 ) : 1 };
}

/*
 * The stage's verdicts on a lattice of that scene, as text: the candidates,
 * the alignment per class, the feet, the rings per disc.
 */
function MLRTestStageVerdicts( L )
{
   const A = L.interiorAlignment;
   return JSON.stringify( {
      candidates: (L.interiorClasses || []).map( c => c.key + ":" + c.candidate ),
      alignment: (A !== null && A !== undefined && A.classes !== undefined) ? A.classes.map( c => c.key + ":" + c.kept ) : [],
      feet: (L.interiorFeet !== undefined) ? [ L.interiorFeet.outer.kept, L.interiorFeet.hole.kept ] : null,
      rings: (L.ownRings !== undefined) ? L.ownRings.report.map( d => d.order + ":" + d.kept ) : [] } );
}

/*
 * M11e (design 9.1, "In PixInsight"): the background floor's area on the
 * darkRing scene (clean sky left of its disc), and the scene and plan both
 * sides correct with it.
 */
var MLR_TEST_FLOOR_AREA = [ 16, 200, 144, 584 ];

function MLRTestFloorScene( options )
{
   return MLRStandardScene( "darkRing", options || {} );
}

function MLRTestScene( entry )
{
   return MLRSyntheticScene( MLRSyntheticSceneSpec( entry.name, entry.options || {} ) );
}

/*
 * The FITS keywords of an entry as [ { name, value } ].
 */
function MLRTestKeywords( entry )
{
   return entry.keywords.map( k => ( { name: k[0], value: k[1] } ) );
}

/*
 * The MLRPlanRun() options of an entry: its plan options plus the scene's
 * focal ratio and obstruction as user values.
 */
function MLRTestPlanOptions( entry, scene )
{
   const o = JSON.parse( JSON.stringify( entry.plan || {} ) );
   o.focalRatio = scene.truth.instrument.focalRatio;
   o.obstruction = scene.truth.instrument.obstruction;
   return o;
}

/*
 * D313 (design 7.47): a scene behind a bright nebula of three lines, and the
 * same field through three other filters, which see the lines in other
 * mixes, with the same stars, noise of their own (entry's scene again with
 * another noiseSeed) and none of the pattern: { image, starless
 * (whole channels), others: [ { image, starless } ], nebula: [ per channel,
 * what was added to the scene ] }. strength: the nebula's structure in
 * units of the pattern's brightness (light).
 */
function MLRTestNebulaScene( entry, scene, light, strength )
{
   const W = scene.width;
   const H = scene.height;
   const Line = seed =>
   {
      let s = seed;
      const out = new Float32Array( W*H );
      for ( const width of [ 9, 19, 41, 83, 167 ] )
      {
         const a = new Float64Array( W*H );
         for ( let q = 0; q < a.length; ++q )
         {
            s = (s*1103515245 + 12345)%2147483648;
            a[q] = s/2147483648 - 0.5;
         }
         MLRSkyBox( a, W, H, width, true );
         let sum = 0;
         for ( let q = 0; q < a.length; ++q )
            sum += a[q]*a[q];
         const k = strength*light*Math.pow( width/83, 0.9 )/Math.sqrt( sum/a.length );
         for ( let q = 0; q < a.length; ++q )
            out[q] += k*a[q];
      }
      let low = 0;
      for ( let q = 0; q < out.length; ++q )
         low = Math.min( low, out[q] );
      return out.map( v => v - low );
   };
   const lines = [ Line( 5 ), Line( 17 ), Line( 29 ) ];
   const Mix = ( mix, tilt ) =>
   {
      const out = new Float32Array( W*H );
      for ( let q = 0; q < out.length; ++q )
         for ( let k = 0; k < 3; ++k )
            out[q] += mix[k]*(1 + tilt*((k + 1)%3 - 1)*((q%W)/W - 0.5))*lines[k][q];
      return out;
   };
   const nebula = scene.composite.map( ( X, c ) => Mix( [ 0.5, 0.7 - 0.2*c, 0.4 + 0.2*c ], 0.3 ) );
   const stars = scene.clean.map( ( X, c ) => X.map( v => v - scene.truth.skyLevel[c] ) );
   const image = scene.composite.map( ( X, c ) => X.map( ( v, q ) => v + nebula[c][q] ) );
   const Stars = seed =>
   {
      const copy = MLRSyntheticScene( Object.assign( MLRSyntheticSceneSpec( entry.name, entry.options || {} ), { noiseSeed: seed } ) );
      return copy.clean[0].map( v => v - copy.truth.skyLevel[0] );
   };
   return { image, nebula, starless: image.map( ( X, c ) => X.map( ( v, q ) => v - stars[c][q] ) ),
            others: [ [ 1.0, 0.2, 0.1 ], [ 0.2, 0.9, 0.3 ], [ 0.4, 0.3, 1.0 ] ].map( ( m, i ) =>
            {
               const own = Stars( 9001 + i );
               const starless = Mix( m, 0 ).map( v => v + 2e-3 );
               return { image: [ starless.map( ( v, q ) => v + 0.5*own[q] ) ], starless: [ starless ] };
            } ) };
}

/*
 * M11k (design 9.1, "In PixInsight"): noSourceRefused's scene, a pattern
 * about a star too faint to cause it (obstructedVanes with the option
 * faintSource), and its plan options: the obstructedVanes entry's, with no
 * blind search.
 */
function MLRTestNoSourceScene()
{
   return MLRStandardScene( "obstructedVanes", { faintSource: { star: 0.03, gain: 15 } } );
}

function MLRTestNoSourcePlanOptions( entry, scene )
{
   const o = MLRTestPlanOptions( entry, scene );
   o.pipeline = Object.assign( {}, o.pipeline || {}, { blindFits: 0 } );
   return o;
}

/*
 * Checksum of a list of arrays: { count, sum, sumSq, hash } with hash an
 * FNV-1a over the Float32 bit patterns (equal hashes: bit-identical).
 */
function MLRTestChecksum( arrays )
{
   let sum = 0;
   let sumSq = 0;
   let count = 0;
   let hash = 0x811c9dc5;
   const f = new Float32Array( 1 );
   const u = new Uint32Array( f.buffer );
   for ( const a of arrays )
      for ( let i = 0; i < a.length; ++i )
      {
         const v = a[i];
         sum += v;
         sumSq += v*v;
         ++count;
         f[0] = v;
         hash = Math.imul( hash ^ u[0], 0x01000193 ) >>> 0;
      }
   return { count, sum, sumSq, hash };
}

/*
 * The summary of a pipeline run that the PixInsight and Node sides compare.
 */
function MLRTestSummary( result, removal, corrected, mask )
{
   return {
      sources: result.report.map( s => ( {
         method: s.method, x: s.x, y: s.y, cx: s.patternCentre.x, cy: s.patternCentre.y,
         lattices: s.lattices.map( L => ( { K: L.K, s: L.s, discRadius: L.discRadius, epsilon: L.epsilon, z: L.z,
                                           accepted: L.accepted, ladder: L.ladder.slice( 0, 3 ) } ) )
      } ) ),
      removal: { changed: removal.changed, clamped: removal.clamped },
      corrected,
      mask
   };
}

/*
 * Differences between two summaries beyond the tolerances: lengths
 * relative tol.relative, positions tol.px, z tol.z, checksums (sum and sumSq)
 * relative tol.checksum, changed counts tol.count (relative). Returns
 * [ text ].
 */
function MLRTestCompare( a, b, tol )
{
   const out = [];
   function Rel( name, x, y, t )
   {
      if ( !(Math.abs( x - y ) <= t*Math.max( Math.abs( x ), Math.abs( y ), 1e-30 )) )
         out.push( name + ": " + x + " vs " + y );
   }
   function Abs( name, x, y, t )
   {
      if ( !(Math.abs( x - y ) <= t) )
         out.push( name + ": " + x + " vs " + y );
   }
   if ( a.sources.length !== b.sources.length )
   {
      out.push( "source count " + a.sources.length + " vs " + b.sources.length );
      return out;
   }
   for ( let i = 0; i < a.sources.length; ++i )
   {
      const p = a.sources[i];
      const q = b.sources[i];
      if ( p.method !== q.method )
         out.push( "source " + i + " method " + p.method + " vs " + q.method );
      Abs( "source " + i + " x", p.x, q.x, tol.px );
      Abs( "source " + i + " y", p.y, q.y, tol.px );
      Abs( "source " + i + " centre x", p.cx, q.cx, tol.px );
      Abs( "source " + i + " centre y", p.cy, q.cy, tol.px );
      if ( p.lattices.length !== q.lattices.length )
      {
         out.push( "source " + i + " lattice count " + p.lattices.length + " vs " + q.lattices.length );
         continue;
      }
      for ( let k = 0; k < p.lattices.length; ++k )
      {
         const L = p.lattices[k];
         const M = q.lattices[k];
         const n = "source " + i + " lattice " + k + " ";
         Rel( n + "K", L.K, M.K, tol.relative );
         Rel( n + "s", L.s, M.s, tol.relative );
         Rel( n + "disc", L.discRadius, M.discRadius, tol.relative );
         Abs( n + "epsilon", L.epsilon, M.epsilon, tol.relative );
         Abs( n + "z", L.z, M.z, tol.z );
         if ( L.accepted !== M.accepted )
            out.push( n + "accepted " + L.accepted + " vs " + M.accepted );
         for ( let j = 0; j < 3; ++j )
            Abs( n + "ladder " + (j + 1), L.ladder[j], M.ladder[j], tol.px );
      }
   }
   Rel( "changed samples", a.removal.changed, b.removal.changed, tol.count );
   Rel( "clamped samples", a.removal.clamped + 1, b.removal.clamped + 1, tol.count );
   for ( const name of [ "corrected", "mask" ] )
      if ( a[name] !== null && b[name] !== null )
      {
         Rel( name + " sum", a[name].sum, b[name].sum, tol.checksum );
         Rel( name + " sumSq", a[name].sumSq, b[name].sumSq, tol.checksum );
      }
   return out;
}

#endif   // __MLRPiShared_js

// ----------------------------------------------------------------------------
// EOF MLRPiShared.js - Released 2026-11-29
