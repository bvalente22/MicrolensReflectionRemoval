// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// reference.js - Released 2026-11-29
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
 * The Node reference of the PixInsight adapter test (design section 12,
 * M8: "a synthetic scene loaded in PixInsight reproduces the Node result
 * within float tolerance"). For every scene of tests/pi/scenes.json it runs
 * exactly what MLRSession does, with whole arrays instead of a view: the
 * plan from the scene's header, maps, MLRRunPipeline(), the removal and the
 * absolute per-channel mask; and writes tests/pi/output/reference.json.
 *
 * Usage:   node tests/pi/reference.js
 * (tools/run-pi.ps1 -Before tests/pi/reference.js runs it first.)
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const ROOT = path.resolve( __dirname, "..", ".." );
const OUT = path.join( __dirname, "output" );
const T = PJSRNode.Load( path.join( __dirname, "MLRPiShared.js" ) ).context;
// (with the closer look for the vanes, D335, as the session gives it)
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRVaneLook.js" ) ).context;

function Main()
{
   const spec = JSON.parse( fs.readFileSync( path.join( __dirname, "scenes.json" ), "utf8" ) );
   const out = { scenes: {} };
   for ( const entry of spec.scenes )
   {
      const t0 = process.hrtime.bigint();
      const scene = T.MLRTestScene( entry );
      const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                      keywords: T.MLRTestKeywords( entry ), properties: [], history: [] };
      const plan = T.MLRPlanRun( input, Object.assign( T.MLRTestPlanOptions( entry, scene ),
                                                     { outputs: { corrected: false, mask: null, grid: true } } ) );
      if ( !plan.ready )
         throw new Error( entry.name + ": plan not ready: " + plan.problems.join( "; " ) );
      const W = scene.width;
      const H = scene.height;
      const nc = scene.channelCount;
      const maps = P.MLRBuildMaps( scene.composite, W, H, plan.pipeline.factor );
      const result = P.MLRRunPipeline( scene.composite, W, H, Object.assign( {}, plan.pipeline, { maps } ) );
      const removalPlan = P.MLRPipelineRemovalPlan( result.sources, result.lattices, W, H, nc, plan.pipeline );
      const removed = P.MLRApplyRemoval( scene.composite, W, H, removalPlan, { skyModels: result.located.skyModels } );
      const mask = P.MLRRenderMask( result.lattices, W, H, nc, { mode: "absolute", channels: "perChannel",
                                                                  sources: result.sources } );
      const summary = T.MLRTestSummary( result, { changed: removed.changed, clamped: removed.clamped },
                                        T.MLRTestChecksum( removed.channels ), T.MLRTestChecksum( mask.images ) );
      out.scenes[entry.name] = {
         composite: T.MLRTestChecksum( scene.composite ),
         plan: plan.summary,
         summary,
         seconds: Number( process.hrtime.bigint() - t0 )/1e9
      };
      console.log( entry.name + ": " + result.sources.length + " source(s), " + removed.changed + " samples changed, " +
                   out.scenes[entry.name].seconds.toFixed( 1 ) + " s" );
   }
   // M11d (design 9.1, "In PixInsight"): the interior stage alone on the
   // warped stepped scene: its verdicts, and a 3600 x 2800 frame of 0.5
   // corrected with the rings on
   {
      const t0 = process.hrtime.bigint();
      const sc = T.MLRSyntheticStageScene( T.MLRTestStageSpec() );
      P.MLRFitInterior( sc.maps, sc.sources, sc.lattices, null, sc.flags, { ref: 0 } );
      const W = sc.maps.fullWidth;
      const H = sc.maps.fullHeight;
      const plan = P.MLRRemovalPlan( [ sc.lattice ], W, H, 1, { adjust: P.MLRNewAdjust( { ownRings: 1 } ) } );
      const flat = new Float32Array( W*H ).fill( 0.5 );
      const corrected = P.MLRApplyRemoval( [ flat ], W, H, plan, {} ).channels;
      out.stage = { verdicts: T.MLRTestStageVerdicts( sc.lattice ), corrected: T.MLRTestChecksum( corrected ),
                    seconds: Number( process.hrtime.bigint() - t0 )/1e9 };
      console.log( "stage: " + out.stage.verdicts + ", " + out.stage.seconds.toFixed( 1 ) + " s" );
   }
   // M11e (design 9.1, "In PixInsight"): the darkRing scene corrected with
   // the background floor (its area, the default level, Follow on), and the
   // same floor read on the ramp scene of seed 2 (an icon's replay)
   {
      const t0 = process.hrtime.bigint();
      const Corrected = sc =>
      {
         const W = sc.width;
         const H = sc.height;
         const sky = P.MLRLocateSkyModels( P.MLRBuildMaps( sc.composite, W, H, 2 ) );
         const plan = P.MLRRemovalPlan( [ sc.truth.lattice ], W, H, 1, { adjust: P.MLRNewAdjust( { floor: { area: T.MLR_TEST_FLOOR_AREA } } ) } );
         const r = P.MLRApplyRemoval( sc.composite, W, H, plan, { skyModels: sky, stripRows: 64 } );
         return { composite: T.MLRTestChecksum( sc.composite ), corrected: T.MLRTestChecksum( r.channels ), lifted: r.lifted,
                  lines: r.floor.lines, median: r.floor.channels[0].median };
      };
      out.floor = Corrected( T.MLRTestFloorScene( {} ) );
      out.floorReplay = Corrected( T.MLRTestFloorScene( { ramp: true, seed: 2 } ) );
      out.floor.seconds = Number( process.hrtime.bigint() - t0 )/1e9;
      console.log( "floor: " + out.floor.lifted + " samples lifted; " + out.floor.lines.join( "; " ) + "; replay median " +
                   out.floorReplay.median.toExponential( 4 ) + ", " + out.floor.seconds.toFixed( 1 ) + " s" );
   }
   // M11k (design 9.1, "In PixInsight"): noSourceRefused's scene, a pattern
   // about a star too faint to cause it, with no blind search: nothing
   // removed, the refusal's entry
   {
      const t0 = process.hrtime.bigint();
      const entry = spec.scenes.find( e => e.name === "obstructedVanes" );
      const sc = T.MLRTestNoSourceScene();
      const W = sc.width;
      const H = sc.height;
      const input = { width: W, height: H, channelCount: sc.channelCount, keywords: T.MLRTestKeywords( entry ), properties: [], history: [] };
      const plan = T.MLRPlanRun( input, Object.assign( T.MLRTestNoSourcePlanOptions( entry, sc ),
                                                     { outputs: { corrected: false, mask: null, grid: false } } ) );
      const maps = P.MLRBuildMaps( sc.composite, W, H, plan.pipeline.factor );
      const result = P.MLRRunPipeline( sc.composite, W, H, Object.assign( {}, plan.pipeline, { maps } ) );
      const removalPlan = P.MLRPipelineRemovalPlan( result.sources, result.lattices, W, H, sc.channelCount, plan.pipeline );
      const removed = P.MLRApplyRemoval( sc.composite, W, H, removalPlan, { skyModels: result.located.skyModels } );
      out.noSource = { composite: T.MLRTestChecksum( sc.composite ), corrected: T.MLRTestChecksum( removed.channels ),
                       changed: removed.changed, sources: result.sources.length,
                       entries: result.noSource.map( e => ( { x: e.star.x, y: e.star.y, ratio: e.ratio, K: e.K } ) ),
                       seconds: Number( process.hrtime.bigint() - t0 )/1e9 };
      console.log( "noSource: " + out.noSource.entries.length + " refused, " + removed.changed + " samples changed, " +
                   out.noSource.seconds.toFixed( 1 ) + " s" );
   }
   fs.mkdirSync( OUT, { recursive: true } );
   fs.writeFileSync( path.join( OUT, "reference.json" ), JSON.stringify( out, null, 1 ) );
}

Main();

// ----------------------------------------------------------------------------
// EOF reference.js - Released 2026-11-29
