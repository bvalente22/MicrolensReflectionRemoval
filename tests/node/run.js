// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// run.js - Released 2026-11-29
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
 * Node test runner. Runs every tests/node/*.test.js file, in name order.
 *
 * Usage:   node tests/node/run.js [--quick | --slow] [--times] [--jobs N [--by-test]] [filter ...]
 *
 *   --quick    skip the tests marked { slow: true } and say how many were
 *              skipped; a quick test that takes over 5 s fails (design
 *              section 9.4: drift is caught where it starts)
 *   --slow     run only the slow tests
 *   --times    print the seconds of every test and every file
 *   --jobs N   run the test files in N separate Node processes (fixtures
 *              are per file) and print their output in name order
 *   --by-test  with --jobs: one process per test instead of per file, for a
 *              few files with long tests (a shared fixture is made again in
 *              every process that needs it)
 *
 * A filter keeps only the test files whose name contains it. With no flag
 * every test runs (the full suite). The exit code is 0 when every test
 * passes, 1 otherwise.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const childProcess = require( "node:child_process" );
const Harness = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const QUICK_TEST_LIMIT_S = 5;
const SUMMARY_TAG = "@@MLR-SUMMARY ";

function ParseArguments( argv )
{
   const a = { quick: false, slow: false, times: false, jobs: 1, byTest: false, exact: null, index: -1, child: false, filters: [] };
   for ( let i = 0; i < argv.length; ++i )
   {
      const x = argv[i];
      if ( x === "--quick" )
         a.quick = true;
      else if ( x === "--slow" )
         a.slow = true;
      else if ( x === "--times" )
         a.times = true;
      else if ( x === "--jobs" )
         a.jobs = Math.max( 1, parseInt( argv[++i], 10 ) || 1 );
      else if ( x.startsWith( "--jobs=" ) )
         a.jobs = Math.max( 1, parseInt( x.slice( 7 ), 10 ) || 1 );
      else if ( x.startsWith( "--file=" ) )
         a.exact = x.slice( 7 );
      else if ( x.startsWith( "--index=" ) )
         a.index = parseInt( x.slice( 8 ), 10 );
      else if ( x === "--by-test" )
         a.byTest = true;
      else if ( x === "--child" )
         a.child = true;
      else
         a.filters.push( x );
   }
   if ( a.quick && a.slow )
      throw new Error( "--quick and --slow exclude each other" );
   if ( a.byTest && a.jobs < 2 )
      throw new Error( "--by-test needs --jobs N" );
   return a;
}

function SelectFiles( a )
{
   return fs.readdirSync( __dirname )
      .filter( f => f.endsWith( ".test.js" ) )
      .filter( f => a.exact === null || f === a.exact )
      .filter( f => a.filters.length === 0 || a.filters.some( s => f.includes( s ) ) )
      .sort();
}

async function RunInProcess( a, files )
{
   let loadFailures = 0;
   for ( const file of files )
   {
      Harness.SetCurrentFile( file );
      try
      {
         require( path.join( __dirname, file ) );
      }
      catch ( x )
      {
         ++loadFailures;
         console.log( file + "\n   FAIL  (file did not load)\n" + Indent( Describe( x ) ) );
      }
   }

   const started = process.hrtime.bigint();
   let passed = 0;
   let failed = 0;
   let skipped = 0;
   let lastFile = null;
   const fileSeconds = {};
   const tests = Harness.RegisteredTests();
   for ( let k = 0; k < tests.length; ++k )
   {
      const t = tests[k];
      if ( a.index >= 0 && k !== a.index )
         continue;
      if ( (a.quick && t.slow) || (a.slow && !t.slow) )
      {
         ++skipped;
         continue;
      }
      if ( t.file !== lastFile )
      {
         console.log( t.file );
         lastFile = t.file;
      }
      const t0 = process.hrtime.bigint();
      let error = null;
      try
      {
         await t.fn();
      }
      catch ( x )
      {
         error = x;
      }
      const seconds = Number( process.hrtime.bigint() - t0 )/1e9;
      fileSeconds[t.file] = (fileSeconds[t.file] || 0) + seconds;
      if ( error === null && a.quick && seconds > QUICK_TEST_LIMIT_S )
         error = new Error( "quick test took " + seconds.toFixed( 2 ) + " s (limit " + QUICK_TEST_LIMIT_S +
                            " s): mark it { slow: true } or make it faster" );
      const time = a.times ? " [" + seconds.toFixed( 2 ) + " s" + (t.slow ? ", slow" : "") + "]" : "";
      if ( error === null )
      {
         ++passed;
         console.log( "   ok    " + t.name + time );
      }
      else
      {
         ++failed;
         console.log( "   FAIL  " + t.name + time + "\n" + Indent( Describe( error ) ) );
      }
   }
   const seconds = Number( process.hrtime.bigint() - started )/1e9;
   return { files: files.length, passed, failed, skipped, loadFailures, seconds, fileSeconds };
}

/*
 * The units of work of --jobs: a file each, or with --by-test a test each
 * ({ file, index }: index counts the tests of its file). A file that does not
 * load, or that has nothing to run, stays one unit, so that its own process
 * reports it.
 */
