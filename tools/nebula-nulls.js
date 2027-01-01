// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js development tooling (not shipped)
// ----------------------------------------------------------------------------
// nebula-nulls.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.43
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The null check of the retry (design 7.28, "The null check"; nebulaNulls of
 * 9.1; milestone M11g): null scenes with the planted nebula patch (the null
 * scene's option nebula) through the built pipeline with the retry on, each
 * with the focal ratio and without it. Counts the lattices accepted at the
 * first attempt, through the retry's automatic area and through its second
 * disc size (target: none through the retry). Too slow for the suite (15 to
 * 50 s a run); tests/node/MLRNebulaNulls.test.js runs it by name:
 *
 *    node tools/nebula-nulls.js [count=200] [jobs=3] [scale=16] [first=1]
 *         [ratios=both|without] [auto=0|1] [size=0|1]
 *
 * ratios "without" runs only the plans without the focal ratio (the only
 * ones the retry can fit in when the automatic area is only suggested, the
 * default since the first run of this check: 11 of 400 runs were accepted
 * through the automatic area); auto 1 sets nebulaRetryAuto (the retry fits
 * with the cells, as designed first); size 1 sets discSizeRetry (the second
 * disc size, off by default since the second run: 2 of 200 runs without
 * the focal ratio were accepted through it).
 *
 * The scenes are drawn at scale (16: 597 x 398 px, about four times faster
 * than the standard 8) with the window entry's plan of tests/pi/scenes.json.
 * Prints one JSON line per run and a summary line; exits with 1 when the
 * retry accepted a lattice.
 *
 * M11k (noSourceNulls of design 9.1's revision 8.18; design 7.7, "A pattern
 * needs a source"): with --noSource, the null check of the rule instead.
 *
 *    node tools/nebula-nulls.js --noSource [count=200] [jobs=2] [scale=8]
 *         [first=1]
 *
 * Each seed draws obstructedVanes with the reflections' amplitudes at zero
 * (the option faintSource at gain 0) and the star at 1 and at 0.1 of its
 * light, at the scene's own scale of 8 (729 x 547 px): pattern-free
 * scenes whose bright candidate is a star (the null scene does not serve:
 * at scale 16 its star is read as a patch, which gets no flux check). Each
 * runs with the rule on (the default); a run in which
 * the rule's test is evaluated is made again with the rule off. The
 * summary counts the runs in which the test was evaluated, those refused,
 * those that accept a lattice with the rule on and with it off; exits with
 * 1 when a run accepts a lattice with the rule on and none with it off.
 *
 * M11i (design 7.29): both checks run with discSkyRetry false, as they were
 * made: the retry's third step (a sky under each reflection, which would
 * run on every one of these runs) has its own null check, planeNulls in
 * tools/calibrate-second-pass.js.
 *
 * D339 (design 7.59): both checks count what the search by edges accepts
 * (edges, of a line; acceptedEdges, of the summary; edgesNearest: the
 * highest [ ratio, ratio without the strongest ] it saw), and exit with 1
 * when that is anything.
 *
 * D360 (design 7.72): --noSource also counts every accepted lattice
 * (accepted, the figure the evidence of the reflections one by one is for:
 * 72 of 400 runs before it) and what that rule refused: evidence, of a
 * line, and evidenceRefused and evidenceHighest, of the summary. With
 * --noEvidence it runs without the rule.
 */

"use strict";

const childProcess = require( "node:child_process" );
const fs = require( "node:fs" );
const path = require( "node:path" );
const PJSRNode = require( "./pjsr-node.js" );

const ROOT = path.resolve( __dirname, ".." );
const ACCEPT_EVIDENCE = 5;   // MLR_FIT_ACCEPT_EVIDENCE of src/core/MLRLatticeFit.js

function Arg( k, d )
{
   const a = process.argv.slice( 2 ).filter( x => !x.startsWith( "--" ) );
   return (a.length > k) ? +a[k] : d;
}

/*
 * D339: the lattices of a run that the search by edges found, and the best
 * [ ratio, ratio without the strongest reflection ] it saw.
 */
function Edges( r )
{
   const seen = ((r.located !== null && r.located.edgeSearch) || []).filter( e => e.ratio !== undefined )
                   .sort( ( a, b ) => Math.min( b.ratio, 1.2*b.restRatio ) - Math.min( a.ratio, 1.2*a.restRatio ) );
   return { edges: r.lattices.filter( L => L.accepted && L.acceptedBy === "edges" ).length,
            edgesNearest: (seen.length > 0) ? [ +seen[0].ratio.toFixed( 2 ), +seen[0].restRatio.toFixed( 2 ) ] : null };
}

function EdgesSummary( lines )
{
   const seen = lines.filter( l => l.edgesNearest !== null ).map( l => l.edgesNearest )
                     .sort( ( a, b ) => Math.min( b[0], 1.2*b[1] ) - Math.min( a[0], 1.2*a[1] ) );
   return { acceptedEdges: lines.filter( l => l.edges > 0 ).length, edgesSearched: seen.length, edgesNearest: (seen.length > 0) ? seen[0] : null };
}

/*
 * One seed, with and without the focal ratio: [ { seed, ratio, accepted,
 * first, retry, cells, steps, edges, edgesNearest, seconds } ].
 */
function RunSeed( T, P, S, entry, seed, scale, ratios, auto, size )
{
   const out = [];
   const scene = S.MLRStandardScene( "null", Object.assign( {}, entry.options, { seed, nebula: true, scale } ) );
   for ( const ratio of ((ratios === 1) ? [ false ] : [ true, false ]) )
   {
      const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                      keywords: T.MLRTestKeywords( entry ), properties: [], history: [] };
      const po = Object.assign( T.MLRTestPlanOptions( entry, scene ), { outputs: { corrected: false, mask: null, grid: false } } );
      po.pipeline = Object.assign( {}, po.pipeline || {}, { lengthScale: scale, discSkyRetry: false },
                                   (auto === 1) ? { nebulaRetryAuto: true } : {}, (size === 1) ? { discSizeRetry: true } : {} );
      if ( !ratio )
         delete po.focalRatio;
      const plan = T.MLRPlanRun( input, po );
      const t0 = Date.now();
      const r = P.MLRRunPipeline( scene.composite, scene.width, scene.height,
                                  Object.assign( {}, plan.pipeline, { clock: () => Date.now() } ) );
      const accepted = r.lattices.filter( L => L.accepted && L.forced !== true );
      const retry = (r.retry !== undefined) ? r.retry : null;
      const viaRetry = retry !== null && retry.accepted === true;
      const step = viaRetry ? retry.steps.filter( s => s.accepted ).map( s => s.step ) : [];
      out.push( Object.assign( { seed, ratio, accepted: accepted.length, first: accepted.length > 0 && !viaRetry,
                  retry: viaRetry ? ((step.indexOf( 2 ) >= 0) ? "cells" : "size") : (retry !== null ? "ran" : "none"),
                  cells: (retry !== null) ? retry.share : null, suggested: retry !== null && retry.suggested === true,
                  steps: (retry !== null) ? retry.steps.map( s => [ s.step, s.discPerK, +s.z.toFixed( 2 ), s.accepted ] ) : [],
                  K: accepted.map( L => +L.K.toFixed( 1 ) ), seconds: (Date.now() - t0)/1000 }, Edges( r ) ) );
   }
   return out;
}

