// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// harness.js - Released 2026-11-29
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
 * Test registration and assertion helpers shared by the *.test.js files.
 * run.js loads each test file, which calls Test() to register its cases.
 *
 * Test( name, fn, { slow: true } ) marks a slow test (design section 9.4):
 * one that takes 2 s or more when run alone, which includes a fast assertion
 * on a slow shared fixture. run.js --quick skips slow tests; a quick test
 * may use quick fixtures only, and a quick run fails any quick test that
 * takes over 5 s, so drift is caught where it starts.
 */

"use strict";

const assert = require( "node:assert/strict" );
const fs = require( "node:fs" );
const os = require( "node:os" );
const path = require( "node:path" );

const ROOT = path.resolve( __dirname, "..", ".." );

const s_tests = [];
let s_currentFile = null;

function SetCurrentFile( file )
{
   s_currentFile = file;
}

function Test( name, fn, options )
{
   const slow = options !== undefined && options !== null && options.slow === true;
   s_tests.push( { file: s_currentFile, name, fn, slow } );
}

function RegisteredTests()
{
   return s_tests;
}

/*
 * Fails unless |actual - expected| <= tolerance.
 */
function Near( actual, expected, tolerance, message )
{
   if ( !(Math.abs( actual - expected ) <= tolerance) )
      throw new assert.AssertionError( {
         message: (message ? message + ": " : "") + "expected " + expected + " +/- " + tolerance + ", got " + actual,
         actual, expected, operator: "Near" } );
}

/*
 * Element-wise Near() for array-likes from any realm (typed arrays made in
 * the vm context are not instances of this realm's Float64Array).
 */
function ArrayNear( actual, expected, tolerance, message )
{
   assert.equal( actual.length, expected.length, (message ? message + ": " : "") + "length" );
   for ( let i = 0; i < expected.length; ++i )
      Near( actual[i], expected[i], tolerance, (message ? message + ": " : "") + "element " + i );
}

/*
 * Fails unless both array-likes hold bit-identical values.
 */
function ArrayIdentical( actual, expected, message )
{
   assert.equal( actual.length, expected.length, (message ? message + ": " : "") + "length" );
   for ( let i = 0; i < expected.length; ++i )
      if ( !Object.is( actual[i], expected[i] ) )
         assert.fail( (message ? message + ": " : "") + "element " + i + " differs: " + actual[i] + " vs " + expected[i] );
}

/*
 * Writes { "relative/path.js": "text", ... } under a new temporary directory
 * and returns its path. The caller removes it with RemoveTree().
 */
function WriteTree( files )
{
   const dir = fs.mkdtempSync( path.join( os.tmpdir(), "mlr-test-" ) );
   for ( const [ name, text ] of Object.entries( files ) )
   {
      const file = path.join( dir, name );
      fs.mkdirSync( path.dirname( file ), { recursive: true } );
      fs.writeFileSync( file, text );
   }
   return dir;
}

function RemoveTree( dir )
{
   fs.rmSync( dir, { recursive: true, force: true } );
}

module.exports = {
   ROOT,
   assert,
   Test,
   Near,
   ArrayNear,
   ArrayIdentical,
   WriteTree,
   RemoveTree,
   SetCurrentFile,
   RegisteredTests
};

// ----------------------------------------------------------------------------
// EOF harness.js - Released 2026-11-29
