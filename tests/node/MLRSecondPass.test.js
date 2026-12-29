// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRSecondPass.test.js - Released 2026-11-29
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
 * Tests of the second pass of design 7.6 with the cheap trigger of D20
 * (milestone M9b): the cost formula T2, the triggers, the starless
 * exception, and a scene that lands in the band z 4.5 to 6 at its first
 * pass. The 200-null calibration is tools/calibrate-second-pass.js (too slow
 * for the suite).
 *
 * The near-miss scene: obstructedVanes at scale 8 with its nebula and field
 * stars removed, the noise four times the scene's and the lattice at 0.1 of
 * its amplitude, fitted at factor 4 (32 full-resolution px), so that the
 * second pass can halve it. Its first pass lands at z 5.83 with a score ten
 * times the rotated null. No synthetic lattice of this train was found that
 * lands in the band with a score under twice the null and is the right
 * lattice (the nebula that lowers the ratio also moves the scan peak to
 * another K), so the cheap trigger is shown on the same scene with the
 * near-miss null ratio raised above the scene's (secondPassNull 20).
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;

const HALPHA_S = 0.6563/3.76;

// ----------------------------------------------------------------------------
// The cost formula and the triggers (no fit)
// ----------------------------------------------------------------------------

Test( "D20 cost formula: T2 is 33 s (IC2220), 79 s (61 MP mono) and 690 s (Sirius), exactly as the formula gives", () =>
{
   const frames = [
      { W: 5832, H: 4375, c: 1, mode: P.MLRSecondPassMode( 1, HALPHA_S ), T: 33 },
      { W: 9576, H: 6388, c: 1, mode: P.MLRSecondPassMode( 1, HALPHA_S ), T: 79 },
      { W: 9544, H: 6361, c: 3, mode: P.MLRSecondPassMode( 3, 0 ), T: 690 }
   ];
   for ( const f of frames )
   {
      const cost = P.MLRSecondPassCost( f.W, f.H, f.c, 8, f.mode );
      const formula = 4.0e-8*f.W*f.H*f.c + 2.0e-5*(f.W*f.H/16)*f.mode;
      assert.ok( cost.seconds === formula, "the formula, bit for bit: " + cost.seconds + " vs " + formula );
      assert.equal( Math.round( cost.seconds ), f.T, f.W + "x" + f.H + "x" + f.c );
      assert.equal( cost.b2, 4 );
   }
   assert.equal( P.MLRSecondPassMode( 1, HALPHA_S ), 1, "mono narrowband" );
   assert.equal( P.MLRSecondPassMode( 1, 0 ), 3, "mono broadband" );
   assert.equal( P.MLRSecondPassMode( 3, 0 ), 9, "decorrelated RGB" );
   assert.equal( P.MLRSecondPassCost( 1000, 1000, 1, 3, 1 ).b2, 2, "b2 is at least 2" );
} );

/*
 * A first-pass fit as MLRLocateSecondPass() reads it, and mock maps of fit
 * factor 8 (a pass that gets past the trigger would build maps and fail) or
 * 2 (a pass that gets past the trigger stops at the factor check, since 2
 * cannot be halved), so the trigger decision is seen without a fit.
 */
function MockPass( width, height, factor, L1, options )
{
   const maps = { factor, channels: 1 };
   const fit = { lattices: [ L1 ] };
   return P.MLRLocateSecondPass( [], width, height, maps, fit, {}, [], [], -1, { s: HALPHA_S }, options || {} ).report;
}

