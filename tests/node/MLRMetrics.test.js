// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRMetrics.test.js - Released 2026-11-29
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
 * Tests of src/core/MLRMetrics.js (milestone M4): every metric at its
 * extremes (perfect removal, no removal) and under known damage, on the
 * synthetic scenes of MLRSynthetic.js.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const M = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRMetrics.js" ) ).context;

const s_scenes = {};

function Scene( name, options )
{
   const key = name + JSON.stringify( options || {} );
   if ( s_scenes[key] === undefined )
      s_scenes[key] = S.MLRStandardScene( name, options || {} );
   return s_scenes[key];
}

/*
 * Per-channel images f( c, k ) of a scene's layout.
 */
function Make( scene, f )
{
   const out = [];
   for ( let c = 0; c < scene.channelCount; ++c )
   {
      const img = new Float32Array( scene.width*scene.height );
      for ( let k = 0; k < img.length; ++k )
         img[k] = f( c, k );
      out.push( img );
   }
   return out;
}

// ----------------------------------------------------------------------------
// Residual artifact energy
// ----------------------------------------------------------------------------

Test( "residual artifact energy is 0 for perfect removal and 1 for none, exactly", () =>
{
   for ( const name of [ "window", "obstructed", "coverGlass", "subThreshold" ] )
   {
      const sc = Scene( name );
      const perfect = M.MLRResidualArtifactEnergy( sc.clean, sc.clean, sc.artifact );
      const none = M.MLRResidualArtifactEnergy( sc.composite, sc.clean, sc.artifact );
      assert.equal( perfect.ratio, 0, name );
      assert.equal( none.ratio, 1, name );
      for ( let c = 0; c < sc.channelCount; ++c )
      {
         assert.equal( perfect.perChannel[c], 0 );
         if ( none.perChannel[c] === none.perChannel[c] )
            assert.equal( none.perChannel[c], 1 );
      }
      assert.ok( none.artifactNorm > 0 );
   }
   // the window B channel has a zero order but no lattice; the ratio is still defined
   assert.equal( M.MLRResidualArtifactEnergy( Scene( "window" ).composite[2], Scene( "window" ).clean[2],
                                              Scene( "window" ).artifact[2] ).ratio, 1 );
} );

Test( "residual artifact energy scales with the leftover and honours a mask", () =>
{
   const sc = Scene( "window" );
   const half = Make( sc, ( c, k ) => sc.clean[c][k] + 0.5*sc.artifact[c][k] );
   Near( M.MLRResidualArtifactEnergy( half, sc.clean, sc.artifact ).ratio, 0.5, 1e-6 );
   const over = Make( sc, ( c, k ) => sc.clean[c][k] - 0.2*sc.artifact[c][k] );
   Near( M.MLRResidualArtifactEnergy( over, sc.clean, sc.artifact ).ratio, 0.2, 1e-6, "over-subtraction counts too" );
   // only the left half of the frame
   const mask = new Uint8Array( sc.width*sc.height );
   for ( let k = 0; k < mask.length; ++k )
      mask[k] = (k%sc.width < sc.width/2) ? 1 : 0;
   const leftOnly = Make( sc, ( c, k ) => mask[k] ? sc.clean[c][k] : sc.composite[c][k] );
   assert.equal( M.MLRResidualArtifactEnergy( leftOnly, sc.clean, sc.artifact, { mask } ).ratio, 0 );
   assert.ok( M.MLRResidualArtifactEnergy( leftOnly, sc.clean, sc.artifact ).ratio > 0.1 );
   // null scene: undefined
   const nul = Scene( "null" );
   assert.ok( Number.isNaN( M.MLRResidualArtifactEnergy( nul.composite, nul.clean, nul.artifact ).ratio ) );
   assert.throws( () => M.MLRResidualArtifactEnergy( sc.clean, sc.clean[0], sc.artifact ), /channel counts/ );
} );

// ----------------------------------------------------------------------------
// Field stars
// ----------------------------------------------------------------------------

Test( "field-star flux change is 0 for perfect removal and measures a dimmed star field", () =>
{
   for ( const name of [ "window", "coverGlass" ] )
   {
      const sc = Scene( name );
      const perfect = M.MLRFieldStarFluxChange( sc.clean, sc.clean, sc.width, sc.height, sc.truth.fieldStars );
      assert.ok( perfect.count >= 20, name + ": stars inside the pattern " + perfect.count );
      assert.equal( perfect.median, 0 );
      assert.ok( perfect.values.every( v => v === 0 ) );
      // a removal that also takes 30 % of every star
      const dimmed = Make( sc, ( c, k ) => sc.clean[c][k] - 0.3*sc.layers.fieldStars[c][k] );
      const d = M.MLRFieldStarFluxChange( dimmed, sc.clean, sc.width, sc.height, sc.truth.fieldStars );
      Near( d.median, -0.3, 0.01, name + " dimmed by 30 %" );
      // no removal: the smooth window-class artifact under a star is mostly
      // taken out by the local background; the sharp cover-glass discs are not
      const none = M.MLRFieldStarFluxChange( sc.composite, sc.clean, sc.width, sc.height, sc.truth.fieldStars );
      if ( name === "window" )
         assert.ok( Math.abs( none.median ) < 0.01, name + " no removal " + none.median );
      else
         assert.ok( none.median > 0, name + " no removal " + none.median );
   }
   // all stars, not only those in the pattern
   const sc = Scene( "window" );
   const all = M.MLRFieldStarFluxChange( sc.clean, sc.clean, sc.width, sc.height, sc.truth.fieldStars, { inPatternOnly: false } );
   assert.ok( all.count > M.MLRFieldStarFluxChange( sc.clean, sc.clean, sc.width, sc.height, sc.truth.fieldStars ).count );
} );

