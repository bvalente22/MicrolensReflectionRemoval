// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness (not shipped)
// ----------------------------------------------------------------------------
// score-m11i.js - Released 2026-12-05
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
 * The M11i rows of design section 9.3 (o) (revision 8.16, milestone M11i:
 * the retry's third step, a sky under each reflection), through the built
 * pipeline in Node. Holds no data and no path: the M42-field masters are
 * read from the folder that the environment variable R31_DIR (cropped)
 * names; the other samples are the entries of tests/local/samples.json.
 * Everything written goes to tests/local/output/ (git-ignored).
 *
 *    node tests/local/score-m11i.js [core=<dir>] [rows=retry,area,suggested,unchanged]
 *         [filters=SII,OIII,Ha,Blue,Green,Red]
 *
 * The step as shipped (D150's fallback, f2754ec; discSkyRetry "harder", the
 * default): never run by itself, only by [Search harder] (the pipeline
 * option secondPass "force", which the dialog's searchHarder() sets; it
 * runs the finer pass too), and what it finds is never accepted: it is the
 * detection's candidate (discSkyAsk), for [Remove anyway]. HARDER below is
 * that option. (Written for 67e5638, where the step ran by itself and
 * accepted at 8; first run after f2754ec, its rows updated 2026-12-05.)
 *
 *  1. retry: each of the six masters at f/7.95 with the defaults: the step
 *     not run, its line offering [Search harder]; then as [Search harder]
 *     runs it. Target: nothing accepted through the step on any master;
 *     SII's pattern the step's candidate [R34, the plane without the
 *     cells: z 6.63, ratio 76, K 9477.5, disc 585.0]. With the cells only
 *     suggested, the step's fit is the one with nebulaRetry off. SII with
 *     nebulaRetryAuto (the cells used, as M11g was designed first):
 *     accepted at step 2, the step not reached.
 *  2. area: OIII and H-alpha with every row above 1900 left out (a drawn
 *     area, 61 % of the frame), as [Search harder] runs it. OIII: the
 *     right pattern not accepted, offered as the candidate [K 9352.1,
 *     centre (1371.6, 2494.2), z 9.95, ratio 5.70], and [Remove anyway]'s
 *     path takes it; H-alpha: nothing accepted [the false K 3919 pattern
 *     at 5.88].
 *  3. suggested: each master after M11k's three steps (f/7.94, R35's
 *     rectangles read from tests/local/output/r35/detect/, Detect again),
 *     as [Search harder] runs it: nothing accepted through the step (the
 *     cropped Blue master is where M11k refused a false pattern; with that
 *     refusal nothing is found, so the step runs).
 *  4. Time: each step's estimate against its fit time (recorded with 1).
 *  5. unchanged (not in the default rows: an hour or more): the samples of
 *     tests/local/samples.json, each found before the retry: no step 3, no
 *     fit with discSky (so bit for bit as with discSkyRetry false, by
 *     construction).
 *
 * Writes tests/local/output/scores-m11i.txt and scores-m11i.json.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );

const ROOT = path.resolve( __dirname, "..", ".." );
const OUT = path.join( __dirname, "output" );
const M11I = path.join( OUT, "m11i" );
fs.mkdirSync( M11I, { recursive: true } );

const args = {};
for ( const a of process.argv.slice( 2 ) )
{
   const m = /^([A-Za-z0-9]+)=(.*)$/.exec( a );
   if ( m !== null )
      args[m[1]] = m[2];
}
const ROWS = (args.rows || "retry,area,suggested").split( "," );
const FILTERS = (args.filters || "SII,OIII,Ha,Blue,Green,Red").split( "," );
const Wanted = r => ROWS.indexOf( r ) >= 0;
const lines = [];
const T0 = Date.now();
function Log( text )
{
   const line = "[" + ((Date.now() - T0)/1000).toFixed( 0 ) + " s] " + text;
   lines.push( line );
   console.log( line );
   fs.writeFileSync( path.join( OUT, "scores-m11i.txt" ), lines.join( "\n" ) + "\n" );
}
const report = { rows: [] };
function Row( row, sample, pass, text )
{
   report.rows.push( { row, sample, pass, text } );
   Log( (pass === null ? "      " : pass ? "PASS  " : "FAIL  ") + row + " | " + sample + " | " + text );
   fs.writeFileSync( path.join( OUT, "scores-m11i.json" ), JSON.stringify( report, null, 1 ) );
}