Test( "D20 triggers: a frame over 60 s without a near miss is not retried; a near miss runs at any cost; a cheap frame runs", () =>
{
   const nearMiss = { z: 5.5, score: 0.03, nullScore: 0.01, sumZ: 6 };
   const notNear = { z: 5.5, score: 0.015, nullScore: 0.01, sumZ: 6 };   // score/null 1.5
   const outOfBand = { z: 4.2, score: 0.03, nullScore: 0.01, sumZ: 6 };
   // 61 MP mono narrowband at factor 8: T2 79 s
   let r = MockPass( 9576, 6388, 8, notNear );
   assert.equal( r.cheap, false );
   assert.equal( r.nearMiss, false );
   assert.equal( r.trigger, undefined, "not retried" );
   assert.equal( r.tried, false );
   assert.ok( /not a near miss and not cheap/.test( r.reason ), r.reason );
   Near( r.T2, 79, 0.5, "T2" );
   // a near miss runs at any cost (factor 2: T2 308 s)
   r = MockPass( 9576, 6388, 2, nearMiss );
   assert.ok( r.T2 > 60 );
   assert.equal( r.trigger, "nearMiss", "a near miss runs at any cost" );
   // a 1.6 MP mono narrowband frame at factor 2: T2 8 s, cheap
   r = MockPass( 1458, 1094, 2, notNear );
   assert.equal( r.cheap, true );
   assert.equal( r.trigger, "cheap" );
   r = MockPass( 1458, 1094, 2, notNear, { secondPassCheap: false } );
   assert.equal( r.trigger, undefined, "secondPassCheap false: the M9 near-miss rule alone" );
   r = MockPass( 1458, 1094, 2, notNear, { secondPassCheapSeconds: 5 } );
   assert.equal( r.trigger, undefined, "the limit is a parameter" );
   // out of the band: nothing, whatever the cost
   r = MockPass( 1458, 1094, 2, outOfBand );
   assert.equal( r.trigger, undefined );
   assert.ok( /not in the band/.test( r.reason ), r.reason );
   // R17 (D43, [Search harder]): secondPass "force" runs it below the band,
   // and on a costly frame without a near miss
   r = MockPass( 1458, 1094, 2, outOfBand, { secondPass: "force" } );
   assert.equal( r.trigger, "requested", "requested below the band" );
   r = MockPass( 9576, 6388, 2, notNear, { secondPass: "force" } );
   assert.equal( r.trigger, "requested", "requested on a costly frame" );
   r = MockPass( 1458, 1094, 2, nearMiss, { secondPass: "force" } );
   assert.equal( r.trigger, "nearMiss", "a near miss keeps its own trigger" );
   r = MockPass( 1458, 1094, 2, { z: 6.5, score: 0.03, nullScore: 0.01, sumZ: 6 }, { secondPass: "force" } );
   assert.equal( r.trigger, undefined, "an accepted first pass is not refitted" );
} );

// ----------------------------------------------------------------------------
// A scene in the band
// ----------------------------------------------------------------------------

const s_runs = {};

function NearMissScene()
{
   if ( s_runs.scene === undefined )
   {
      const spec = S.MLRSyntheticSceneSpec( "obstructedVanes", { keepLayers: false } );
      spec.nebula.amplitude = [ 0 ];
      spec.fieldStars.density = 0;
      spec.noise.sigma = spec.noise.sigma.map( v => 4*v );
      spec.amplitudes.filter.lattice = [ spec.amplitudes.filter.lattice[0].map( v => 0.1*v ) ];
      s_runs.scene = S.MLRSyntheticScene( spec );
   }
   return s_runs.scene;
}

function Locate( key, extra )
{
   if ( s_runs[key] === undefined )
   {
      const sc = NearMissScene();
      const maps = P.MLRBuildMaps( sc.composite, sc.width, sc.height, 4 );
      const o = Object.assign( {
         focalRatio: 6.8, obstruction: 0.39, sImgUm: 7.52*sc.scale, pitchUm: 3.76*sc.scale, lengthScale: sc.scale, factor: 4,
         s: HALPHA_S, maxSources: 1, blindFits: 1, vanes: { anglesDeg: [ 40, 129.5 ] }, maps }, extra || {} );
      // the scene lands in the band with the scan's own template; the
      // refined-pupil acceptance of M9b (design 7.6) already accepts it at
      // the first pass (z 5.81 rescored to 8.4), so the second-pass tests
      // run with that re-scoring off
      o.fitOptions = Object.assign( { acceptRefinedPupil: false }, o.fitOptions || {} );
      s_runs[key] = P.MLRLocateSources( sc.composite, sc.width, sc.height, o );
   }
   return s_runs[key];
}

function StarRecord( r )
{
   return r.candidates.filter( c => c.kind === "star" )[0];
}

Test( "second pass, near miss: a first pass at z 5 to 6 is retried at half the factor and accepted through every guard", () =>
{
   const r = Locate( "default" );
   const c = StarRecord( r );
   assert.ok( c.secondPass !== undefined, "the second pass was considered" );
   const sp = c.secondPass;
   assert.ok( sp.firstZ >= 4.5 && sp.firstZ < 6, "first-pass z " + sp.firstZ );
   assert.equal( sp.trigger, "nearMiss" );
   assert.equal( sp.tried, true );
   assert.equal( sp.factor, 2 );
   for ( const [ k, v ] of Object.entries( sp.guards ) )
      assert.equal( v, true, "guard " + k );
   assert.ok( sp.z >= 6 && sp.z >= sp.firstZ, "second-pass z " + sp.z );
   assert.equal( r.sources.length, 1 );
   const L = r.sources[0].lattices[0];
   assert.equal( L.acceptedBy, "secondPass" );
   assert.equal( L.secondPassTrigger, "nearMiss" );
   assert.ok( L.secondPassCost > 0 && L.secondPassCost < 60, "T2 " + L.secondPassCost );
   assert.equal( L.zFirstPass, sp.firstZ );
   assert.equal( r.sources[0].method, "star" );
   const truthK = 6462/8;
   Near( L.K, truthK, 0.03*truthK, "K" );
}, { slow: true } );

