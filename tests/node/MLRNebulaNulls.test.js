// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRNebulaNulls.test.js - Released 2026-12-02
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
 * nebulaNulls (design 9.1, revision 8.15; milestone M11g): 200 null scenes
 * with the planted nebula through the retry (tools/nebula-nulls.js, three
 * processes). None may be accepted through the retry's automatic area or
 * its second disc size. It takes 15 minutes or more: run it by name
 * (node tests/node/run.js --file=MLRNebulaNulls.test.js).
 *
 * Its first run (2026-12-02, the cells used by the retry, with and without
 * the focal ratio) had 11 of 400 runs accepted through the automatic area,
 * so the area is only suggested (nebulaRetryAuto false). The second
 * (without the focal ratio, the only plans the retry then fitted in) had 2
 * of 200 accepted through the second disc size, so that is off by default
 * too (discSizeRetry false), the other fallback of design 7.28. With the
 * defaults the retry only suggests the area; this check keeps it so.
 */

"use strict";

const childProcess = require( "node:child_process" );
const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );

Test( "nebulaNulls: 200 null scenes with a planted nebula, without the focal ratio, the defaults: none accepted through the retry, which only suggests the area", () =>
{
   const r = childProcess.spawnSync( process.execPath, [ path.join( ROOT, "tools", "nebula-nulls.js" ), "200", "3", "16", "1", "without" ],
                                     { encoding: "utf8", maxBuffer: 64*1024*1024 } );
   const line = r.stdout.split( "\n" ).find( l => l.startsWith( "summary " ) );
   assert.ok( line !== undefined, "no summary: " + r.stderr );
   const s = JSON.parse( line.slice( 8 ) );
   // the runs that went through the retry with a fit, for the record
   const fitted = r.stdout.split( "\n" ).filter( l => l.startsWith( "{" ) ).map( l => JSON.parse( l ) )
                   .filter( l => l.steps.length > 0 );
   const note = line + "; runs with a retry fit: " + fitted.length;
   assert.equal( s.runs, 200, note );
   assert.equal( s.acceptedRetryCells, 0, "accepted through the automatic area: " + note );
   assert.equal( s.acceptedRetrySize, 0, "accepted through the second disc size: " + note );
   assert.equal( fitted.length, 0, "the defaults fit nothing in the retry: " + note );
   return note;
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRNebulaNulls.test.js - Released 2026-12-02
