// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRInteriorNull.test.js - Released 2026-12-01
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
 * M11d (design 7.26, 9.1 radialNull): on ramp-drawn scenes the revision 8.12
 * paths store nothing (no radial table, no room, no feet, no rings) and the
 * pipeline's output is bit for bit the output with the interior stage off.
 * As built: tiltedCoreless at seeds 1 and 3 is not ramp-drawn: commit
 * 609378a's stage already takes the pattern of its (1,0) class (and its
 * residual against the truth is then worse, 0.055 against 0.034 and 0.041,
 * since M10b). There the room makes that pattern fail and a radial table
 * takes its place; the test then asks that a radial table only replace a
 * pattern of MLRRegressionOptions( "m11c" ) and leave the residual against
 * the truth within 5 % of it.
 * The pipeline scenes are those of tools/check-regression.js (the plan made
 * from their header, as the PixInsight tests make it), over several seeds;
 * kept in a file of their own so that the suite's jobs run them beside the
 * interior tests.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;
const M = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRMetrics.js" ) ).context;

const SPEC = JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" ) );
// tiltedCoreless as tools/check-regression.js plans it
const EXTRA = [ { name: "tiltedCoreless", options: {},
                  keywords: [ [ "XPIXSZ", "60.16" ], [ "YPIXSZ", "60.16" ], [ "XBINNING", "16" ], [ "YBINNING", "16" ], [ "FILTER", "'Ha'" ] ],
                  plan: { factor: 2, pipeline: { lengthScale: 16, vanes: { anglesDeg: [ 40.8, 130.65 ] },
                                                 fitOptions: { obstructionFromProfile: false } } } } ];

/*
 * The pipeline of a scene entry at a seed: { auto, off } (the second only
 * when compare is true), each { lattices, corrected }.
 */
function Runs( name, seed, compare )
{
   const entry = SPEC.scenes.find( e => e.name === name ) || EXTRA.find( e => e.name === name );
   const scene = S.MLRStandardScene( name, Object.assign( {}, entry.options, { seed } ) );
   const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount, keywords: T.MLRTestKeywords( entry ),
                   properties: [], history: [] };
   const plan = T.MLRPlanRun( input, Object.assign( T.MLRTestPlanOptions( entry, scene ), { outputs: { corrected: true, mask: null, grid: false } } ) );
   assert.ok( plan.ready, name + ": " + plan.problems.join( "; " ) );
   const Run = extra => P.MLRRunPipeline( scene.composite, scene.width, scene.height, Object.assign( {}, plan.pipeline, extra ) );
   const auto = Run( {} );
   // a scene whose stage draws a table: compared with commit 609378a's stage
   const tables = auto.lattices.some( L => (L.interiorClasses || []).some( c => c.used ) );
   const asBuilt = tables ? Run( P.MLRRegressionOptions( "m11c", {} ) ) : null;
   return { scene, auto, asBuilt, off: (compare && !tables) ? Run( { interior: "off" } ) : null };
}

/*
 * Nothing of revision 8.12 stored: no radial candidate, no room, no feet,
 * no rings; and with compare, the output bit for bit the interior stage off.
 */
function CheckNull( label, r )
{
   if ( r.asBuilt !== undefined && r.asBuilt !== null )
   {
      // the stage drew a table as built: a radial table only where a pattern
      // was, and not worse against the truth
      for ( let k = 0; k < r.auto.lattices.length; ++k )
         for ( const c of (r.auto.lattices[k].interiorClasses || []) )
            if ( c.candidate === "radial" )
            {
               const was = (r.asBuilt.lattices[k].interiorClasses || []).find( x => x.key === c.key );
               assert.ok( was !== undefined && was.used, label + ": a radial table where 609378a drew the ramp (" + c.key + ")" );
            }
      const e = M.MLRResidualArtifactEnergy( r.auto.corrected, r.scene.clean, r.scene.artifact ).ratio;
      const e0 = M.MLRResidualArtifactEnergy( r.asBuilt.corrected, r.scene.clean, r.scene.artifact ).ratio;
      assert.ok( e <= 1.05*e0, label + ": residual against the truth " + e + ", as built " + e0 );
      return;
   }
   for ( const L of r.auto.lattices )
   {
      for ( const c of (L.interiorClasses || []) )
         assert.ok( c.candidate !== "radial" && c.candidate !== "feet", label + ": class " + c.key + " took " + c.candidate );
      assert.ok( L.interior === null || L.interior === undefined || (L.interior.reach === undefined && L.interior.feet === undefined),
                 label + ": " + JSON.stringify( L.interior && L.interior.reach ) );
      assert.equal( L.ownRings, undefined, label + ": rings" );
   }
   if ( r.off !== null )
      for ( let c = 0; c < r.auto.corrected.length; ++c )
         assert.ok( r.auto.corrected[c].every( ( v, q ) => Object.is( v, r.off.corrected[c][q] ) ), label + ": channel " + c + " differs" );
}

for ( const [ name, seeds ] of [ [ "obstructedVanes", [ 1, 2, 3 ] ], [ "tiltedCoreless", [ 1, 2, 3 ] ], [ "window", [ 1, 2 ] ] ] )
   Test( "radialNull (" + name + ", seeds " + seeds.join( ", " ) + "): no radial table, no room, no feet, no rings; bit for bit as interior off", () =>
   {
      let compared = false;
      for ( const seed of seeds )
      {
         const r = Runs( name, seed, !compared );
         compared = compared || r.off !== null;
         CheckNull( name + " seed " + seed, r );
      }
      assert.ok( compared, name + ": no seed was ramp-drawn" );
   }, { slow: true } );

Test( "radialNull (the ramp scene of MLRInterior.test.js, 10 seeds): bit for bit as interior off", () =>
{
   for ( let seed = 1; seed <= 10; ++seed )
   {
      const sc = S.MLRSyntheticScene( S.MLRSyntheticSceneSpec( "obstructedVanes", { scale: 8, seed } ) );
      const o = { lengthScale: 8, factor: 2, pitchUm: 3.76, focalRatio: sc.truth.instrument.focalRatio,
                  obstruction: sc.truth.instrument.obstruction, sImgUm: 7.52*8, s: 0.65628/3.76,
                  vanes: { anglesDeg: [ 40.0, 129.5 ] }, outputs: { corrected: true, mask: null, grid: false } };
      CheckNull( "ramp scene seed " + seed, { auto: P.MLRRunPipeline( sc.composite, sc.width, sc.height, o ),
                                              off: P.MLRRunPipeline( sc.composite, sc.width, sc.height, Object.assign( {}, o, { interior: "off" } ) ) } );
   }
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRInteriorNull.test.js - Released 2026-12-01