// ----------------------------------------------------------------------------
// The core: the working tree's (a copy)
// ----------------------------------------------------------------------------

function CopyCore()
{
   if ( args.core )
      return path.resolve( args.core );
   const dir = path.join( M11I, "core-m11i" );
   fs.rmSync( dir, { recursive: true, force: true } );
   fs.mkdirSync( path.join( dir, "tests", "local" ), { recursive: true } );
   fs.cpSync( path.join( ROOT, "src" ), path.join( dir, "src" ), { recursive: true } );
   fs.mkdirSync( path.join( dir, "tools" ), { recursive: true } );
   for ( const f of fs.readdirSync( path.join( ROOT, "tools" ) ) )
      if ( f.endsWith( ".js" ) )
         fs.copyFileSync( path.join( ROOT, "tools", f ), path.join( dir, "tools", f ) );
   for ( const f of [ "node-entry.js", "MLRLatency.js" ] )
      fs.copyFileSync( path.join( __dirname, f ), path.join( dir, "tests", "local", f ) );
   return dir;
}

const core = CopyCore();
Log( "core " + path.relative( ROOT, core ) );
const C = require( path.join( core, "tools", "pjsr-node.js" ) ).Load( path.join( core, "tests", "local", "node-entry.js" ) ).context;
const XISF = require( path.join( ROOT, "tools", "xisf-node.js" ) );

// ----------------------------------------------------------------------------
// Reading and planning (as score-m11k.js)
// ----------------------------------------------------------------------------

const F = ( x, d ) => (typeof x === "number" && x === x) ? x.toFixed( d === undefined ? 2 : d ) : "-";
const Near = ( p, x, y, tol ) => p !== null && p !== undefined && Math.hypot( p.x - x, p.y - y ) <= tol;
const Ratio = L => L.score/Math.max( L.nullScore, 1e-30 );

function ToFloat( raw )
{
   if ( raw instanceof Float32Array )
      return raw;
   const scale = (raw instanceof Uint16Array) ? 1/65535 : ((raw instanceof Uint8Array) ? 1/255 : 1/4294967295);
   const f = new Float32Array( raw.length );
   for ( let i = 0; i < raw.length; ++i )
      f[i] = raw[i]*scale;
   return f;
}

function ReadXISF( file, config )
{
   const header = XISF.ReadXISFHeader( file );
   const image = header.images[0];
   const channels = [];
   for ( let c = 0; c < image.channels; ++c )
      channels.push( ToFloat( XISF.ReadXISFChannel( file, image, c ) ) );
   return { config, file, image, channels, width: image.width, height: image.height };
}

function PlanOf( s, planOptions )
{
   const props = (s.image.properties || []).filter( p => typeof p.value === "string" || typeof p.value === "number" ||
                                                          typeof p.value === "boolean" );
   const history = [];
   for ( const p of props )
      if ( p.id === "PixInsight:ProcessingHistory" )
         for ( const id of C.MLRHistoryIdsFromXML( p.value ) )
            history.push( id );
   return C.MLRPlanRun( {
      width: s.width, height: s.height, channelCount: s.channels.length, colour: s.channels.length > 1,
      keywords: s.image.keywords.map( k => ( { name: k.name, value: k.value, comment: k.comment } ) ),
      properties: props.map( p => ( { id: p.id, value: p.value } ) ), history }, planOptions );
}

/*
 * A cropped M42-field master at f/7.95 with extra plan options, or null when
 * the folder or the file is not there: { s, plan, name }.
 */
const s_read = {};
function M42( filter, extra, tag )
{
   if ( !process.env.R31_DIR )
      return null;
   const dir = path.isAbsolute( process.env.R31_DIR ) ? process.env.R31_DIR : path.join( ROOT, "Sample Images", process.env.R31_DIR );
   if ( !fs.existsSync( dir ) )
      return null;
   if ( s_read[filter] === undefined )
   {
      const f = fs.readdirSync( dir ).filter( n => n.indexOf( "FILTER-" + filter + "_" ) >= 0 && /\.xisf$/i.test( n ) );
      if ( f.length !== 1 )
         return null;
      s_read[filter] = ReadXISF( path.join( dir, f[0] ), {} );
   }
   const s = s_read[filter];
   return { s, plan: PlanOf( s, Object.assign( { focalRatio: 7.95 }, extra || {} ) ), name: "m42-" + filter + (tag ? "-" + tag : "") };
}

