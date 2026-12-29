// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRNoSourceNulls.test.js - Released 2026-12-03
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
 * noSourceNulls (design 9.1, revision 8.18; milestone M11k): 200 seeds of
 * obstructedVanes with the reflections' amplitudes at zero, the star at 1
 * and at 0.1 of its light, through the pipeline (tools/nebula-nulls.js
 * --noSource, half the processors).
 *
 * What it asserts: at most 4 of these 400 pictures without a pattern get one
 * (D360, design 7.72: the reflections one by one; 72 before that rule, 0
 * with it on 2026-12-27); none from the search by edges (D339); and no run
 * accepts a lattice with M11k's rule "a pattern needs a source" on and none
 * with it off. It takes many minutes: run it by name
 * (node tests/node/run.js --file=MLRNoSourceNulls.test.js).
 */

"use strict";

const childProcess = require( "node:child_process" );
const os = require( "node:os" );
const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );

Test( "noSourceNulls: 200 seeds of pattern-free obstructedVanes (star 1 and 0.1): at most 4 of the 400 pictures get a pattern, none by the search by edges; no run accepts a lattice with M11k's rule on and none with it off", () =>
{
   const jobs = Math.max( 2, Math.min( 16, Math.floor( os.cpus().length/2 ) ) );
   const r = childProcess.spawnSync( process.execPath, [ path.join( ROOT, "tools", "nebula-nulls.js" ), "--noSource", "200", String( jobs ), "8", "1" ],
                                     { encoding: "utf8", maxBuffer: 64*1024*1024 } );
   const line = r.stdout.split( "\n" ).find( l => l.startsWith( "summary " ) );
   assert.ok( line !== undefined, "no summary: " + r.stderr );
   const s = JSON.parse( line.slice( 8 ) );
   assert.equal( s.runs, 400, line );
   assert.ok( s.accepted <= 4, "pictures without a pattern that get one: " + line );
   assert.equal( s.acceptedEdges, 0, "by the search by edges: " + line );
   assert.equal( s.acceptedOnOnly, 0, "accepted with the rule on and not with it off: " + line );
   console.log( "      " + line );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRNoSourceNulls.test.js - Released 2026-12-03