Test( "second pass, cheap trigger: the same scene with the near-miss null ratio raised is accepted as cheap; off it is not", () =>
{
   const r = Locate( "cheap", { secondPassNull: 20 } );
   const sp = StarRecord( r ).secondPass;
   assert.equal( sp.nearMiss, false );
   assert.equal( sp.trigger, "cheap" );
   assert.equal( r.sources.length, 1 );
   assert.equal( r.sources[0].lattices[0].secondPassTrigger, "cheap" );
   const off = Locate( "cheapOff", { secondPassNull: 20, secondPassCheap: false } );
   assert.equal( StarRecord( off ).secondPass.tried, false, "not retried without the cheap trigger" );
   assert.equal( off.sources.length, 0 );
}, { slow: true } );

Test( "second pass: the scene is hard for M9 (guard 2 compared the refined second pass with the unrefined scan state)", () =>
{
   const r = Locate( "m9guard", { secondPassRefineFirst: false } );
   const sp = StarRecord( r ).secondPass;
   assert.equal( sp.tried, true );
   assert.equal( sp.guards.thresholds, true, "the finer pass finds the lattice" );
   assert.ok( !(sp.guards.sameK && sp.guards.sameCentre), "but M9's guard 2 calls it another lattice" );
   assert.equal( r.sources.length, 0 );
}, { slow: true } );

Test( "second pass, starless exception: with the star removed the strongest blind first pass in the band is retried once", () =>
{
   const spec = S.MLRSyntheticSceneSpec( "obstructedVanes", { keepLayers: false } );
   spec.nebula.amplitude = [ 0 ];
   spec.fieldStars.density = 0;
   spec.noise.sigma = spec.noise.sigma.map( v => 4*v );
   spec.amplitudes.filter.lattice = [ spec.amplitudes.filter.lattice[0].map( v => 0.1*v ) ];
   spec.star.halo = Object.assign( {}, spec.star.halo, { level: 0 } );
   spec.star.streaks = [];
   const sc = S.MLRSyntheticScene( spec );
   const maps = P.MLRBuildMaps( sc.composite, sc.width, sc.height, 4 );
   const o = { focalRatio: 6.8, obstruction: 0.39, sImgUm: 7.52*sc.scale, pitchUm: 3.76*sc.scale, lengthScale: sc.scale,
               factor: 4, s: HALPHA_S, maxSources: 1, blindFits: 2, vanes: { anglesDeg: [ 40, 129.5 ] }, maps };
   const plain = P.MLRLocateSources( sc.composite, sc.width, sc.height, o );
   const blind0 = plain.candidates.filter( c => c.kind === "blind" );
   assert.ok( blind0.every( c => c.secondPass === undefined ), "without the starless flag a blind candidate is never retried" );
   const flagged = P.MLRLocateSources( sc.composite, sc.width, sc.height, Object.assign( {}, o, { imageFlags: { starless: true } } ) );
   const blind = flagged.candidates.filter( c => c.kind === "blind" );
   const retried = blind.filter( c => c.secondPass !== undefined );
   assert.ok( retried.length <= 1, "one retry at most" );
   const firstZ = blind.map( c => c.z ).filter( z => z >= 4.5 && z < 6 );
   if ( firstZ.length > 0 )
   {
      assert.equal( retried.length, 1, "the strongest in the band is retried" );
      assert.equal( retried[0].starlessException, true );
   }
   s_runs.starlessReport = { firstZ: blind.map( c => c.z ), retried: retried.map( c => c.secondPass ),
                             sources: flagged.sources.length, plainSources: plain.sources.length };
}, { slow: true } );

Test( "second pass measurements (printed)", () =>
{
   const d = s_runs.default;
   const lines = [];
   if ( d !== undefined )
   {
      const sp = StarRecord( d ).secondPass;
      lines.push( "near miss: first z " + sp.firstZ.toFixed( 2 ) + ", second z " + sp.z.toFixed( 2 ) + ", T2 " +
                  sp.T2.toFixed( 2 ) + " s, trigger " + sp.trigger + ", first refined K " +
                  ((sp.firstRefined !== undefined) ? sp.firstRefined.K.toFixed( 1 ) : "-") +
                  ", second K " + ((d.sources.length > 0) ? d.sources[0].lattices[0].K.toFixed( 1 ) : "-") + " (truth 807.8)" );
   }
   if ( s_runs.starlessReport !== undefined )
      lines.push( "starless: blind first z " + s_runs.starlessReport.firstZ.map( z => z.toFixed( 2 ) ).join( " " ) +
                  ", retried " + s_runs.starlessReport.retried.length + " (" +
                  s_runs.starlessReport.retried.map( q => q.accepted ? "accepted" : q.reason ).join( "; " ) + "), sources " +
                  s_runs.starlessReport.sources );
   for ( const line of lines )
      console.log( "         " + line );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRSecondPass.test.js - Released 2026-11-29