function Sample( name )
{
   const config = JSON.parse( fs.readFileSync( path.join( __dirname, "samples.json" ), "utf8" ) ).samples[name];
   if ( config === undefined )
      return null;
   let s;
   if ( /\.fits?$/i.test( config.file ) )
   {
      s = require( path.join( __dirname, "r21", "r21-fits.js" ) ).ReadSampleFITS( name );
      s.channels = s.channels.map( ToFloat );
   }
   else
   {
      if ( !fs.existsSync( path.join( ROOT, config.file ) ) )
         return null;
      s = ReadXISF( path.join( ROOT, config.file ), config );
   }
   const planOptions = {};
   if ( config.train !== undefined )
      planOptions.trains = C.MLRSeedOpticalTrains().concat( [ C.MLRNewOpticalTrain( config.train ) ] );
   if ( config.pipeline !== undefined )
      planOptions.pipeline = JSON.parse( JSON.stringify( config.pipeline ) );
   return { s, plan: PlanOf( s, planOptions ), name };
}

/*
 * One detection with extra pipeline options: { result, seconds, skyFits,
 * maps }.
 */
function Detect( x, extra )
{
   const { s, plan } = x;
   const maps = C.MLRBuildMaps( s.channels, s.width, s.height, plan.pipeline.factor );
   // (clock: the retry's report only, so that step 3's time is recorded)
   const options = Object.assign( {}, plan.pipeline, extra || {}, { maps, outputs: { corrected: false, mask: null, grid: false },
                                                                     clock: () => Date.now() } );
   const fits0 = C.MLRDiscSkyCounters().fits;
   const t = process.hrtime.bigint();
   const result = C.MLRRunPipeline( s.channels, s.width, s.height, options );
   const seconds = Number( process.hrtime.bigint() - t )/1e9;
   const d = { result, seconds, maps, skyFits: C.MLRDiscSkyCounters().fits - fits0 };
   Log( x.name + " " + JSON.stringify( extra || {} ) + ": " + F( seconds, 1 ) + " s, factor " + maps.factor + ", " +
        result.lattices.length + " lattice(s) accepted, " + result.sources.length + " source(s); " + d.skyFits + " fit(s) with discSky" );
   return d;
}

const LatText = L => "K " + F( L.K, 1 ) + ", disc " + F( L.discRadius, 1 ) + ", centre (" + F( L.patternCentre.x, 1 ) + ", " +
                     F( L.patternCentre.y, 1 ) + "), z " + F( L.z ) + ", " + F( Ratio( L ), 2 ) + " times its null" +
                     ((L.retryStep !== undefined) ? ", step " + L.retryStep : "");

function RetryText( d )
{
   const r = d.result.retry;
   if ( r === undefined || r === null )
      return "no retry";
   const sky = r.discSky;
   let t = "steps " + JSON.stringify( r.steps.map( e => [ e.step, +F( e.z ), (e.ratio !== undefined) ? +F( e.ratio ) : null, e.accepted,
                                                           +F( e.seconds, 1 ) ] ) );
   if ( sky !== undefined )
      t += "; step 3: " + (sky.ran ? "ran" : "not run") + ", estimated " + F( sky.estimate, 1 ) + " s a star (max " + sky.max + ")" +
           (sky.accepted ? ", accepted" : "") + ((sky.band !== null) ? ", a candidate K " + F( sky.band.K, 1 ) + " ratio " +
                                                 F( sky.band.ratio ) : "");
   if ( r.skipped !== undefined )
      t += "; skipped (about " + F( r.skipped.seconds, 0 ) + " s)";
   t += "; cells " + F( r.cells, 3 ) + (r.suggested ? " (suggested)" : "");
   return t;
}

const Accepted = d => d.result.lattices.filter( L => L.accepted && L.forced !== true );
const s_times = [];

// [Search harder]'s pipeline option (MLRDialog's searchHarder()): the only
// way the step runs since D150's fallback
const HARDER = { secondPass: "force" };

function Times( name, d )
{
   const r = d.result.retry;
   if ( r === undefined || r === null || r.discSky === undefined || !r.discSky.ran )
      return;
   for ( const e of r.steps.filter( q => q.step === 3 ) )
      s_times.push( { name, estimate: r.discSky.estimate, seconds: e.seconds } );
}

// ----------------------------------------------------------------------------
// 1. The retry's step 3 on the six masters
// ----------------------------------------------------------------------------