function JobUnits( a, files )
{
   if ( !a.byTest )
      return files.map( file => ( { file, index: -1, skipped: 0 } ) );
   const units = [];
   for ( const file of files )
   {
      Harness.SetCurrentFile( file );
      let loaded = true;
      try
      {
         require( path.join( __dirname, file ) );
      }
      catch ( x )
      {
         loaded = false;
      }
      const tests = Harness.RegisteredTests().filter( t => t.file === file );
      const wanted = [];
      tests.forEach( ( t, k ) =>
      {
         if ( !(a.quick && t.slow) && !(a.slow && !t.slow) )
            wanted.push( k );
      } );
      if ( !loaded || wanted.length === 0 )
         units.push( { file, index: -1, skipped: 0 } );
      else
         wanted.forEach( ( k, i ) => units.push( { file, index: k, skipped: (i === 0) ? tests.length - wanted.length : 0 } ) );
   }
   return units;
}

function RunChild( a, unit )
{
   const file = unit.file;
   return new Promise( resolve =>
   {
      const args = [ __filename, "--child", "--file=" + file ];
      if ( unit.index >= 0 )
         args.push( "--index=" + unit.index );
      if ( a.quick )
         args.push( "--quick" );
      if ( a.slow )
         args.push( "--slow" );
      if ( a.times )
         args.push( "--times" );
      const child = childProcess.spawn( process.execPath, args, { stdio: [ "ignore", "pipe", "pipe" ] } );
      let out = "";
      child.stdout.on( "data", d => { out += d; } );
      child.stderr.on( "data", d => { out += d; } );
      child.on( "close", code =>
      {
         let summary = null;
         const lines = out.split( /\r?\n/ );
         const kept = [];
         for ( const line of lines )
            if ( line.startsWith( SUMMARY_TAG ) )
               summary = JSON.parse( line.slice( SUMMARY_TAG.length ) );
            else
               kept.push( line );
         if ( summary === null )
            summary = { files: 1, passed: 0, failed: 1, skipped: 0, loadFailures: 1, seconds: 0, fileSeconds: {} };
         resolve( { file, text: kept.join( "\n" ).replace( /\s+$/, "" ), summary, code } );
      } );
   } );
}

async function RunInJobs( a, files )
{
   const started = process.hrtime.bigint();
   const units = JobUnits( a, files );
   const results = new Array( units.length );
   let next = 0;
   async function Worker()
   {
      for ( ;; )
      {
         const i = next++;
         if ( i >= units.length )
            return;
         results[i] = await RunChild( a, units[i] );
      }
   }
   const workers = [];
   for ( let j = 0; j < Math.min( a.jobs, units.length ); ++j )
      workers.push( Worker() );
   await Promise.all( workers );

   const total = { files: files.length, passed: 0, failed: 0, skipped: 0, loadFailures: 0, seconds: 0, fileSeconds: {} };
   let lastFile = null;
   for ( let i = 0; i < results.length; ++i )
   {
      const r = results[i];
      // one heading per file when its tests ran apart
      const text = (r.file === lastFile && r.text.startsWith( r.file + "\n" )) ? r.text.slice( r.file.length + 1 ) : r.text;
      lastFile = r.file;
      if ( text.length > 0 )
         console.log( text );
      total.skipped += units[i].skipped;
      total.passed += r.summary.passed;
      total.failed += r.summary.failed;
      total.skipped += r.summary.skipped;
      total.loadFailures += r.summary.loadFailures;
      for ( const [ f, s ] of Object.entries( r.summary.fileSeconds ) )
         total.fileSeconds[f] = (total.fileSeconds[f] || 0) + s;
   }
   total.seconds = Number( process.hrtime.bigint() - started )/1e9;
   return total;
}

async function Main()
{
   const a = ParseArguments( process.argv.slice( 2 ) );
   const files = SelectFiles( a );
   const r = (a.jobs > 1 && !a.child) ? await RunInJobs( a, files ) : await RunInProcess( a, files );

   if ( a.child )
   {
      console.log( SUMMARY_TAG + JSON.stringify( r ) );
      process.exitCode = (r.failed > 0 || r.loadFailures > 0) ? 1 : 0;
      return;
   }

   if ( a.times )
   {
      console.log( "\nSeconds per file:" );
      for ( const f of Object.keys( r.fileSeconds ).sort() )
         console.log( "   " + r.fileSeconds[f].toFixed( 2 ).padStart( 8 ) + "  " + f );
   }
   const mode = a.quick ? " (quick set)" : (a.slow ? " (slow set)" : "");
   console.log( "\n" + files.length + " files, " + (r.passed + r.failed) + " tests" + mode + ": " + r.passed + " passed, " +
                r.failed + " failed" + (r.skipped > 0 ? ", " + r.skipped + " skipped" : "") +
                (r.loadFailures > 0 ? ", " + r.loadFailures + " files failed to load" : "") +
                (a.jobs > 1 ? ", " + a.jobs + " jobs" : "") +
                " (" + r.seconds.toFixed( 2 ) + " s)" );
   process.exitCode = (r.failed > 0 || r.loadFailures > 0 || files.length === 0) ? 1 : 0;
}

function Describe( x )
{
   if ( x !== null && typeof x === "object" && typeof x.stack === "string" )
   {
      const lines = PJSRNode.RewriteStack( x.stack ).split( "\n" );
      // keep the message and the first frames outside node internals
      const kept = lines.filter( ( line, i ) => i === 0 || !/node:internal|\(node:/.test( line ) ).slice( 0, 8 );
      return kept.join( "\n" );
   }
   return String( x );
}

function Indent( text )
{
   return text.split( "\n" ).map( line => "         " + line ).join( "\n" );
}

Main();

// ----------------------------------------------------------------------------
// EOF run.js - Released 2026-11-29
