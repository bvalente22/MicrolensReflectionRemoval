// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRMarkCases.test.js - Released 2026-12-01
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
 * Marking the pattern by hand through the pipeline (milestone M10e, design
 * 7.21, D50 to D57): MLRPipelineApplyMarked() on the scenes of tests/pi,
 * with marks clicked off the discs' centres: narrowband two marks,
 * broadband three, the result rebuilt from the detection, the cache, and
 * an icon's replay on the same image and on another.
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

const s_cache = {};

/*
 * A scene of tests/pi detected as the session does: { scene, plan, maps,
 * result, report (the detection's, JSON) }.
 */
function Detect( name )
{
   if ( s_cache[name] === undefined )
   {
      const entry = SPEC.scenes.find( e => e.name === name );
      const scene = S.MLRStandardScene( entry.name, entry.options );
      const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                      keywords: T.MLRTestKeywords( entry ), properties: [], history: [] };
      const plan = T.MLRPlanRun( input, Object.assign( T.MLRTestPlanOptions( entry, scene ),
                                                     { outputs: { corrected: false, mask: null, grid: false } } ) );
      const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, plan.pipeline.factor );
      const result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, Object.assign( {}, plan.pipeline, { maps } ) );
      P.MLRPipelineKeepBase( result );
      s_cache[name] = { scene, plan, maps, result, report: JSON.stringify( result.report ) };
   }
   return s_cache[name];
}

/*
 * The image position of order (m,n) of a lattice ({ K, s, discRadius,
 * patternCentre, star }), moved by (dx, dy): [ x, y, 0 ].
 */
function At( L, m, n, dx, dy )
{
   const g = P.MLRLatticeGeometry( L );
   const st = P.MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
   const p = P.MLROrderPosition( m, n, g, st.a0, st.b0 );
   return [ L.star.x + p.x + dx, L.star.y + p.y + dy, 0 ];
}

function Apply( d, marked, extra )
{
   return P.MLRPipelineApplyMarked( d.scene.composite, d.scene.width, d.scene.height, d.result, P.MLRNewAdjust( { marked } ),
                                    Object.assign( {}, d.plan.pipeline, { maps: d.maps }, extra || {} ) );
}

// ----------------------------------------------------------------------------

Test( "narrowband (obstructedVanes): two opposite marks 0.2 disc radii off give the detected pattern, forced; no marks give the detection back bit for bit; the cache", () =>
{
   const d = Detect( "obstructedVanes" );
   const L0 = d.result.lattices[0];
   const src = d.result.sources[0];
   const e = 0.2*L0.discRadius;
   const marks = [ At( L0, 1, 0, e, -0.5*e ), At( L0, -1, 0, -0.7*e, e ) ];
   const r = Apply( d, [ { marks, star: [ src.x, src.y ], starBy: "auto", fit: null } ] );
   assert.equal( r.entries[0].status, "fitted", JSON.stringify( r ) );
   const L = d.result.sources[0].lattices[0];
   assert.ok( L.marked === true && L.forced === true && L.acceptedBy === "forced" && L.confirmed === true, "marked and forced" );
   assert.ok( Math.abs( L.K/L0.K - 1 ) < 0.005, "K " + L.K + " against " + L0.K );
   assert.ok( Math.hypot( L.patternCentre.x - L0.patternCentre.x, L.patternCentre.y - L0.patternCentre.y ) < 2, "centre" );
   assert.ok( Math.abs( L.discRadius/L0.discRadius - 1 ) < 0.02, "disc radius" );
   assert.equal( JSON.stringify( L.channelsForced ), "[0]" );
   assert.ok( r.adjust.marked[0].fit !== null && Math.abs( r.adjust.marked[0].fit.K - L.K ) < 1e-9, "the fingerprint" );
   assert.equal( d.result.sources.length, 1, "the source replaced, not added" );
   // again, from the cache: the same lattice
   const r2 = Apply( d, r.adjust.marked );
   assert.equal( d.result.sources[0].lattices[0].K, L.K );
   assert.equal( r2.entries[0].status, "fitted" );
   // no marks: the detection's report exactly
   Apply( d, [] );
   assert.equal( JSON.stringify( d.result.report ), d.report );
}, { slow: true } );

Test( "an icon's replay (D57): on the image the marks were made on the pattern is used; marks that do not give a pattern are dropped with a warning", () =>
{
   const d = Detect( "obstructedVanes" );
   const L0 = d.result.lattices[0];
   const src = d.result.sources[0];
   const e = 0.1*L0.discRadius;
   const marks = [ At( L0, 1, 0, e, 0 ), At( L0, -1, 0, -e, 0 ) ];
   const made = Apply( d, [ { marks, star: [ src.x, src.y ], starBy: "auto", fit: null } ] );
   const again = Apply( d, made.adjust.marked, { replay: true } );
   assert.equal( again.entries[0].status, "fitted", JSON.stringify( again.dropped ) );
   assert.equal( again.dropped.length, 0 );
   // marks 90 degrees off the axes from the star: no pattern
   const bad = [ [ src.x + 100, src.y + 37, 0 ], [ src.x - 41, src.y + 100, 0 ] ];
   const r = Apply( d, [ { marks: bad, star: [ src.x, src.y ], starBy: "auto", fit: null } ], { replay: true } );
   assert.equal( r.entries[0].status, "dropped" );
   assert.ok( r.dropped.length === 1 && /was not used/.test( r.dropped[0] ), JSON.stringify( r.dropped ) );
   Apply( d, [] );
   assert.equal( JSON.stringify( d.result.report ), d.report );
}, { slow: true } );

Test( "broadband (window, OSC): three marks in two rings give K and s; the pattern is removed from R only", () =>
{
   const d = Detect( "window" );
   const L0 = d.result.lattices[0];
   const src = d.result.sources[0];
   const e = 0.15*L0.discRadius;
   const marks = [ At( L0, 1, 0, e, 0 ), At( L0, -1, 0, -e, 0.5*e ), At( L0, 2, 0, 0.5*e, -e ) ];
   const r = Apply( d, [ { marks, star: [ src.x, src.y ], starBy: "auto", fit: null } ] );
   assert.equal( r.entries[0].status, "fitted", JSON.stringify( r ) );
   const L = d.result.sources[0].lattices[0];
   assert.ok( Math.abs( L.K/L0.K - 1 ) < 0.01, "K " + L.K + " against " + L0.K );
   assert.ok( Math.abs( L.s - L0.s ) < 0.005, "s " + L.s + " against " + L0.s );
   assert.equal( JSON.stringify( L.channelsForced ), "[0]", "channels " + JSON.stringify( L.channelsForced ) );
   Apply( d, [] );
   assert.equal( JSON.stringify( d.result.report ), d.report );
}, { slow: true } );