// The 2027-01-01 battery: on SII the search by edges (D339) finds the pattern
// at the first detection, before any step of the retry: here it is off, or
// the steps would not be reached
const NO_EDGES = { edgeSearch: false };

if ( Wanted( "retry" ) )
   for ( const filter of FILTERS )
   {
      const before = (filter === "SII") ? NO_EDGES : {};
      const x = M42( filter );
      if ( x === null )
      {
         Row( "The retry's step 3", filter, null, "not run: R31_DIR or the file is not there" );
         continue;
      }
      const d = Detect( x, before );
      Times( filter, d );
      // the defaults: the step not run by itself, its line offering
      // [Search harder] (no retry when a pattern was found before it)
      const r = d.result.retry;
      const retried = r !== undefined && r !== null && r.discSky !== undefined;
      Row( "The retry's step 3, defaults: not run", filter,
           retried ? r.discSky.ran === false && r.discSky.ask === true && r.skipped !== undefined &&
                     Accepted( d ).every( L => L.retryStep !== 3 ) : null,
           Accepted( d ).map( LatText ).join( "; " ) + " | " + RetryText( d ) + " | " +
           C.MLRDiscSkyStatusLine( d.result.located ) + " | " + F( d.seconds, 0 ) + " s" );
      const e = Detect( x, Object.assign( {}, HARDER, before ) );
      Times( filter + " harder", e );
      Row( "The retry's step 3, [Search harder]", filter, null, Accepted( e ).map( LatText ).join( "; " ) + " | " +
           RetryText( e ) + " | " + F( e.seconds, 0 ) + " s" );
      const viaStep = Accepted( e ).filter( L => L.retryStep === 3 );
      const offer = C.MLRPipelineOfferCandidate( e.result );
      const OfferText = () => (offer !== null) ? LatText( offer ) + (offer.discSkyAsk ? " (the step's candidate)" : " (not the step's)") : "none";
      if ( filter === "SII" )
         Row( "[Search harder]: SII's pattern the step's candidate", filter,
              viaStep.length === 0 && offer !== null && offer.discSkyAsk === true && Math.abs( offer.K/9457.2 - 1 ) < 0.01,
              viaStep.length + " accepted through the step; the offer: " + OfferText() + " [z 6.63, ratio 76, K 9477.5, disc 585.0]" );
      else
         Row( "[Search harder]: nothing accepted through the step", filter, viaStep.length === 0,
              viaStep.length + " accepted through the step; the offer: " + OfferText() );
   }

if ( Wanted( "retry" ) && FILTERS.indexOf( "SII" ) >= 0 )
{
   const x = M42( "SII", { nebulaRetryAuto: true }, "auto" );
   if ( x !== null )
   {
      // (nebulaRetryAuto is a pipeline option: through the plan's pipeline)
      x.plan.pipeline = Object.assign( {}, x.plan.pipeline, { nebulaRetryAuto: true } );
      const d = Detect( x, NO_EDGES );
      const r = d.result.retry;
      const at2 = r !== undefined && r.steps.some( e => e.step === 2 && e.accepted );
      Row( "SII, the cells used (nebulaRetryAuto)", "SII", at2 && (r.discSky === undefined) && d.skyFits === 0,
           Accepted( d ).map( LatText ).join( "; " ) + " | " + RetryText( d ) + " [step 2: z 8.36, ratio 84, K 9443.6]" );
   }
}

// ----------------------------------------------------------------------------
// 2. Step 3 with a drawn area
// ----------------------------------------------------------------------------

