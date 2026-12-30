// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js development tooling (not shipped)
// ----------------------------------------------------------------------------
// calibrate-second-pass.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.26
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The noise calibration of the second pass (design 7.6, M9 acceptance):
 * null scenes with different seeds (nebula and streaks, no artifact) and
 * subThreshold scenes, through MLRLocateSources() at a fit factor that the
 * second pass can halve (4 at the standard scale 8), with the second pass
 * on; and the rotated null (the obstructedVanes lattice turned 22.5
 * degrees). Counts how many first passes land in the second-pass band, how
 * many second passes run, and how many lattices are accepted (target: none).
 * Too slow for the suite (about 2 s a scene); run by hand:
 *
 *    node tools/calibrate-second-pass.js [nullCount=200] [subCount=20] [starless=2] [cheap=1] [cheapSeconds=1e9]
 *
 * M9b (D20): the cheap trigger is on (cheap=0 turns it off, the M9 rule),
 * so every first pass in the band about the star is retried at the test
 * scale (T2 is a few seconds there). M11s (design 7.36, D252): with T2 from
 * the first pass's counted work two of R43's 38 passes at the test scale
 * cost 61 and 63 s, so the run sets secondPassCheapSeconds to 1e9 and goes
 * on trying every first pass in the band (cheapSeconds=<s> sets another
 * limit). starless=1 runs the scenes with the
 * star's light removed and the image flagged starless (the starless
 * exception: the strongest blind first pass in the band is retried);
 * starless=2 (default) runs both. The stopping guard of every retry that
 * was not accepted is counted.
 *
 * M11j (design 7.30, D157): the null check of the vane rule for few
 * reflections, run alone:
 *
 *    node tools/calibrate-second-pass.js vaneFewNulls [count=200] [scale=8] [from=1]
 *
 * count scenes of tiltedCoreless drawn without vane shadows (option noVanes),
 * a quarter each with three reflections in view (fewDiscs 3) plain and with
 * the nebula patch, and with six (fewDiscs 6) plain and with the patch, each
 * group on its own seeds; each marked at the true (1,0) and (0,-1) with the
 * true star under rules 2 (the detection kept light: two candidates, no
 * blind fit, no retries). None may end with vane shadows; the crosses the
 * rule seeded and gated are counted.
 *
 * M11i (design 7.29, D150; planeNulls of design 9.1's revision 8.16): the
 * null check of the retry's third step, run alone:
 *
 *    node tools/calibrate-second-pass.js planeNulls [count=400] [jobs=2] [scale=16] [from=1]
 *
 * count runs of the null scene (the window entry's plan of
 * tests/pi/scenes.json, at scale), the first half plain and the second
 * half with the nebula patch (the null scene's option nebula), each half on
 * the seeds from to from + count/2 - 1; the focal ratio given on odd seeds
 * and withheld on even ones. The pipeline at its defaults, with the step
 * by itself (discSkyRetry true, as built at 67e5638) and made to run
 * whatever its estimate (discSkyMaxSeconds Infinity: the check is of its
 * rule, not of its cost gate), in jobs processes. At 67e5638 one of the 392
 * runs that reached the step was accepted through it (plain seed 143,
 * 10.58 times its null; RESULT ... "acceptedStep":1, "passRule12":0), so
 * the default is D150's fallback, "harder". None may be
 * accepted through the third step. Each fit of the step is listed with its
 * z, its score over the turned null and its tests, so the fallback of D150
 * (the ratio raised to 10, then 12) can be read without running it again.
 * Prints one JSON line per run and a RESULT line; exits with 1 when the
 * step accepted a lattice. resume=<file> reads the JSON lines of an earlier
 * run's output (same count, scale and from) and runs only the rest.
 *
 * M11l (design 7.30, D181; reflVaneNulls of design 9.1's revision 8.19):
 * the null check of the vane amount that Analyse suggests, run alone:
 *
 *    node tools/calibrate-second-pass.js reflVaneNulls [count=200] [absent=64] [from=1]
 *
 * count drawn scenes (tools/refl-vane-scenes.js, R38's mix by seed: four
 * noise levels, half with smooth structure, a quarter with the star off the
 * middle) with every reflection at the common depth, then absent scenes
 * whose frame has no vane shadows while the model has them; each analysed
 * at the defaults. No reflection may get a vane value. Prints one JSON line
 * per scene and a RESULT line; exits with 1 when a value was set (the
 * fallback of D181, the rule's 3 raised to 4 for this group, is then
 * judged from the listed departures and floors).
 *
 * M11o (design 7.32, D204; reflEdgeNulls of design 9.1's revision 8.21):
 * the null check of the edge values that Analyse suggests, run alone:
 *
 *    node tools/calibrate-second-pass.js reflEdgeNulls [count=200] [ghosts=50] [from=1]
 *
 * count drawn scenes (tools/refl-vane-scenes.js, R40's mix by seed: four
 * noise levels, half with smooth structure, a quarter with the star off the
 * middle; an edge width of 8 px, two grid cells) with nothing planted, the
 * first ghosts of them with a clean removed ghost (250 px, a hole of 0.45);
 * each analysed at the defaults. No reflection may get an edge value.
 * Prints one JSON line per scene and a RESULT line; exits with 1 when a
 * value was set (the fallback of D204, the rule's 3 and 4 raised to 4 and 5
 * for this group, is then judged from the listed values and floors).
 *
 * M11p (design 7.33, D212; reflFineNulls of design 9.1's revision 8.22):
 * the null check of the finer measurement, run alone:
 *
 *    node tools/calibrate-second-pass.js reflFineNulls [count=200] [ghosts=50] [narrow=50] [from=1] [part=0 parts=1]
 *
 * count drawn scenes with nothing planted and R41's strong smooth
 * structure (four noise levels by seed, a quarter with the star off the
 * middle), the first ghosts of them with a clean removed ghost and the
 * last narrow with an edge of 2 px; each analysed with its image handed
 * over and fineEdges true. No reflection may get a value from the fine
 * pass (an edge value, an amount or a place). part and parts split the
 * scenes over processes. Prints one JSON line per scene and a RESULT line
 * (with the largest value over its floor per number, the amount's and the
 * place's where they were open); exits with 1 when a value was set (the
 * fallback of D212 is then judged from the listed values and floors).
 */

"use strict";

const childProcess = require( "node:child_process" );
const fs = require( "node:fs" );
const path = require( "node:path" );
const PJSRNode = require( "./pjsr-node.js" );

const ROOT = path.resolve( __dirname, ".." );
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;

// M11s (D252): the cheap trigger's limit of the default run (cheapSeconds=)
let s_cheapSeconds = 1e9;

function Options( scene )
{
   const mono = scene.channelCount === 1;
   return {
      focalRatio: scene.truth.instrument.focalRatio, obstruction: scene.truth.instrument.obstruction,
      sImgUm: (mono ? 7.52 : 3.76)*scene.scale, pitchUm: 3.76*scene.scale, lengthScale: scene.scale, factor: 4,
      s: mono ? 0.6563/3.76 : 0, maxSources: 1, blindFits: 1, secondPass: "auto",
      // M11i: the finer pass alone, as calibrated (the retry's third step
      // has its own check, planeNulls below)
      discSkyRetry: false,
      // M11s (D252): every first pass in the band gets its finer pass,
      // whatever its estimate
      secondPassCheapSeconds: (s_cheapSeconds > 0) ? s_cheapSeconds : 1e9
   };
}

const GUARD_ORDER = [ "thresholds", "sameK", "sameCentre", "sameDisc", "sameEpsilon", "zRises", "splitHalves" ];

function Run( scene, extra )
{
   const o = Object.assign( Options( scene ), extra || {} );
   if ( !(o.s > 0) )
      delete o.s;
   const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, o.factor );
   const r = P.MLRLocateSources( scene.composite, scene.width, scene.height, Object.assign( o, { maps } ) );
   const star = r.candidates.filter( c => c.kind === "star" || (c.kind === "blind" && c.starlessException) );
   const retries = star.filter( c => c.secondPass !== undefined && c.secondPass.tried );
   return {
      accepted: r.sources.length,
      firstZ: star.map( c => (c.secondPass !== undefined) ? c.secondPass.firstZ : c.z ),
      tried: retries.length,
      secondAccepted: star.filter( c => c.secondPass !== undefined && c.secondPass.accepted ).length,
      guards: retries.map( c => c.secondPass.guards ),
      triggers: retries.map( c => c.secondPass.trigger ),
      stops: retries.filter( c => !c.secondPass.accepted ).map( c =>
         GUARD_ORDER.find( g => c.secondPass.guards[g] !== true ) || c.secondPass.reason )
   };
}

function Starless( spec )
{
   spec.star.halo = Object.assign( {}, spec.star.halo, { level: 0 } );
   spec.star.streaks = [];
   return spec;
}

/*
 * M11j: one null scene of the few rule marked at its true places: { vanes
 * (the marked lattice's angles, or null), crosses (seeded and gated),
 * passed, few (the rule's record), discs (searched), seconds }.
 */
function VaneFewNull( few, nebula, seed, scale )
{
   const scene = S.MLRStandardScene( "tiltedCoreless", { seed, scale, fewDiscs: few, noVanes: true, nebula, keepLayers: false } );
   const f = scene.scale;
   const o = { lengthScale: f, factor: 2, pitchUm: 3.76, sImgUm: 3.76*f, focalRatio: 7.94, obstruction: 0.45,
               fitOptions: { obstructionFromProfile: false }, maxCandidates: 2, blindFits: 0, nebulaRetry: false, secondPass: "off" };
   const t0 = Date.now();
   const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, o.factor );
   const result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, Object.assign( {}, o, { maps } ) );
   P.MLRPipelineKeepBase( result );
   const comp = scene.truth.components.find( q => q.part === "lattice" );
   const T = { K: comp.K, s: comp.s, discRadius: comp.discRadius, patternCentre: comp.patternCentre,
               star: { x: scene.truth.star.x, y: scene.truth.star.y } };
   const At = ( m, n ) =>
   {
      const g = P.MLRLatticeGeometry( T );
      const st = P.MLRStarForPatternCentre( T.star.x, T.star.y, T.patternCentre.x, T.patternCentre.y, T.K );
      const p = P.MLROrderPosition( m, n, g, st.a0, st.b0 );
      return [ T.star.x + p.x, T.star.y + p.y, 0 ];
   };
   const entry = { marks: [ At( 1, 0 ), At( 0, -1 ) ], star: [ T.star.x, T.star.y ], starBy: "click", fit: null, rules: 2 };
   const c0 = Object.assign( {}, P.MLRVaneFewCounters() );
   P.MLRPipelineApplyMarked( scene.composite, scene.width, scene.height, result, P.MLRNewAdjust( { marked: [ entry ] } ),
                             Object.assign( {}, o, { maps } ) );
   const c1 = P.MLRVaneFewCounters();
   const src = result.sources.find( q => q.marked === true );
   const L = (src !== undefined) ? src.lattices[0] : null;
   const rule = (L !== null && L.vaneRule !== undefined && L.vaneRule !== null) ? L.vaneRule : null;
   return { vanes: (L !== null && L.vanes !== null && L.vanes !== undefined) ? L.vanes.anglesDeg : null,
            crosses: c1.crosses - c0.crosses, passed: c1.passed - c0.passed, few: (rule !== null && rule.few !== undefined) ? rule.few : null,
            discs: (rule !== null && rule.scan !== null && rule.scan !== undefined) ? rule.scan.discs : 0,
            fitted: L !== null, seconds: (Date.now() - t0)/1000 };
}

function VaneFewNulls( args )
{
   const count = (args.count > 0) ? args.count : 200;
   const scale = (args.scale > 0) ? args.scale : 8;
   const from = (args.from > 0) ? args.from : 1;
   const groups = [ [ 3, false ], [ 3, true ], [ 6, false ], [ 6, true ] ];
   const per = Math.ceil( count/groups.length );
   const t0 = Date.now();
   const tally = { scenes: 0, fitted: 0, shadows: 0, crosses: 0, passed: 0, codes: {} };
   for ( let g = 0; g < groups.length; ++g )
      for ( let k = 0; k < per && tally.scenes < count; ++k )
      {
         const [ few, nebula ] = groups[g];
         const seed = from + g*per + k;
         const r = VaneFewNull( few, nebula, seed, scale );
         ++tally.scenes;
         tally.fitted += r.fitted ? 1 : 0;
         tally.shadows += (r.vanes !== null) ? 1 : 0;
         tally.crosses += r.crosses;
         tally.passed += r.passed;
         const code = (r.few !== null) ? r.few.code : "none";
         tally.codes[code] = (tally.codes[code] || 0) + 1;
         console.log( "fewDiscs " + few + (nebula ? " nebula" : " plain") + " seed " + seed + ": " + r.discs + " discs, " +
                      ((r.vanes !== null) ? "SHADOWS at " + r.vanes.map( a => a.toFixed( 1 ) ).join( ", " ) : "no shadows") +
                      ", few " + code + ((r.crosses > 0) ? ", cross gated (" + r.few.reason + ", together z " + r.few.z.toFixed( 2 ) +
                                                          ", alone " + r.few.alone.map( z => z.toFixed( 2 ) ).join( "/" ) + ")" : "") +
                      " [" + r.seconds.toFixed( 1 ) + " s]" );
      }
   console.log( "RESULT vaneFewNulls " + JSON.stringify( tally ) + " in " + ((Date.now() - t0)/1000).toFixed( 0 ) + " s" );
}

/*
 * M11i: one run of the null check of the third step: { seed, nebula, ratio,
 * first (lattices accepted before the retry), viaStep (accepted through the
 * third step), band (a candidate between 3 and its rule), ran, fits: [ { z,
 * ratio, zOk, sumOk, accepted } ], K, seconds }.
 */
function PlaneNull( T, entry, seed, nebula, ratio, scale )
{
   const scene = S.MLRStandardScene( "null", Object.assign( {}, entry.options, { seed, nebula, scale } ) );
   const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                   keywords: T.MLRTestKeywords( entry ), properties: [], history: [] };
   const po = Object.assign( T.MLRTestPlanOptions( entry, scene ), { outputs: { corrected: false, mask: null, grid: false } } );
   // (the step by itself, as built at 67e5638: discSkyRetry true; the
   // default, D150's fallback, accepts nothing through it)
   po.pipeline = Object.assign( {}, po.pipeline || {}, { lengthScale: scale, discSkyRetry: true, discSkyMaxSeconds: Infinity } );
   if ( !ratio )
      delete po.focalRatio;
   const plan = T.MLRPlanRun( input, po );
   const t0 = Date.now();
   const r = P.MLRRunPipeline( scene.composite, scene.width, scene.height, plan.pipeline );
   const retry = (r.retry !== undefined) ? r.retry : null;
   const d = (retry !== null && retry.discSky !== undefined) ? retry.discSky : null;
   const fits = r.allLattices.filter( L => L.retryStep === 3 && L.acceptance !== undefined ).map( L => ( {
      z: +L.z.toFixed( 3 ), ratio: +(L.score/Math.max( L.nullScore, 1e-30 )).toPrecision( 4 ), zOk: L.acceptance.z,
      sumOk: L.acceptance.sum, sumZ: +L.sumZ.toFixed( 2 ), accepted: L.accepted, K: +L.K.toFixed( 1 ) } ) );
   const accepted = r.lattices.filter( L => L.accepted && L.forced !== true );
   const viaStep = accepted.some( L => L.retryStep === 3 );
   return { seed, nebula, ratio, first: accepted.filter( L => L.retryStep !== 3 ).length, viaStep,
            band: d !== null && d.band !== null, ran: d !== null && d.ran === true, fits,
            K: accepted.map( L => +L.K.toFixed( 1 ) ), seconds: (Date.now() - t0)/1000 };
}

/*
 * M11i: the runs k = job, job + jobs, ... below count of the null check,
 * but those in done.
 */
function PlaneNullsWorker( job, jobs, count, half, from, scale, done )
{
   const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;
   const spec = JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" ) );
   const entry = spec.scenes.find( e => e.name === "window" );
   const skip = new Set( done );
   for ( let k = job; k < count; k += jobs )
   {
      if ( skip.has( k ) )
         continue;
      const nebula = k >= half;
      const seed = from + (nebula ? k - half : k);
      process.stdout.write( JSON.stringify( PlaneNull( T, entry, seed, nebula, seed % 2 === 1, scale ) ) + "\n" );
   }
}

async function PlaneNulls( args )
{
   const count = (args.count > 0) ? args.count : 400;
   const jobs = (args.jobs > 0) ? args.jobs : 2;
   const scale = (args.scale > 0) ? args.scale : 16;
   const from = (args.from > 0) ? args.from : 1;
   const half = Math.ceil( count/2 );
   const t0 = Date.now();
   const lines = [];
   const runs = [];
   // resume: the runs of an earlier output
   if ( typeof args.resume === "string" )
      for ( const text of fs.readFileSync( args.resume, "utf8" ).split( /\r?\n/ ) )
         if ( text.startsWith( "{" ) )
         {
            const l = JSON.parse( text );
            if ( l.seed >= from && l.seed < from + half )
               lines.push( l );
         }
   const done = lines.map( l => (l.nebula ? half : 0) + l.seed - from );
   const resumed = lines.length;
   for ( let j = 0; j < Math.min( jobs, count ); ++j )
   {
      // the runs interleaved over the jobs, so each has plain and nebula
      runs.push( new Promise( ( resolve, reject ) =>
      {
         const child = childProcess.spawn( process.execPath, [ __filename, "planeNullsWorker", String( j ), String( jobs ), String( count ),
                                                               String( half ), String( from ), String( scale ), done.join( "," ) ],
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
         child.on( "exit", code => (code === 0) ? resolve() : reject( new Error( "worker " + j + " exited with " + code ) ) );
      } ) );
   }
   await Promise.all( runs );
   const fits = [].concat( ...lines.map( l => l.fits ) );
   const passing = fits.filter( f => f.zOk && f.sumOk );
   const At = rule => passing.filter( f => f.ratio >= rule ).length;
   const tally = {
      runs: lines.length, resumed, scale, plain: lines.filter( l => !l.nebula ).length, nebula: lines.filter( l => l.nebula ).length,
      withRatio: lines.filter( l => l.ratio ).length, acceptedFirst: lines.filter( l => l.first > 0 ).length,
      stepRan: lines.filter( l => l.ran ).length, stepFits: fits.length, acceptedStep: lines.filter( l => l.viaStep ).length,
      band: lines.filter( l => l.band ).length,
      passRule3: At( 3 ), passRule8: At( 8 ), passRule10: At( 10 ), passRule12: At( 12 ),
      maxRatioPassingZSum: passing.reduce( ( m, f ) => Math.max( m, f.ratio ), -Infinity ),
      maxZ: fits.reduce( ( m, f ) => Math.max( m, f.z ), -Infinity ),
      maxZWithRatio3: fits.filter( f => f.ratio >= 3 ).reduce( ( m, f ) => Math.max( m, f.z ), -Infinity ),
      minutes: +((Date.now() - t0)/60000).toFixed( 1 )
   };
   console.log( "RESULT planeNulls " + JSON.stringify( tally ) );
   return (tally.acceptedStep > 0) ? 1 : 0;
}

/*
 * M11l: reflVaneNulls (see the file's header).
 */
function ReflVaneNulls( a )
{
   const V = require( "./refl-vane-scenes.js" );
   const Q = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRReflections.js" ) ).context;
   const count = (a.count > 0) ? a.count : 200;
   const absent = (a.absent >= 0) ? a.absent : 64;
   const from = (a.from > 0) ? a.from : 1;
   const t0 = Date.now();
   const tally = { scenes: 0, reflections: 0, measured: 0, judged: 0, values: 0, commonHeld: 0, absentScenes: 0, absentValues: 0,
                   absentHeld: 0, absentFirm: 0, maxDeparture: 0, suggested: [] };
   const Run = ( seed, mode ) =>
   {
      const sc = V.DrawnScene( Q, { seed, mode } );
      const an = V.AnalyseScene( Q, sc, {} );
      const rows = an.rows.filter( r => r.vaneMeasured !== undefined );
      const values = an.rows.filter( r => r.suggestion !== null && r.suggestion.vane !== undefined );
      const L = (an.vane !== undefined) ? an.vane.lattices[0] : null;
      for ( const r of values )
         tally.suggested.push( { seed, mode, key: r.key, vm: r.vaneMeasured } );
      console.log( JSON.stringify( { seed, mode, snr: sc.snr, nebula: sc.nebula, cut: sc.cut, depth: +sc.depth.toFixed( 3 ),
                                     measured: rows.filter( r => r.vaneMeasured.why !== "few pieces" ).length, values: values.length,
                                     common: (L !== null && L.common === L.common) ? +L.common.toFixed( 3 ) : null,
                                     differs: L !== null && L.differs, firm: L !== null && L.firm,
                                     rows: Array.from( rows, r => [ r.key, r.vaneMeasured.why,
                                                                    (r.vaneMeasured.value === r.vaneMeasured.value) ? +r.vaneMeasured.value.toFixed( 3 ) : null,
                                                                    +r.vaneMeasured.error.toFixed( 3 ) ] ) } ) );
      return { an, rows, values, L };
   };
   for ( let seed = from; seed < from + count; ++seed )
   {
      const r = Run( seed, "common" );
      ++tally.scenes;
      tally.reflections += r.an.rows.length;
      tally.measured += r.rows.filter( q => q.vaneMeasured.why !== "few pieces" ).length;
      tally.judged += r.rows.filter( q => q.vaneMeasured.judged === true ).length;
      tally.values += r.values.length;
      if ( r.L !== null && r.L.differs )
         ++tally.commonHeld;
      for ( const q of r.rows )
         if ( q.vaneMeasured.judged === true && q.vaneMeasured.error > 0 )
            tally.maxDeparture = Math.max( tally.maxDeparture, Math.abs( q.vaneMeasured.value - 1 )/q.vaneMeasured.error );
   }
   for ( let seed = from; seed < from + absent; ++seed )
   {
      const r = Run( seed, "absent" );
      ++tally.absentScenes;
      tally.absentValues += r.values.length;
      if ( r.L !== null && r.L.differs )
      {
         ++tally.absentHeld;
         if ( r.L.firm )
            ++tally.absentFirm;
      }
   }
   tally.maxDeparture = +tally.maxDeparture.toFixed( 2 );
   tally.minutes = +((Date.now() - t0)/60000).toFixed( 1 );
   console.log( "RESULT reflVaneNulls " + JSON.stringify( tally ) );
   return (tally.values + tally.absentValues > 0) ? 1 : 0;
}

/*
 * M11o: reflEdgeNulls (see the file's header).
 */
function ReflEdgeNulls( a )
{
   const V = require( "./refl-vane-scenes.js" );
   const Q = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRReflections.js" ) ).context;
   const count = (a.count > 0) ? a.count : 200;
   const ghosts = (a.ghosts >= 0) ? a.ghosts : 50;
   const from = (a.from > 0) ? a.from : 1;
   const t0 = Date.now();
   const tally = { scenes: 0, reflections: 0, measured: 0, few: 0, ghosts: 0, ghostsMeasured: 0, values: 0, ghostValues: 0, refused: 0,
                   maxOverFloor: {}, suggested: [] };
   const names = [ "rim", "edge", "soft2", "holeX", "holeY" ];
   for ( let seed = from; seed < from + count; ++seed )
   {
      const ghost = seed < from + ghosts;
      const sc = V.DrawnScene( Q, { seed, edgeWidth: 8, ghost } );
      const an = V.AnalyseScene( Q, sc, {} );
      const rows = an.rows.filter( r => r.edgesMeasured !== undefined );
      const measured = rows.filter( r => r.edgesMeasured.state === "measured" );
      const values = an.rows.filter( r => r.suggestion !== null && r.suggestion.hole !== undefined );
      ++tally.scenes;
      tally.reflections += an.rows.length;
      tally.measured += measured.length;
      tally.few += rows.filter( r => r.edgesMeasured.state === "few" ).length;
      tally.refused += measured.filter( r => r.edgesMeasured.refused ).length;
      if ( ghost )
      {
         ++tally.ghosts;
         tally.ghostsMeasured += measured.filter( r => r.kind === "ghost" ).length;
      }
      for ( const r of values )
      {
         if ( r.kind === "ghost" )
            ++tally.ghostValues;
         else
            ++tally.values;
         tally.suggested.push( { seed, key: r.key, suggestion: r.suggestion, values: r.edgesMeasured.values, floors: r.edgesMeasured.floors } );
      }
      // the largest value over its floor, per number (a pair on its length)
      for ( const r of measured )
      {
         const em = r.edgesMeasured;
         const Over = ( k, v ) => tally.maxOverFloor[k] = Math.max( tally.maxOverFloor[k] || 0, +v.toFixed( 2 ) );
         for ( let k = 0; k < 3; ++k )
            if ( em.can.indexOf( names[k] ) >= 0 && em.floors[k] > 0 )
               Over( names[k], Math.abs( em.values[k] )/em.floors[k] );
         if ( em.can.indexOf( "holeX" ) >= 0 && Math.max( em.floors[3], em.floors[4] ) > 0 )
            Over( "hole", Math.hypot( em.values[3], em.values[4] )/Math.max( em.floors[3], em.floors[4] ) );
      }
      console.log( JSON.stringify( { seed, snr: sc.snr, nebula: sc.nebula, cut: sc.cut, ghost, measured: measured.length,
                                     values: values.length, rows: measured.map( r => [ r.key, r.edgesMeasured.why ] ) } ) );
   }
   tally.minutes = +((Date.now() - t0)/60000).toFixed( 1 );
   console.log( "RESULT reflEdgeNulls " + JSON.stringify( tally ) );
   return (tally.values + tally.ghostValues > 0) ? 1 : 0;
}

/*
 * M11p: reflFineNulls (see the file's header).
 */
function ReflFineNulls( a )
{
   const V = require( "./refl-vane-scenes.js" );
   const Q = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRReflections.js" ) ).context;
   const count = (a.count > 0) ? a.count : 200;
   const ghosts = (a.ghosts >= 0) ? a.ghosts : 50;
   const narrow = (a.narrow >= 0) ? a.narrow : 50;
   const from = (a.from > 0) ? a.from : 1;
   // (part=k of parts=n: every n-th scene from the k-th, for parallel runs)
   const parts = (a.parts > 0) ? a.parts : 1;
   const part = (a.part >= 0) ? a.part : 0;
   const t0 = Date.now();
   const tally = { scenes: 0, reflections: 0, measured: 0, few: 0, ghosts: 0, ghostsMeasured: 0, narrow: 0, values: 0, ghostValues: 0,
                   refused: 0, aboveLimit: 0, maxOverFloor: {}, suggested: [], fineSeconds: 0, fineMpx: 0 };
   const names = [ "rim", "edge", "soft2" ];
   const Fine = r => r.suggestion !== null && [ "edges", "amount", "nudge" ].some( g => r.marks[g] === "edge lines" );
   for ( let seed = from; seed < from + count; ++seed )
   {
      if ( (seed - from) % parts !== part )
         continue;
      const ghost = seed < from + ghosts;
      const thin = seed >= from + count - narrow;
      const sc = V.DrawnScene( Q, { seed, edgeWidth: thin ? 2 : 8, ghost, structure: "strong" } );
      const an = V.AnalyseScene( Q, sc, {}, { image: sc.image, fineEdges: true, clock: () => Date.now()/1000 } );
      const rows = an.rows.filter( r => r.edgesMeasured !== undefined );
      const measured = rows.filter( r => r.edgesMeasured.state === "measured" );
      const values = an.rows.filter( Fine );
      ++tally.scenes;
      tally.reflections += an.rows.length;
      tally.measured += measured.length;
      tally.few += rows.filter( r => r.edgesMeasured.state === "few" ).length;
      tally.refused += measured.filter( r => r.edgesMeasured.refused ).length;
      tally.aboveLimit += measured.filter( r => r.edgesMeasured.onNebula ).length;
      tally.fineSeconds += (an.fine !== undefined && an.fine.seconds !== null) ? an.fine.seconds : 0;
      tally.fineMpx += (an.fine !== undefined) ? an.fine.mpx : 0;
      if ( thin )
         ++tally.narrow;
      if ( ghost )
      {
         ++tally.ghosts;
         tally.ghostsMeasured += measured.filter( r => r.kind === "ghost" ).length;
      }
      for ( const r of values )
      {
         if ( r.kind === "ghost" )
            ++tally.ghostValues;
         else
            ++tally.values;
         const em = r.edgesMeasured;
         tally.suggested.push( { seed, key: r.key, onNebula: em.onNebula, suggestion: r.suggestion, marks: r.marks, values: em.values,
                                 floors: em.floors } );
      }
      // the largest value over its floor, per number (a pair on its length);
      // the amount and the place where they were open
      for ( const r of measured )
      {
         const em = r.edgesMeasured;
         const Over = ( k, v ) => tally.maxOverFloor[k] = Math.max( tally.maxOverFloor[k] || 0, +v.toFixed( 2 ) );
         for ( let k = 0; k < 3; ++k )
            if ( em.can.indexOf( names[k] ) >= 0 && em.floors[k] > 0 )
               Over( names[k], Math.abs( em.values[k] )/em.floors[k] );
         if ( em.can.indexOf( "holeX" ) >= 0 && Math.max( em.floors[3], em.floors[4] ) > 0 )
            Over( "hole", Math.hypot( em.values[3], em.values[4] )/Math.max( em.floors[3], em.floors[4] ) );
         const A = em.amount;
         if ( A !== undefined && A.value !== null && A.floor > 0 && [ "within", "kept", "step", "drawn" ].indexOf( A.reason ) >= 0 )
            Over( "amount", Math.abs( A.value )/A.floor );
         const P = em.placeMeasured;
         if ( P !== undefined && P.value !== null && Math.max( P.floor[0], P.floor[1] ) > 0 &&
              [ "within", "kept", "step", "drawn" ].indexOf( P.reason ) >= 0 )
            Over( em.onNebula ? "place" : "placeBelow", Math.hypot( P.value[0], P.value[1] )/Math.max( P.floor[0], P.floor[1] ) );
      }
      console.log( JSON.stringify( { seed, snr: sc.snr, cut: sc.cut, ghost, edgeWidth: thin ? 2 : 8, measured: measured.length,
                                     values: values.length, seconds: (an.fine !== undefined) ? an.fine.seconds : null,
                                     rows: measured.map( r => [ r.key, +r.scores.contrast.toFixed( 2 ), r.edgesMeasured.why ] ) } ) );
   }
   tally.fineSeconds = +tally.fineSeconds.toFixed( 1 );
   tally.fineMpx = +tally.fineMpx.toFixed( 1 );
   tally.minutes = +((Date.now() - t0)/60000).toFixed( 1 );
   console.log( "RESULT reflFineNulls " + JSON.stringify( tally ) );
   return (tally.values + tally.ghostValues > 0) ? 1 : 0;
}

function Main()
{
   if ( process.argv[2] === "planeNullsWorker" )
   {
      const n = process.argv.slice( 3, 9 ).map( Number );
      const done = (process.argv[9] || "").split( "," ).filter( x => x.length > 0 ).map( Number );
      PlaneNullsWorker( n[0], n[1], n[2], n[3], n[4], n[5], done );
      return;
   }
   if ( process.argv[2] === "planeNulls" )
   {
      const a = {};
      for ( const x of process.argv.slice( 3 ) )
      {
         const m = /^([A-Za-z]+)=(.*)$/.exec( x );
         if ( m !== null )
            a[m[1]] = (m[1] === "resume") ? m[2] : Number( m[2] );
      }
      PlaneNulls( a ).then( code => process.exit( code ), x =>
      {
         console.error( x );
         process.exit( 2 );
      } );
      return;
   }
   if ( process.argv[2] === "reflVaneNulls" )
   {
      const a = {};
      for ( const x of process.argv.slice( 3 ) )
      {
         const m = /^([A-Za-z]+)=(.*)$/.exec( x );
         if ( m !== null )
            a[m[1]] = Number( m[2] );
      }
      process.exitCode = ReflVaneNulls( a );
      return;
   }
   if ( process.argv[2] === "reflEdgeNulls" )
   {
      const a = {};
      for ( const x of process.argv.slice( 3 ) )
      {
         const m = /^([A-Za-z]+)=(.*)$/.exec( x );
         if ( m !== null )
            a[m[1]] = Number( m[2] );
      }
      process.exitCode = ReflEdgeNulls( a );
      return;
   }
   if ( process.argv[2] === "reflFineNulls" )
   {
      const a = {};
      for ( const x of process.argv.slice( 3 ) )
      {
         const m = /^([A-Za-z]+)=(.*)$/.exec( x );
         if ( m !== null )
            a[m[1]] = Number( m[2] );
      }
      process.exitCode = ReflFineNulls( a );
      return;
   }
   if ( process.argv[2] === "vaneFewNulls" )
   {
      const a = {};
      for ( const x of process.argv.slice( 3 ) )
      {
         const m = /^([A-Za-z]+)=(.*)$/.exec( x );
         if ( m !== null )
            a[m[1]] = Number( m[2] );
      }
      VaneFewNulls( a );
      return;
   }
   const args = {};
   for ( const a of process.argv.slice( 2 ) )
   {
      const m = /^([A-Za-z]+)=(.*)$/.exec( a );
      if ( m !== null )
         args[m[1]] = Number( m[2] );
   }
   const nNull = (args.nullCount > 0) ? args.nullCount : 200;
   const nSub = (args.subCount >= 0) ? args.subCount : 20;
   const starlessMode = (args.starless >= 0) ? args.starless : 2;
   const cheap = args.cheap !== 0;
   if ( args.cheapSeconds > 0 )
      s_cheapSeconds = args.cheapSeconds;
   const modes = (starlessMode === 2) ? [ false, true ] : [ starlessMode === 1 ];
   const t0 = Date.now();
   const tally = {};
   for ( const starless of modes )
      for ( const [ name, count ] of [ [ "null", nNull ], [ "subThreshold", nSub ] ] )
      {
         const key = name + (starless ? "Starless" : "");
         const t = tally[key] = { scenes: 0, inBand: 0, tried: 0, accepted: 0, triggers: {}, stops: {} };
         for ( let seed = 1; seed <= count; ++seed )
         {
            const spec = S.MLRSyntheticSceneSpec( name, { seed, keepLayers: false } );
            const sc = S.MLRSyntheticScene( starless ? Starless( spec ) : spec );
            const r = Run( sc, Object.assign( { secondPassCheap: cheap }, starless ? { imageFlags: { starless: true } } : {} ) );
            ++t.scenes;
            t.inBand += r.firstZ.filter( z => z >= 4.5 && z < 6 ).length;
            t.tried += r.tried;
            t.accepted += r.accepted;
            for ( const g of r.triggers )
               t.triggers[g] = (t.triggers[g] || 0) + 1;
            for ( const g of r.stops )
               t.stops[g] = (t.stops[g] || 0) + 1;
            if ( r.accepted > 0 || r.tried > 0 )
               console.log( key + " seed " + seed + ": first-pass z " + r.firstZ.map( z => z.toFixed( 2 ) ).join( " " ) +
                            ", second pass tried " + r.tried + " (" + r.triggers.join( "," ) + "), accepted " + r.accepted +
                            ", stopped by " + r.stops.join( "," ) );
            if ( seed % 20 === 0 )
               console.log( key + ": " + seed + " scenes, " + ((Date.now() - t0)/1000).toFixed( 0 ) + " s, " + JSON.stringify( t ) );
         }
      }
   // the rotated null: the obstructedVanes lattice turned 22.5 degrees
   const spec = S.MLRSyntheticSceneSpec( "obstructedVanes", { keepLayers: false } );
   spec.reflectors[0].lattice.phi = 22.5*Math.PI/180;
   const rot = Run( S.MLRSyntheticScene( spec ), { secondPassCheap: cheap } );
   console.log( "rotated null: accepted " + rot.accepted + ", first-pass z " + rot.firstZ.map( z => z.toFixed( 2 ) ).join( " " ) +
                ", second pass tried " + rot.tried );
   console.log( "RESULT " + JSON.stringify( Object.assign( tally, { rotatedNull: { accepted: rot.accepted, tried: rot.tried } } ) ) +
                " in " + ((Date.now() - t0)/1000).toFixed( 0 ) + " s" );
}

Main();

// ----------------------------------------------------------------------------
// EOF calibrate-second-pass.js - Released 2026-12-29