/*
 * M11k: one seed of the rule's null check, the star at 1 and at 0.1: [ {
 * seed, star, tested, hidden, refused, accepted, K, evidence, acceptedOff,
 * KOff, edges, edgesNearest, seconds } ] (acceptedOff null when the test was
 * not evaluated). evidence: the values that D360's rule refused in the run,
 * from every finished lattice (see Watch()).
 */
function RunNoSourceSeed( T, P, S, entry, seed, scale, watch, extra )
{
   const out = [];
   for ( const star of [ 1, 0.1 ] )
   {
      const scene = S.MLRStandardScene( "obstructedVanes", { seed, scale, faintSource: { star, gain: 0 } } );
      const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                      keywords: T.MLRTestKeywords( entry ), properties: [], history: [] };
      const po = Object.assign( T.MLRTestPlanOptions( entry, scene ), { outputs: { corrected: false, mask: null, grid: false } } );
      po.pipeline = Object.assign( {}, po.pipeline || {}, { lengthScale: scale, discSkyRetry: false } );
      const plan = T.MLRPlanRun( input, po );
      if ( extra !== null )
         plan.pipeline = Object.assign( {}, plan.pipeline, { fitOptions: Object.assign( {}, plan.pipeline.fitOptions || {}, extra ) } );
      const t0 = Date.now();
      watch.length = 0;
      const Accepted = r => r.lattices.filter( L => L.accepted && L.forced !== true );
      const on = P.MLRRunPipeline( scene.composite, scene.width, scene.height, Object.assign( {}, plan.pipeline, { needSource: true } ) );
      const tested = on.located.noSourceTested;
      const line = { seed, star, tested, hidden: on.located.noSourceHidden.length, refused: on.noSource.length,
                     accepted: Accepted( on ).length, K: Accepted( on ).map( L => +L.K.toFixed( 1 ) ),
                     evidence: watch.filter( v => v < ACCEPT_EVIDENCE ).map( v => +v.toFixed( 2 ) ),
                     ratios: on.noSource.map( e => +e.ratio.toFixed( 3 ) ), acceptedOff: null, KOff: null };
      if ( tested > 0 )
      {
         const off = P.MLRRunPipeline( scene.composite, scene.width, scene.height, Object.assign( {}, plan.pipeline, { needSource: false } ) );
         line.acceptedOff = Accepted( off ).length;
         line.KOff = Accepted( off ).map( L => +L.K.toFixed( 1 ) );
      }
      Object.assign( line, Edges( on ) );
      line.seconds = (Date.now() - t0)/1000;
      out.push( line );
   }
   return out;
}