if ( Wanted( "area" ) )
   for ( const filter of [ "OIII", "Ha" ].filter( f => FILTERS.indexOf( f ) >= 0 ) )
   {
      const probe = M42( filter );
      if ( probe === null )
      {
         Row( "Step 3 with a drawn area", filter, null, "not run" );
         continue;
      }
      const W = probe.s.width;
      const x = M42( filter, { exclusion: { areas: [ [ 0, 0, W, 1900 ] ], cells: null } }, "rows1900" );
      const d = Detect( x, HARDER );
      Times( filter + " area", d );
      const offer = C.MLRPipelineOfferCandidate( d.result );
      const viaStep = Accepted( d ).filter( L => L.retryStep === 3 );
      if ( filter === "OIII" )
      {
         const ok = Accepted( d ).length === 0 && offer !== null && offer.discSkyBand === true && Math.abs( offer.K/9352.1 - 1 ) < 0.02 &&
                    Near( offer.patternCentre, 1371.6, 2494.2, 30 );
         let forced = "";
         if ( offer !== null )
         {
            const wanted = C.MLRPipelineApplyForced( d.result, C.MLRNewAdjust( { forced: [ [ offer.star.x, offer.star.y ] ] } ),
                                                     x.s.width, x.s.height );
            forced = "; [Remove anyway] takes " + ((wanted.length === 1 && wanted[0] === offer) ? "it" : "another") + " (discSky " +
                     (wanted.length > 0 ? wanted[0].discSky : "-") + ")";
         }
         Row( "Step 3 with a drawn area: OIII's candidate", filter, ok,
              ((offer !== null) ? LatText( offer ) + (offer.discSkyBand ? " (the step's candidate)" : " (not the step's)") : "nothing offered") +
              " [K 9352.1, centre (1371.6, 2494.2), z 9.95, ratio 5.70]; " + Accepted( d ).length + " accepted" + forced + " | " +
              RetryText( d ) + " | " + ((offer !== null && offer.discSkyBand) ? C.MLRDiscSkyCandidateLine( offer ) : "") );
      }
      else
         Row( "Step 3 with a drawn area: H-alpha", filter, viaStep.length === 0,
              Accepted( d ).length + " accepted [the false K 3919 at 5.88, refused]; the offer: " +
              ((offer !== null) ? LatText( offer ) : "none") + " | " + RetryText( d ) );
   }

// ----------------------------------------------------------------------------
// 3. Step 3 after Use suggested area (M11k's three steps)
// ----------------------------------------------------------------------------

if ( Wanted( "suggested" ) )
   for ( const filter of FILTERS )
   {
      const f = path.join( OUT, "r35", "detect", "cropped-" + filter + "-cb.json" );
      if ( M42( filter ) === null || !fs.existsSync( f ) )
      {
         Row( "Step 3 after Use suggested area", filter, null, "not run: the master or R35's rectangles are not there" );
         continue;
      }
      const areas = JSON.parse( fs.readFileSync( f, "utf8" ) ).areas;
      const x = M42( filter, { focalRatio: 7.94, exclusion: { areas, cells: null } }, "cb" );
      const d = Detect( x, HARDER );
      Times( filter + " cb", d );
      const viaStep = Accepted( d ).filter( L => L.retryStep === 3 );
      const offer = C.MLRPipelineOfferCandidate( d.result );
      Row( "Step 3 after Use suggested area", filter, (filter === "SII") ? null : viaStep.length === 0,
           Accepted( d ).map( LatText ).join( "; " ) + " (" + viaStep.length + " through the step); refused " + d.result.noSource.length +
           "; the offer: " + ((offer !== null) ? LatText( offer ) + (offer.discSkyBand ? " (the step's candidate)" : "") : "none") +
           " | " + RetryText( d ) + " | " + F( d.seconds, 0 ) + " s" );
   }

// ----------------------------------------------------------------------------
// 4. Time
// ----------------------------------------------------------------------------

for ( const t of s_times )
   Row( "Time of step 3", t.name, null, "estimated " + F( t.estimate, 1 ) + " s, took " + F( t.seconds, 1 ) + " s (" +
        F( t.seconds/Math.max( t.estimate, 1e-9 ), 2 ) + " times)" );

// ----------------------------------------------------------------------------
// 5. Unchanged: the samples
// ----------------------------------------------------------------------------

if ( Wanted( "unchanged" ) )
{
   const names = Object.keys( JSON.parse( fs.readFileSync( path.join( __dirname, "samples.json" ), "utf8" ) ).samples );
   for ( const name of names )
   {
      const x = Sample( name );
      if ( x === null )
      {
         Row( "Unchanged", name, null, "not run: the file is not there" );
         continue;
      }
      const d = Detect( x, {} );
      const r = d.result.retry;
      Row( "Unchanged", name, Accepted( d ).length > 0 && (r === undefined || r === null || r.discSky === undefined) && d.skyFits === 0,
           Accepted( d ).length + " accepted, " + ((r === undefined || r === null) ? "no retry" : RetryText( d )) + ", " + d.skyFits +
           " fit(s) with discSky, " + F( d.seconds, 0 ) + " s" );
   }
}

Log( "done in " + F( (Date.now() - T0)/1000, 0 ) + " s; " + report.rows.filter( r => r.pass === false ).length + " failed" );

// ----------------------------------------------------------------------------
// EOF score-m11i.js - Released 2026-12-05
