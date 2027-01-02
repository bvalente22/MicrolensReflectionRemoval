// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness (not shipped)
// ----------------------------------------------------------------------------
// score-m11g.js - Released 2026-12-02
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
 * The rows of design section 9.3 (n) (revision 8.15, milestone M11g: bright
 * nebula, a flat-topped star, the missing focal ratio), through the built
 * pipeline in Node. Holds no data and no path: the M42-field masters are
 * read through the local harness of R31 (tests/local/r31/, git-ignored; the
 * data folder is named by the environment variable R31_DIR), the eight
 * samples through R29's reader of tests/local/samples.json, and everything
 * written goes to tests/local/output/ (git-ignored).
 *
 *    node tests/local/score-m11g.js [core=<dir>] [from=6df7c24]
 *         [rows=sii,area,broadband,narrow,unchanged,pictures]
 *         [samples=<row 6's samples, comma-separated; all eight by default>]
 *
 * 1. SII, the focal ratio given (f/7.95): nothing at the first attempt; the
 *    retry suggests the automatic area (the null check's fallback, design
 *    7.28); Use suggested area (MLRRetrySuggestedAreas()) and Detect again:
 *    accepted, K within 0.5 % of 9457.2, the disc within 3 % of 574.5, the
 *    centre within 6 px of (1349.0, 2506.7), z >= 6; the cells' share
 *    recorded; nebulaRetryAuto (the retry fitting with the cells) recorded.
 * 2. SII, no focal ratio: the same path with the defaults (the second disc
 *    size off, the null check's other fallback): the area suggested and
 *    nothing accepted with it; the first attempt's z recorded; with
 *    discSizeRetry on (as first built) the acceptance at 0.060 K recorded.
 * 3. SII, a drawn area (x >= 1700, y < 1500), f/7.95: accepted at the
 *    first attempt, no retry; the finer pass recorded when it ran.
 * 4. Blue, Green, Red, f/7.95: the star at (1430.5, 2477) +- 2 px is the
 *    first star fit, its rCore 39 to 49 px; no lattice accepted (and with
 *    the area of row 3); nothing removed; Add star on it not refused.
 * 5. H-alpha, OIII, f/7.95, with the area: no lattice accepted; an
 *    acceptance is compared with SII's geometry.
 * 6. Unchanged: the eight samples against commit <from> (M11f): corrected
 *    image, mask, geometry, no retry, the star-fit lists (since M11k the
 *    current core with needSource false, the star fits without M11h's
 *    ghostEdges; the time recorded).
 * 7. Time: the detection on all fourteen, the automatic cells, the retry's
 *    fits (in rows 1 to 6).
 * 8. Pictures: SII before and after with the pattern outline; the automatic
 *    area over the image; the classes not measured (in the log).
 *
 * Writes tests/local/output/scores-m11g.txt and scores-m11g.json, and the
 * pictures under tests/local/output/m11g/.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const crypto = require( "node:crypto" );
const childProcess = require( "node:child_process" );

const ROOT = path.resolve( __dirname, "..", ".." );
const OUT = path.join( __dirname, "output" );
const M11G = path.join( OUT, "m11g" );
fs.mkdirSync( M11G, { recursive: true } );

const args = {};
for ( const a of process.argv.slice( 2 ) )
{
   const m = /^([A-Za-z0-9]+)=(.*)$/.exec( a );
   if ( m !== null )
      args[m[1]] = m[2];
}
const FROM = args.from || "6df7c24";
const ROWS = (args.rows || "sii,area,broadband,narrow,unchanged,pictures").split( "," );
const SAMPLES = (args.samples || "sirius,ic2220,ic2220EastApr,ic2220SynFlip,ha,oiii,haSub,oiiiSub").split( "," );
const lines = [];
const T0 = Date.now();
function Log( text )
{
   const line = "[" + ((Date.now() - T0)/1000).toFixed( 0 ) + " s] " + text;
   lines.push( line );
   console.log( line );
   fs.writeFileSync( path.join( OUT, "scores-m11g.txt" ), lines.join( "\n" ) + "\n" );
}
const report = { rows: [], times: {} };
function Row( row, sample, pass, text )
{
   report.rows.push( { row, sample, pass, text } );
   Log( (pass === null ? "      " : pass ? "PASS  " : "FAIL  ") + row + " | " + sample + " | " + text );
   fs.writeFileSync( path.join( OUT, "scores-m11g.json" ), JSON.stringify( report, null, 1 ) );
}

// ----------------------------------------------------------------------------
// The cores: the working tree's (a copy) and the commit's
// ----------------------------------------------------------------------------

function CopyCore()
{
   if ( args.core )
      return path.resolve( args.core );
   const dir = path.join( M11G, "core-m11g" );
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

function CommitCore( rev )
{
   const dir = path.join( M11G, "core-" + rev );
   if ( fs.existsSync( path.join( dir, "tests", "local", "node-entry.js" ) ) )
      return dir;
   fs.mkdirSync( dir, { recursive: true } );
   const tar = path.join( dir, "snapshot.tar" );
   childProcess.execFileSync( "git", [ "-C", ROOT, "archive", "--format=tar", "-o", tar, rev, "src", "tools", "tests/local/node-entry.js",
                                       "tests/local/MLRLatency.js" ] );
   childProcess.execFileSync( "tar", [ "-xf", "snapshot.tar" ], { cwd: dir } );
   fs.rmSync( tar );
   return dir;
}

const LoadCoreAt = dir => require( path.join( dir, "tools", "pjsr-node.js" ) ).Load( path.join( dir, "tests", "local", "node-entry.js" ) ).context;
const core = CopyCore();
Log( "core " + path.relative( ROOT, core ) );
const C = LoadCoreAt( core );
const PNG = require( path.join( ROOT, "tools", "png-node.js" ) );

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

const NONE = { corrected: false, mask: null, grid: false };
const F = ( x, d ) => (typeof x === "number" && x === x) ? x.toFixed( d === undefined ? 2 : d ) : "-";

/*
 * The detection with the plan's pipeline options and extra; the automatic
 * cells timed through the core's MLRNebulaCells().
 */
function Detect( K, s, plan, extra, outputs )
{
   const maps = K.MLRBuildMaps( s.channels, s.width, s.height, plan.pipeline.factor );
   const cellSeconds = [];
   const cells = K.MLRNebulaCells;
   if ( typeof cells === "function" )
      K.MLRNebulaCells = function()
      {
         const t = process.hrtime.bigint();
         const r = cells.apply( this, arguments );
         cellSeconds.push( Number( process.hrtime.bigint() - t )/1e9 );
         return r;
      };
   const options = Object.assign( {}, plan.pipeline, extra || {}, { maps, outputs: outputs || NONE } );
   const t = process.hrtime.bigint();
   let result;
   try
   {
      result = K.MLRRunPipeline( s.channels, s.width, s.height, options );
   }
   finally
   {
      if ( typeof cells === "function" )
         K.MLRNebulaCells = cells;
   }
   return { result, options, seconds: Number( process.hrtime.bigint() - t )/1e9, cellSeconds };
}

const StarFits = r => r.located.candidates.filter( c => c.kind === "star" || c.kind === "residue" );
// M11h (design 7.29, D143) added each star fit's ghost edges (ghostEdges,
// for a marked fit's reference point): the lists of row 6 without them
// M11s (design 7.36, D246 to D253) made the finer pass's estimate T2 from
// counted work and added the record's costModel and forceable: the record
// without them, without cheap (T2 <= 60 s, so it follows the new T2; the
// trigger and the reason say whether it decided anything), and its reason
// without the figure (the 2026-12-07 battery: Sirius and IC2220, the two
// samples with a finer-pass record, differed there only)
const StarFitsM11f = r => StarFits( r ).map( c =>
{
   const o = Object.assign( {}, c );
   delete o.ghostEdges;
   if ( o.secondPass !== undefined && o.secondPass !== null )
   {
      const p = Object.assign( {}, o.secondPass );
      delete p.T2;
      delete p.costModel;
      delete p.forceable;
      delete p.cheap;
      if ( typeof p.reason === "string" )
         p.reason = p.reason.replace( /, T2 [0-9.]+ s\)$/, ")" );
      o.secondPass = p;
   }
   return o;
} );
// the paths where two values differ (a row's words when starFits differ)
function DiffPaths( a, b, at, out )
{
   if ( out.length >= 8 )
      return out;
   if ( a !== null && b !== null && typeof a === "object" && typeof b === "object" )
   {
      for ( const k of new Set( Object.keys( a ).concat( Object.keys( b ) ) ) )
         DiffPaths( a[k], b[k], at + (Array.isArray( a ) ? "[" + k + "]" : "." + k), out );
      return out;
   }
   if ( !(a === b || (typeof a === "number" && typeof b === "number" && isNaN( a ) && isNaN( b ))) )
      out.push( at );
   return out;
}
const Accepted = r => r.lattices.filter( L => L.accepted && L.forced !== true );

function Best( r )
{
   const all = (r.allLattices || r.lattices).slice().sort( ( a, b ) => b.z - a.z );
   return (all.length > 0) ? all[0] : null;
}

function LatText( L )
{
   if ( L === null )
      return "none";
   return "K " + F( L.K, 1 ) + ", disc " + F( L.discRadius, 1 ) + ", centre (" + F( L.patternCentre.x, 1 ) + ", " +
          F( L.patternCentre.y, 1 ) + "), z " + F( L.z ) + ", null ratio " + F( L.score/L.nullScore ) + ", sumZ " + F( L.sumZ, 1 ) +
          ((L.exclusion !== undefined) ? ", area " + L.exclusion : "") +
          ((L.notMeasured !== undefined) ? ", not measured " + JSON.stringify( L.notMeasured ) : "") +
          ((L.discSizeAssumed !== undefined) ? ", disc size assumed " + L.discSizeAssumed : "");
}

function RetryText( d )
{
   const r = d.result.retry;
   if ( r === undefined )
      return "no retry";
   return "retry: cells " + ((r.cells !== null) ? (100*r.cells).toFixed( 1 ) + " %" : "none (share " +
          ((r.share !== null) ? (100*r.share).toFixed( 1 ) + " %" : "-") + ")") + ", accepted " + r.accepted + ", steps " +
          r.steps.map( p => p.step + "@" + F( p.discPerK, 4 ) + " z " + F( p.z ) + (p.accepted ? " accepted" : "") + " " +
                            F( p.seconds, 1 ) + " s" ).join( "; " ) +
          "; cells " + d.cellSeconds.map( x => x.toFixed( 2 ) + " s" ).join( ", " );
}

// a digest of nested arrays, typed arrays and plain objects (bit for bit)
function Digest( x )
{
   const h = crypto.createHash( "sha1" );
   ( function Walk( v )
   {
      if ( ArrayBuffer.isView( v ) )
      {
         h.update( "T" + v.length + ":" );
         h.update( Buffer.from( v.buffer, v.byteOffset, v.byteLength ) );
      }
      else if ( Array.isArray( v ) )
      {
         h.update( "A" + v.length + "[" );
         for ( const e of v )
            Walk( e );
         h.update( "]" );
      }
      else if ( v !== null && typeof v === "object" )
      {
         h.update( "{" );
         for ( const k of Object.keys( v ).sort() )
         {
            h.update( k + ":" );
            Walk( v[k] );
         }
         h.update( "}" );
      }
      else if ( typeof v === "number" )
         h.update( Object.is( v, -0 ) ? "-0" : String( v ) );
      else
         h.update( typeof v + ":" + String( v ) );
   } )( x );
   return h.digest( "hex" );
}

const GEOMETRY = [ "id", "sourceId", "K", "s", "theta", "discRadius", "epsilon", "patternCentre", "z", "score", "nullScore", "sumZ",
                   "accepted", "forced", "kappa", "copies" ];
const Geometry = r => r.lattices.map( L =>
{
   const o = {};
   for ( const k of GEOMETRY )
      if ( L[k] !== undefined )
         o[k] = L[k];
   return o;
} );

// ----------------------------------------------------------------------------
// The M42-field masters (R31's reader; R31_DIR names the folder)
// ----------------------------------------------------------------------------

const R31 = require( path.join( __dirname, "r31", "r31-common.js" ) );
const SII = { K: 9457.2, disc: 574.5, centre: { x: 1349.0, y: 2506.7 } };
const STAR = { x: 1430.5, y: 2477 };
const AreaOf = s => ( { areas: [ [ 1700, 0, s.width, 1500 ] ], cells: null } );
const Master = filter =>
{
   const s = R31.Read( filter );
   Log( filter + ": " + s.width + " x " + s.height + " x " + s.channels.length );
   return s;
};
const Plan = ( s, mode, extra ) => R31.PlanOf( C, s, mode, extra );
let sii = null;
let siiRatio = null;

if ( ROWS.indexOf( "sii" ) >= 0 || ROWS.indexOf( "area" ) >= 0 || ROWS.indexOf( "pictures" ) >= 0 )
   sii = Master( "SII" );

if ( ROWS.indexOf( "sii" ) >= 0 || ROWS.indexOf( "pictures" ) >= 0 )
{
   // 1. the focal ratio given: the suggestion, then Detect again with it
   const Suggested = ( mode, outputs, extra ) =>
   {
      const d = Detect( C, sii, Plan( sii, mode ), extra || {} );
      const areas = C.MLRRetrySuggestedAreas( d.result.located, sii.width, sii.height, 8 );
      const again = Detect( C, sii, Plan( sii, mode, { exclusion: { areas, cells: null } } ), extra || {}, outputs );
      const L = Accepted( again.result ).sort( ( a, b ) => b.z - a.z )[0] || null;
      const first = StarFits( d.result );
      Log( "SII " + mode + ": " + F( d.seconds, 1 ) + " s; first star fit z " + ((first.length > 0) ? F( first[0].z ) : "-") + "; " +
           RetryText( d ) );
      Log( "   suggested " + JSON.stringify( areas ) + "; Detect again " + F( again.seconds, 1 ) + " s: " + LatText( L ) + "; " +
           RetryText( again ) );
      return { d, areas, again, L, first };
   };
   // Since D339 and D371 (the 2027-01-01 battery) the first detection finds
   // the pattern by itself and suggests no area: that is the better outcome,
   // held to the same truth. The edge fit after a detection (not run here)
   // settles K and the disc; with no focal ratio the disc is a tried size
   const AtOnce = ( d, kTol, discTol ) =>
   {
      const own = Accepted( d.result ).sort( ( a, b ) => b.z - a.z )[0] || null;
      return own !== null && Accepted( d.result ).length === 1 && Math.abs( own.K/SII.K - 1 ) < kTol &&
             Math.abs( own.discRadius/SII.disc - 1 ) < discTol &&
             Math.hypot( own.patternCentre.x - SII.centre.x, own.patternCentre.y - SII.centre.y ) < 6 && own.z >= 6;
   };
   const s1 = Suggested( "dialogF", { corrected: true, mask: null, grid: false } );
   siiRatio = s1.again;
   report.times["SII f/7.95"] = s1.d.seconds;
   report.times["SII f/7.95, suggested area"] = s1.again.seconds;
   const L = s1.L;
   const ok = s1.d.result.retry !== undefined && s1.d.result.retry.suggested === true && Accepted( s1.d.result ).length === 0 &&
              s1.areas.length > 0 && L !== null && Math.abs( L.K/SII.K - 1 ) < 0.005 && Math.abs( L.discRadius/SII.disc - 1 ) < 0.03 &&
              Math.hypot( L.patternCentre.x - SII.centre.x, L.patternCentre.y - SII.centre.y ) < 6 && L.z >= 6;
   const ok1 = AtOnce( s1.d, 0.01, 0.03 );
   Row( "SII, the focal ratio given", "SII", ok || ok1, (ok1 ? "found at the first detection; " : "") + "suggested " + s1.areas.length + " rectangles; " + LatText( L ) + "; cells " +
        ((s1.d.result.retry !== undefined && s1.d.result.retry.cells !== null) ? (100*s1.d.result.retry.cells).toFixed( 1 ) + " %" : "-") );
   // the retry fitting with the cells itself (nebulaRetryAuto), for the record
   const auto = Detect( C, sii, Plan( sii, "dialogF" ), { nebulaRetryAuto: true } );
   Log( "SII f/7.95, nebulaRetryAuto: " + F( auto.seconds, 1 ) + " s; " +
        LatText( Accepted( auto.result ).sort( ( a, b ) => b.z - a.z )[0] || null ) + "; " + RetryText( auto ) );
   // 2. no focal ratio: with the defaults nothing (the second disc size is
   // off); with discSizeRetry on, for the record
   const s2 = Suggested( "dialog" );
   report.times["SII, no ratio"] = s2.d.seconds;
   report.times["SII, no ratio, suggested area"] = s2.again.seconds;
   const ok2 = AtOnce( s2.d, 0.015, 0.08 );
   Row( "SII, no focal ratio", "SII", ok2 || s2.d.result.retry !== undefined && s2.d.result.retry.suggested === true &&
        s2.areas.length > 0 && s2.L === null, (ok2 ? "found at the first detection; " : "") + "with the suggested area: " + LatText( s2.L ) + "; the first attempt's z " +
        ((s2.first.length > 0) ? F( s2.first[0].z ) : "-") );
   const s2b = Suggested( "dialog", undefined, { discSizeRetry: true } );
   const Ln = s2b.L;
   Log( "SII, no ratio, discSizeRetry on: " + LatText( Ln ) + ((Ln !== null && Ln.discSizeAssumed === 0.060 &&
        Math.abs( Ln.K/SII.K - 1 ) < 0.005) ? " (at the second size, K within 0.5 %)" : "") );
}

if ( ROWS.indexOf( "area" ) >= 0 )
{
   // 3. a drawn area
   const d = Detect( C, sii, Plan( sii, "dialogF", { exclusion: AreaOf( sii ) } ), {} );
   report.times["SII, area"] = d.seconds;
   const L = Accepted( d.result ).sort( ( a, b ) => b.z - a.z )[0] || null;
   const finer = d.result.located.candidates.filter( c => c.secondPass !== undefined )
                  .map( c => c.kind + " " + JSON.stringify( c.secondPass ).slice( 0, 200 ) );
   Log( "SII, area: " + F( d.seconds, 1 ) + " s; finer pass: " + ((finer.length > 0) ? finer.join( "; " ) : "did not run") );
   Row( "SII, a drawn area", "SII", d.result.retry === undefined && L !== null && Math.abs( L.K/SII.K - 1 ) < 0.005,
        LatText( L ) + "; " + RetryText( d ) );
}

if ( ROWS.indexOf( "broadband" ) >= 0 )
   for ( const filter of [ "Blue", "Green", "Red" ] )
   {
      // 4. the flat-topped star first; nothing accepted, nothing removed
      const s = Master( filter );
      const d = Detect( C, s, Plan( s, "dialogF" ), {}, { corrected: true, mask: null, grid: false } );
      report.times[filter] = d.seconds;
      const r = d.result;
      const first = StarFits( r )[0];
      // the saturation levels the detection measured with (2026-12-03: the
      // whole object of MLRSaturationLevels() was passed as the levels, so
      // the flat top was never found and rCore came out 7 to 9 px)
      const levels = r.located.detection.levels;
      const m = C.MLRMeasureStar( s.channels, s.width, s.height, STAR.x, STAR.y, { levels, flatTop: true } );
      const nothing = Accepted( r ).length === 0 && (r.removal === null || r.removal.changed === 0);
      const firstOk = first !== undefined && Math.hypot( first.x - STAR.x, first.y - STAR.y ) <= 2;
      Log( filter + ": " + F( d.seconds, 1 ) + " s; first star fit " + ((first !== undefined) ? "(" + F( first.x, 1 ) + ", " +
           F( first.y, 1 ) + ") z " + F( first.z ) + (first.flatTopStar ? " flat top" : "") : "none") + "; rCore " + F( m.rCore, 1 ) +
           "; best " + LatText( Best( r ) ) + "; " + RetryText( d ) );
      const a = Detect( C, s, Plan( s, "dialogF", { exclusion: AreaOf( s ) } ), {} );
      const aFirst = StarFits( a.result )[0];
      // Add star on the star
      C.MLRPipelineKeepBase( r );
      const added = C.MLRPipelineApplyMarked( s.channels, s.width, s.height, r, C.MLRNewAdjust( { added: [ [ STAR.x, STAR.y ] ] } ),
                                              d.options ).added[0];
      Row( "Blue, Green, Red", filter, firstOk && m.rCore >= 39 && m.rCore <= 49 && nothing && Accepted( a.result ).length === 0 &&
           added.status !== "refused",
           "first fit at the star " + firstOk + ", rCore " + F( m.rCore, 1 ) + "; accepted " + Accepted( r ).length + ", removed " +
           ((r.removal !== null) ? r.removal.changed : 0) + "; with the area z " + ((aFirst !== undefined) ? F( aFirst.z ) : "-") +
           ", accepted " + Accepted( a.result ).length + "; Add star " + added.status + " (z " + F( added.z ) + ")" );
   }

if ( ROWS.indexOf( "narrow" ) >= 0 )
   for ( const filter of [ "Ha", "OIII" ] )
   {
      // 5. no lattice accepted; an acceptance compared with SII's geometry
      const s = Master( filter );
      const d = Detect( C, s, Plan( s, "dialogF" ), {} );
      const a = Detect( C, s, Plan( s, "dialogF", { exclusion: AreaOf( s ) } ), {} );
      report.times[filter] = d.seconds;
      const acc = Accepted( d.result ).concat( Accepted( a.result ) );
      Log( filter + ": " + F( d.seconds, 1 ) + " s; best " + LatText( Best( d.result ) ) + "; " + RetryText( d ) );
      Log( "   with the area: best " + LatText( Best( a.result ) ) + "; " + RetryText( a ) );
      Row( "H-alpha, OIII", filter, acc.length === 0, (acc.length === 0) ? "none accepted" :
           acc.map( L => LatText( L ) + "; against SII: K " + F( 100*(L.K/SII.K - 1), 2 ) + " %, centre " +
                         F( Math.hypot( L.patternCentre.x - SII.centre.x, L.patternCentre.y - SII.centre.y ), 1 ) + " px" ).join( "; " ) );
   }

if ( ROWS.indexOf( "unchanged" ) >= 0 )
{
   // 6. the eight samples against the commit, bit for bit
   const S1 = require( path.join( __dirname, "r29", "r29-step1-common.js" ) );
   const B = LoadCoreAt( CommitCore( FROM ) );
   const OUTS = { corrected: true, mask: { mode: "normalised" }, grid: false };
   for ( const name of SAMPLES )
   {
      const s = S1.ReadSample( name );
      // M11k (design 7.7, D174): a pattern without a source is refused, which
      // takes oiiiSub's false second source out (score-m11k.js row 4); with
      // needSource false the current core is M11f's on all eight. D292 and
      // D293 (design 7.39, 7.40) draw vanes that M11f did not on the IC2220
      // samples, which have a telescope with vanes: off as well (the
      // 2026-12-25 battery); so are the steps of the detection since then
      // (the 2027-01-01 battery: D339, D345, D346, D353, D360, D371, D372,
      // D374, as MLRRegressionOptions() switches them off for every level)
      const plan = S1.PlanOf( C, s, "harness" );
      const a = Detect( C, s, plan, { needSource: false, ghostLevel: false, edgeSearch: false, jointFollows: false,
                                      sameSurfaces: false, ghostPair: false, sizeTries: false, brightScan: false, fitOptions: Object.assign( {}, plan.pipeline.fitOptions || {},
                                      { vanesBeside: false, vanesFromProfile: false, reflectionEvidence: false, fitTurn: false } ) }, OUTS );
      const b = Detect( B, s, S1.PlanOf( B, s, "harness" ), {}, OUTS );
      report.times[name] = { m11g: a.seconds, m11f: b.seconds };
      const same = {
         corrected: Digest( a.result.corrected ) === Digest( b.result.corrected ),
         mask: Digest( a.result.mask ) === Digest( b.result.mask ),
         geometry: Digest( Geometry( a.result ) ) === Digest( Geometry( b.result ) ),
         starFits: Digest( StarFitsM11f( a.result ) ) === Digest( StarFitsM11f( b.result ) ),
         noRetry: a.result.retry === undefined
      };
      // the time is recorded, not scored (2026-12-03): the two cores run one
      // after the other beside the battery's other jobs, where two runs of
      // the same path differ by 10 % (Sirius in score-m11k.js); M11g's 1 s
      // held for one quiet run of the milestone that added the paths
      const pass = Object.keys( same ).every( k => same[k] );
      Row( "Unchanged", name, pass, Object.keys( same ).map( k => k + " " + (same[k] ? "same" : "DIFFERS") ).join( ", " ) +
           (same.starFits ? "" : " (" + DiffPaths( JSON.parse( JSON.stringify( StarFitsM11f( a.result ) ) ),
                                                   JSON.parse( JSON.stringify( StarFitsM11f( b.result ) ) ), "", [] ).join( ", " ) + ")") +
           "; detection " + F( a.seconds, 1 ) + " s against " + F( b.seconds, 1 ) + " s (recorded)" );
   }
}

if ( ROWS.indexOf( "pictures" ) >= 0 && siiRatio !== null )
{
   // 8. SII before and after with the outline (Detect again with the
   // suggested area); the suggested cells
   const W = sii.width;
   const H = sii.height;
   const b = 4;
   const bw = Math.floor( W/b );
   const bh = Math.floor( H/b );
   const before = R31.Bin( sii.channels[0], W, H, b, "mean" ).data;
   const after = R31.Bin( siiRatio.result.corrected[0], W, H, b, "mean" ).data;
   const lo = R31.Percentile( before, 0.05, 7 );
   const hi = R31.Percentile( before, 0.995, 7 );
   function Grey( data )
   {
      const px = Buffer.alloc( 3*bw*bh );
      for ( let i = 0; i < bw*bh; ++i )
      {
         let v = (data[i] - lo)/(hi - lo);
         v = Math.max( 0, Math.min( 1, Math.asinh( 50*((v === v) ? v : 0) )/Math.asinh( 50 ) ) );
         px[3*i] = px[3*i + 1] = px[3*i + 2] = Math.round( 255*v );
      }
      return px;
   }
   function Outline( px )
   {
      for ( const L of Accepted( siiRatio.result ) )
         for ( const rim of C.MLRLatticeOutline( L, W, H ).rims )
            for ( let k = 0; k + 1 < rim.points.length; k += 2 )
            {
               const x = Math.round( rim.points[k]/b );
               const y = Math.round( rim.points[k + 1]/b );
               if ( x >= 0 && x < bw && y >= 0 && y < bh )
               {
                  px[3*(y*bw + x)] = 255;
                  px[3*(y*bw + x) + 1] = 200;
                  px[3*(y*bw + x) + 2] = 0;
               }
            }
      return px;
   }
   PNG.WritePNG( path.join( M11G, "sii-before.png" ), bw, bh, 3, Outline( Grey( before ) ) );
   PNG.WritePNG( path.join( M11G, "sii-after.png" ), bw, bh, 3, Outline( Grey( after ) ) );
   const ex = Detect( C, sii, Plan( sii, "dialogF" ), {} ).result.retry;
   if ( ex !== undefined && ex.area !== null )
   {
      const px = Grey( before );
      const c = ex.area;
      for ( let y = 0; y < bh; ++y )
         for ( let x = 0; x < bw; ++x )
         {
            const I = Math.floor( (b*x + 0.5)/c.size );
            const J = Math.floor( (b*y + 0.5)/c.size );
            if ( I < c.width && J < c.height && c.data[J*c.width + I] !== 0 )
            {
               const q = 3*(y*bw + x);
               px[q] = Math.round( 0.6*px[q] );
               px[q + 1] = Math.round( 0.6*px[q + 1] + 0.4*0x90 );
               px[q + 2] = Math.round( 0.6*px[q + 2] + 0.4*0xff );
            }
         }
      PNG.WritePNG( path.join( M11G, "sii-area.png" ), bw, bh, 3, px );
   }
   for ( const L of Accepted( siiRatio.result ) )
      Log( "SII " + L.id + ": classes not measured " + JSON.stringify( L.notMeasured || [] ) );
   Row( "Pictures for the owner", "SII", null, "tests/local/output/m11g/sii-before.png, sii-after.png, sii-area.png" );
}

Log( "times: " + JSON.stringify( report.times ) );
Log( "done in " + ((Date.now() - T0)/60000).toFixed( 1 ) + " min; " + report.rows.filter( r => r.pass === false ).length + " failed" );

// ----------------------------------------------------------------------------
// EOF score-m11g.js - Released 2026-12-02