/*
 * D360: the evidence of every finished lattice that it was measured for.
 */
function Watch( P )
{
   const seen = [];
   const original = P.MLRLatticeEvidence;
   P.MLRLatticeEvidence = function()
   {
      const e = original.apply( null, arguments );
      if ( e !== null )
         seen.push( e.value );
      return e;
   };
   return seen;
}

function NoSourceWorker( first, last, scale )
{
   const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;
   const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
   const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
   const spec = JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" ) );
   const entry = spec.scenes.find( e => e.name === "obstructedVanes" );
   const watch = Watch( P );
   const extra = (process.argv.indexOf( "--noEvidence" ) >= 0) ? { reflectionEvidence: false } : null;
   for ( let seed = first; seed <= last; ++seed )
      for ( const line of RunNoSourceSeed( T, P, S, entry, seed, scale, watch, extra ) )
         process.stdout.write( JSON.stringify( line ) + "\n" );
}

function Worker( first, last, scale, ratios, auto, size )
{
   const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;
   const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
   const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
   const spec = JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" ) );
   const entry = spec.scenes.find( e => e.name === "window" );
   for ( let seed = first; seed <= last; ++seed )
      for ( const line of RunSeed( T, P, S, entry, seed, scale, ratios, auto, size ) )
         process.stdout.write( JSON.stringify( line ) + "\n" );
}