// ----------------------------------------------------------------------------
// Nebula
// ----------------------------------------------------------------------------

Test( "nebula gain is 1 for perfect removal and follows a removal that eats nebula", () =>
{
   const sc = Scene( "window" );
   const support = S.MLRSyntheticPatternMask( sc );
   const perfect = M.MLRNebulaGain( sc.clean, sc.clean, sc.layers.nebula, { mask: support } );
   assert.equal( perfect.gain, 1 );
   assert.ok( perfect.count > 1000 );
   const eaten = Make( sc, ( c, k ) => sc.clean[c][k] - 0.1*sc.layers.nebula[c][k] );
   Near( M.MLRNebulaGain( eaten, sc.clean, sc.layers.nebula, { mask: support } ).gain, 0.9, 1e-4 );
   // an artifact left on the nebula raises the gain
   assert.ok( M.MLRNebulaGain( sc.composite, sc.clean, sc.layers.nebula, { mask: support } ).gain > 1.02 );
   // per channel
   const g = M.MLRNebulaGain( eaten, sc.clean, sc.layers.nebula );
   for ( let c = 0; c < 3; ++c )
      Near( g.perChannel[c], 0.9, 1e-4 );
} );

// ----------------------------------------------------------------------------
// Null test
// ----------------------------------------------------------------------------

Test( "null test: an untouched image passes; one changed pixel or an accepted component fails", () =>
{
   const sc = Scene( "null" );
   const copy = sc.composite.map( a => Float32Array.from( a ) );
   const ok = M.MLRNullTestUnchanged( copy, sc.composite );
   assert.ok( ok.unchanged && ok.passed );
   assert.equal( ok.changedPixels, 0 );
   copy[1][1234] += 1e-6;
   const one = M.MLRNullTestUnchanged( copy, sc.composite );
   assert.ok( !one.unchanged && !one.passed );
   assert.equal( one.changedPixels, 1 );
   Near( one.maxAbsChange, 1e-6, 1e-9 );
   assert.ok( M.MLRNullTestUnchanged( copy, sc.composite, { tolerance: 1e-5 } ).passed );
   const accepted = M.MLRNullTestUnchanged( sc.composite, sc.composite,
                                            { accepted: [ { accepted: false }, { accepted: true } ] } );
   assert.ok( accepted.unchanged && !accepted.passed );
   assert.equal( accepted.acceptedCount, 1 );
   // the score of a null scene is the null test
   assert.ok( M.MLRScoreRemoval( sc, sc.composite ).meetsTargets );
   assert.ok( !M.MLRScoreRemoval( sc, sc.clean.map( ( a, c ) => c === 0 ? sc.layers.sky[0] : a ) ).meetsTargets );
} );

// ----------------------------------------------------------------------------
// Parameters and targets
// ----------------------------------------------------------------------------

Test( "parameter errors are 0 at the truth and measure radius, centre, amplitude and spacing", () =>
{
   const sc = Scene( "window" );
   const zero = S.MLRSyntheticParameterTruth( sc, "windowInner", "zero", 1 );
   const lattice = S.MLRSyntheticParameterTruth( sc, "windowLattice", "lattice", 0 );   // M6: the lattice has its own reflector
   const e0 = M.MLRParameterErrors( zero, zero );
   assert.deepEqual( [ e0.radius, e0.centre, e0.amplitude ], [ 0, 0, 0 ] );
   assert.ok( Number.isNaN( e0.spacing ) );
   const e1 = M.MLRParameterErrors( { R0: zero.R0 + 0.5, x: zero.x + 3, y: zero.y - 4, amplitude: 1.1*zero.amplitude }, zero );
   Near( e1.radius, 0.5, 1e-12 );
   Near( e1.centre, 5, 1e-9 );
   Near( e1.amplitude, 0.1, 1e-12 );
   const e2 = M.MLRParameterErrors( { S: 0.99*lattice.S, amplitude: 0.95*lattice.amplitude }, lattice );
   Near( e2.spacing, 0.01, 1e-12 );
   Near( e2.amplitude, 0.05, 1e-12 );
   assert.ok( Number.isNaN( e2.radius ) && Number.isNaN( e2.centre ) );
} );

Test( "the section 9.2 targets", () =>
{
   const t = M.MLRMetricTargets( false );
   assert.deepEqual( [ t.radiusPx, t.centrePx, t.amplitudeRel, t.spacingRel, t.residualEnergy, t.fieldStarFlux, t.nebulaGain ],
                     [ 1, 1.5, 0.10, 0.01, 0.15, 0.01, 0.02 ] );
   assert.equal( M.MLRMetricTargets( true ).residualEnergy, 0.30 );
} );

Test( "scene scoring: perfect removal meets the targets, no removal does not", () =>
{
   for ( const [ name, options ] of [ [ "window", {} ], [ "obstructed", {} ], [ "window", { mismatch: true } ] ] )
   {
      const sc = Scene( name, options );
      const perfect = M.MLRScoreRemoval( sc, sc.clean );
      assert.equal( perfect.residualEnergy.ratio, 0 );
      assert.equal( perfect.fieldStarFlux.median, 0 );
      assert.equal( perfect.nebulaGain.gain, 1 );
      assert.ok( perfect.meetsTargets, name );
      const none = M.MLRScoreRemoval( sc, sc.composite );
      assert.equal( none.residualEnergy.ratio, 1 );
      assert.ok( none.nullTest.unchanged );
      assert.ok( !none.meetsTargets, name );
      assert.equal( none.targets.residualEnergy, options.mismatch ? 0.30 : 0.15 );
   }
} );

// ----------------------------------------------------------------------------
// EOF MLRMetrics.test.js - Released 2026-11-29
