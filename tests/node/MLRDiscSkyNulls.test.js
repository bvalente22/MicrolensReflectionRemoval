// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRDiscSkyNulls.test.js - Released 2026-12-02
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
 * discSkyNulls (design 9.1, revision 8.16; milestone M11h, D146): a held fit
 * of a lattice with discSky makes each of the seven turned nulls with its
 * own patches (a counter), and on the null scene a detection whose every
 * lattice fit has discSky accepts nothing. It takes a few minutes: run it by
 * name (node tests/node/run.js --file=MLRDiscSkyNulls.test.js).
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const SPEC = JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" ) );

Test( "discSkyNulls: a held fit with discSky turns seven nulls, each with its own patches; the null scene under discSky accepts nothing", () =>
{
   // the held fit: obstructed at the truth, no refinement
   const sc = S.MLRStandardScene( "obstructed", {} );
   const t = sc.truth.components.find( c => c.part === "lattice" );
   const maps = P.MLRBuildMaps( sc.composite, sc.width, sc.height, 2 );
   const start = { K: t.K, s: t.s, patternCentre: { x: t.patternCentre.x, y: t.patternCentre.y } };
   const options = { star: sc.truth.star, focalRatio: sc.truth.instrument.focalRatio, obstruction: sc.truth.instrument.obstruction,
                     sImgUm: 7.52*sc.scale, pitchUm: 3.76, s: 0.65628/3.76, maxLattices: 1, initial: start, aliasTest: false,
                     maxEvaluations: 0 };
   const c0 = JSON.parse( JSON.stringify( P.MLRDiscSkyCounters() ) );
   const plain = P.MLRFitLattice( maps, options );
   const c1 = JSON.parse( JSON.stringify( P.MLRDiscSkyCounters() ) );
   assert.equal( JSON.stringify( c1 ), JSON.stringify( c0 ), "without discSky no patch is built" );
   const held = P.MLRFitLattice( maps, Object.assign( {}, options, { discSky: true } ) );
   const c2 = P.MLRDiscSkyCounters();
   assert.equal( c2.nullSets - c1.nullSets, 7, "seven turned nulls with patches" );
   assert.ok( c2.patchSets - c1.patchSets >= 8, "a patch set for the lattice and for each turned null: " + (c2.patchSets - c1.patchSets) );
   const L = held.lattices[0];
   assert.ok( L.discSky === true && L.nullScore > 0 && plain.lattices[0].nullScore > 0 );
   const ratioSky = L.score/L.nullScore;
   const ratioPlain = plain.lattices[0].score/plain.lattices[0].nullScore;
   // the null scene: every lattice fit of the detection with discSky
   const entry = SPEC.scenes.find( e => e.name === "window" );
   const ns = S.MLRStandardScene( "null", Object.assign( {}, entry.options ) );
   const input = { width: ns.width, height: ns.height, channelCount: ns.channelCount, keywords: T.MLRTestKeywords( entry ),
                   properties: [], history: [] };
   const plan = T.MLRPlanRun( input, Object.assign( T.MLRTestPlanOptions( entry, ns ), { outputs: { corrected: false, mask: null, grid: false } } ) );
   const nmaps = P.MLRBuildMaps( ns.composite, ns.width, ns.height, plan.pipeline.factor );
   const fits0 = P.MLRDiscSkyCounters().fits;
   const t0 = process.hrtime.bigint();
   const r = P.MLRRunPipeline( ns.composite, ns.width, ns.height, Object.assign( {}, plan.pipeline, { maps: nmaps,
      fitOptions: Object.assign( {}, plan.pipeline.fitOptions || {}, { discSky: true } ) } ) );
   const seconds = Number( process.hrtime.bigint() - t0 )/1e9;
   const fits = P.MLRDiscSkyCounters().fits - fits0;
   assert.ok( fits > 0, "the detection's fits ran with discSky" );
   const accepted = r.lattices.filter( q => q.accepted );
   const best = r.located.lattices.reduce( ( a, q ) => (a === null || q.z > a.z) ? q : a, null );
   const note = "held: ratio " + ratioSky.toFixed( 1 ) + " (" + ratioPlain.toFixed( 1 ) + " without); null: " + fits + " fits with discSky, " +
                accepted.length + " accepted, best z " + ((best !== null) ? best.z.toFixed( 2 ) : "-") + ", best score/null " +
                ((best !== null && best.nullScore > 0) ? (best.score/best.nullScore).toFixed( 2 ) : "-") + " [" + seconds.toFixed( 0 ) + " s]";
   console.log( "      discSkyNulls: " + note );
   assert.equal( accepted.length, 0, note );
   return note;
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRDiscSkyNulls.test.js - Released 2026-12-02