async function Main()
{
   const noSource = process.argv.indexOf( "--noSource" ) >= 0;
   if ( process.argv.indexOf( "--worker" ) >= 0 )
   {
      if ( noSource )
         NoSourceWorker( Arg( 0, 1 ), Arg( 1, 1 ), Arg( 2, 16 ) );
      else
         Worker( Arg( 0, 1 ), Arg( 1, 1 ), Arg( 2, 16 ), Arg( 3, 0 ), Arg( 4, 0 ), Arg( 5, 0 ) );
      return 0;
   }
   const count = Arg( 0, 200 );
   const jobs = Math.max( 1, Arg( 1, noSource ? 2 : 3 ) );
   const scale = Arg( 2, noSource ? 8 : 16 );
   const first = Arg( 3, 1 );
   const words = process.argv.slice( 2 ).filter( x => !x.startsWith( "--" ) );
   const ratios = (words[4] === "without") ? 1 : 0;
   const auto = (words[5] === "1") ? 1 : 0;
   const size = (words[6] === "1") ? 1 : 0;
   const t0 = Date.now();
   const lines = [];
   const per = Math.ceil( count/jobs );
   const runs = [];
   for ( let j = 0; j < jobs; ++j )
   {
      const a = first + j*per;
      const b = Math.min( first + count - 1, a + per - 1 );
      if ( a > b )
         continue;
      runs.push( new Promise( ( resolve, reject ) =>
      {
         const child = childProcess.spawn( process.execPath, [ __filename, "--worker" ].concat( noSource ? [ "--noSource" ] : [],
                                           (process.argv.indexOf( "--noEvidence" ) >= 0) ? [ "--noEvidence" ] : [],
                                           [ String( a ), String( b ), String( scale ), String( ratios ), String( auto ), String( size ) ] ),
                                           { stdio: [ "ignore", "pipe", "inherit" ] } );
         let buffer = "";
         child.stdout.on( "data", d =>
         {
            buffer += d.toString();
            let k;
            while ( (k = buffer.indexOf( "\n" )) >= 0 )
            {
               const text = buffer.slice( 0, k );
               buffer = buffer.slice( k + 1 );
               if ( text.length > 0 )
               {
                  console.log( text );
                  lines.push( JSON.parse( text ) );
               }
            }
         } );
         child.on( "exit", code => (code === 0) ? resolve() : reject( new Error( "worker " + a + "-" + b + " exited with " + code ) ) );
      } ) );
   }
   await Promise.all( runs );
   if ( noSource )
   {
      const tested = lines.filter( l => l.tested > 0 );
      const summary = Object.assign( {
         check: "noSourceNulls", runs: lines.length, seeds: count, scale,
         tested: tested.length, hidden: lines.filter( l => l.hidden > 0 ).length, refused: lines.filter( l => l.refused > 0 ).length,
         accepted: lines.filter( l => l.accepted > 0 ).length,
         testedAcceptedOn: tested.filter( l => l.accepted > 0 ).length,
         testedAcceptedOff: tested.filter( l => l.acceptedOff > 0 ).length,
         evidenceRefused: lines.filter( l => l.evidence.length > 0 ).length,
         evidenceHighest: Math.max( ...lines.map( l => Math.max( -Infinity, ...l.evidence ) ) ),
         acceptedOnOnly: tested.filter( l => l.accepted > 0 && l.acceptedOff === 0 ).length,
         minutes: (Date.now() - t0)/60000
      }, EdgesSummary( lines ) );
      console.log( "summary " + JSON.stringify( summary ) );
      return (summary.acceptedOnOnly + summary.acceptedEdges > 0) ? 1 : 0;
   }
   const summary = Object.assign( {
      runs: lines.length, seeds: count, scale, ratios: (ratios === 1) ? "without" : "both", auto: auto === 1, size: size === 1,
      acceptedFirst: lines.filter( l => l.first ).length,
      acceptedRetryCells: lines.filter( l => l.retry === "cells" ).length,
      acceptedRetrySize: lines.filter( l => l.retry === "size" ).length,
      retryRan: lines.filter( l => l.retry !== "none" ).length,
      suggested: lines.filter( l => l.suggested ).length,
      cellsUsed: lines.filter( l => l.cells !== null && l.cells >= 0.10 && l.cells <= 0.65 ).length,
      maxRetryZ: Math.max( ...lines.map( l => Math.max( -Infinity, ...l.steps.map( s => s[2] ) ) ) ),
      minutes: (Date.now() - t0)/60000
   }, EdgesSummary( lines ) );
   console.log( "summary " + JSON.stringify( summary ) );
   return (summary.acceptedRetryCells + summary.acceptedRetrySize + summary.acceptedEdges > 0) ? 1 : 0;
}

Main().then( code => process.exit( code ), x =>
{
   console.error( x );
   process.exit( 2 );
} );

// ----------------------------------------------------------------------------
// EOF nebula-nulls.js - Released 2027-01-01
