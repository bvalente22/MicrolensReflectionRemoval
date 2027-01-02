// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness (not shipped)
// ----------------------------------------------------------------------------
// score-m11t.js - Released 2026-12-06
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
 * The rows of design section 9.3 (x) for milestone M11t (revision 8.26,
 * design 7.37: in a colour image a lattice needs a channel, and its turned
 * null is solved on weights of its own), through the built pipeline in
 * Node. Holds no data and no path: the cropped M42-field masters are read
 * from the folder named by R31_DIR, the uncropped ones from R35_DIR
 * (. tests/local/r37/r37-env.sh sets both), the other images by their
 * names in tests/local/samples.json. Each image is searched at its
 * defaults twice, with the built core and under MLRRegressionOptions(
 * "m11s" ) (commit 23741e0's acceptance), and the two results compared.
 * R44's values (design 7.37) are the reference. Everything written goes to
 * tests/local/output/m11t/ (git-ignored).
 *
 *    node tests/local/score-m11t.js [rows=x1,...,x5] [images=sirius,crop:SII,...] [reuse=1] [tag=t]
 *
 * Each image's comparison is written to m11t/node/<image>.json; reuse=1
 * reads the records instead of searching again (so the images can be
 * split over processes with images= and the rows read at the end).
 *
 *  x1 Sirius: the lattice, its channel and the ghosts as under the level
 *     (K 5509.7, z 13.36); nullOwn and channel true; 5.02 times the larger
 *     null (today's ratio 5.28); the best channel's margin 2.00.
 *  x2 IC2220 and its two pier-side stacks, the contributed H-alpha and
 *     OIII masters and their seeded variants: every result the same to the
 *     last bit as under the level (mono: no nullScoreOwn).
 *  x3 The six cropped and the six uncropped M42-field masters (f/7.95
 *     typed), at the defaults: the same to the last bit as under the level
 *     (nothing accepted; the same candidates and offers).
 *  x4 Sirius declared starless (imageFlagsGiven): accepted about the patch,
 *     5.03 on own weights; its refit about the fitted source 4.10; the
 *     channel's margin 2.02 and 1.90 (recorded).
 *  x5 The own-weights null's time on Sirius under 5 % of the search (R44:
 *     4.5 s beside a fit of 149 s).
 *
 * Writes tests/local/output/scores-m11t.txt and scores-m11t.json.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );

const ROOT = path.resolve( __dirname, "..", ".." );
const OUT = path.join( __dirname, "output" );
const M11T = path.join( OUT, "m11t" );
fs.mkdirSync( path.join( M11T, "node" ), { recursive: true } );

const args = {};
for ( const a of process.argv.slice( 2 ) )
{
   const m = /^([A-Za-z0-9]+)=(.*)$/.exec( a );
   if ( m !== null )
      args[m[1]] = m[2];
}
const TAG = args.tag || "t";
const ROWS = (args.rows || "x1,x2,x3,x4,x5").split( "," );
const Wanted = r => ROWS.indexOf( r ) >= 0;
const FILTERS = [ "Ha", "OIII", "SII", "Red", "Green", "Blue" ];
const MASTERS = [].concat( FILTERS.map( f => "crop:" + f ), FILTERS.map( f => "full:" + f ) );
const MONO = [ "ic2220", "ic2220EastApr", "ic2220SynFlip", "ha", "oiii", "haSeeded", "oiiiSeeded" ];
const IMAGES = args.images ? args.images.split( "," ) : [ "sirius", "sirius:starless" ].concat( MONO, MASTERS );
const lines = [];
const T0 = Date.now();
const SUFFIX = (TAG === "t") ? "" : "-" + TAG;
function Log( text )
{
   const line = "[" + ((Date.now() - T0)/1000).toFixed( 0 ) + " s] " + text;
   lines.push( line );
   console.log( line );
   fs.writeFileSync( path.join( OUT, "scores-m11t" + SUFFIX + ".txt" ), lines.join( "\n" ) + "\n" );
}
const report = { rows: [] };
function Row( row, sample, pass, text )
{
   report.rows.push( { row, sample, pass, text } );
   Log( (pass === null ? "      " : pass ? "PASS  " : "FAIL  ") + row + " | " + sample + " | " + text );
   fs.writeFileSync( path.join( OUT, "scores-m11t" + SUFFIX + ".json" ), JSON.stringify( report, null, 1 ) );
}

const F = ( x, d ) => (typeof x === "number" && x === x) ? x.toFixed( d === undefined ? 2 : d ) : "-";
const SafeName = name => name.replace( /[^A-Za-z0-9_.-]/g, "_" );
const NONE = { corrected: false, mask: null, grid: false };

// ----------------------------------------------------------------------------
// The core (a copy of the working tree's) and the images
// ----------------------------------------------------------------------------

function CopyCore()
{
   const dir = path.join( M11T, "core-m11t-" + TAG );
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

const NEED_RUN = args.reuse !== "1" || IMAGES.some( n => !fs.existsSync( path.join( M11T, "node", SafeName( n ) + ".json" ) ) );
let C = null;
let XISF = null;
// every fit's lattices (in call order) and the time of the own-weights null
// in each finish (MLRLatticeFinish()'s robust solves 2 to 8, made only when
// the rule runs; read from outside, the core reads no clock)
const s_fits = [];
let s_ownSeconds = 0;
if ( NEED_RUN )
{
   const core = CopyCore();
   C = require( path.join( core, "tools", "pjsr-node.js" ) ).Load( path.join( core, "tests", "local", "node-entry.js" ) ).context;
   XISF = require( path.join( ROOT, "tools", "xisf-node.js" ) );
   Log( "core " + path.relative( ROOT, core ) );
   const fit0 = C.MLRFitLattice;
   C.MLRFitLattice = function( maps, options )
   {
      const r = fit0.apply( this, arguments );
      const o = options || {};
      s_fits.push( { initial: o.initial !== undefined && o.initial !== null, fitSource: o.fitSource === true, factor: maps.factor,
                     lattices: r.lattices } );
      return r;
   };
   const solve0 = C.MLRLatticeRobustSolve;
   let inFinish = null;
   C.MLRLatticeRobustSolve = function()
   {
      const t = process.hrtime.bigint();
      const r = solve0.apply( this, arguments );
      if ( inFinish !== null )
         inFinish.push( Number( process.hrtime.bigint() - t )/1e9 );
      return r;
   };
   const finish0 = C.MLRLatticeFinish;
   C.MLRLatticeFinish = function()
   {
      const outer = inFinish;
      inFinish = [];
      let L;
      try
      {
         L = finish0.apply( this, arguments );
      }
      finally
      {
         const times = inFinish;
         inFinish = outer;
         if ( L !== undefined && typeof L.nullScoreOwn === "number" )
            for ( let k = 1; k <= 7 && k < times.length; ++k )
               s_ownSeconds += times[k];
      }
      return L;
   };
}

function ReadFile( file )
{
   const header = XISF.ReadXISFHeader( file );
   const image = header.images[0];
   const channels = [];
   for ( let c = 0; c < image.channels; ++c )
      channels.push( XISF.ReadXISFChannel( file, image, c ) );
   return { config: {}, file, image, channels, width: image.width, height: image.height };
}

function MasterFile( set, filter )
{
   const name = (set === "crop") ? "R31_DIR" : "R35_DIR";
   const d = process.env[name];
   if ( !d )
      throw new Error( "set " + name + " (. tests/local/r37/r37-env.sh)" );
   const dir = path.isAbsolute( d ) ? d : path.join( ROOT, "Sample Images", d );
   const f = fs.readdirSync( dir ).filter( n => n.indexOf( "FILTER-" + filter + "_" ) >= 0 && /\.xisf$/i.test( n ) &&
                                                (set === "crop" || !/autocrop/i.test( n )) );
   if ( f.length !== 1 )
      throw new Error( "no single " + set + " file for filter " + filter + " (" + f.length + ")" );
   return path.join( dir, f[0] );
}

function ReadImage( name )
{
   const p = name.split( ":" );
   if ( p[0] === "crop" || p[0] === "full" )
      return Object.assign( ReadFile( MasterFile( p[0], p[1] ) ), { name, focalRatio: 7.95 } );
   const config = JSON.parse( fs.readFileSync( path.join( __dirname, "samples.json" ), "utf8" ) ).samples[p[0]];
   if ( config === undefined )
      throw new Error( "unknown sample " + p[0] );
   const s = ReadFile( path.join( ROOT, config.file ) );
   s.config = config;
   return Object.assign( s, { name, focalRatio: 0, starless: p[1] === "starless" } );
}

function PlanOf( s )
{
   const props = (s.image.properties || []).filter( p => typeof p.value === "string" || typeof p.value === "number" ||
                                                          typeof p.value === "boolean" );
   const history = [];
   for ( const p of props )
      if ( p.id === "PixInsight:ProcessingHistory" )
         for ( const id of C.MLRHistoryIdsFromXML( p.value ) )
            history.push( id );
   const planOptions = {};
   if ( s.config.train !== undefined )
      planOptions.trains = C.MLRSeedOpticalTrains().concat( [ C.MLRNewOpticalTrain( s.config.train ) ] );
   if ( s.config.pipeline !== undefined )
      planOptions.pipeline = JSON.parse( JSON.stringify( s.config.pipeline ) );
   if ( s.focalRatio > 0 )
      planOptions.focalRatio = s.focalRatio;
   return C.MLRPlanRun( {
      width: s.width, height: s.height, channelCount: s.channels.length, colour: s.channels.length > 1,
      keywords: s.image.keywords.map( k => ( { name: k.name, value: k.value, comment: k.comment } ) ),
      properties: props.map( p => ( { id: p.id, value: p.value } ) ), history }, planOptions );
}

// ----------------------------------------------------------------------------
// The comparison
// ----------------------------------------------------------------------------

/*
 * The first difference of two values to the last bit (Object.is on numbers,
 * typed arrays element by element), functions and the keys in skip (at any
 * depth) left out; null when there is none.
 */
function FirstDifference( a, b, where, seen, skip )
{
   if ( typeof a === "function" && typeof b === "function" )
      return null;
   if ( typeof a !== "object" || a === null || typeof b !== "object" || b === null )
      return Object.is( a, b ) ? null : where + ": " + String( a ).slice( 0, 60 ) + " vs " + String( b ).slice( 0, 60 );
   if ( seen.has( a ) )
      return (seen.get( a ) === b) ? null : where + ": shared differently";
   seen.set( a, b );
   if ( ArrayBuffer.isView( a ) || Array.isArray( a ) )
   {
      if ( a.length !== b.length )
         return where + ": length " + a.length + " vs " + b.length;
      for ( let i = 0; i < a.length; ++i )
      {
         const d = FirstDifference( a[i], b[i], where + "[" + i + "]", seen, skip );
         if ( d !== null )
            return d;
      }
      return null;
   }
   const keys = Object.keys( a ).filter( k => skip.indexOf( k ) < 0 );
   const other = Object.keys( b ).filter( k => skip.indexOf( k ) < 0 );
   if ( keys.join( "," ) !== other.join( "," ) )
      return where + ": keys " + keys.join( "," ) + " vs " + other.join( "," );
   for ( const k of keys )
   {
      const d = FirstDifference( a[k], b[k], where + "." + k, seen, skip );
      if ( d !== null )
         return d;
   }
   return null;
}

// a channel's margin to its own test (R44)
function Margin( pc )
{
   return Math.min( pc.templateZ/5, (pc.nullScore > 0) ? pc.templateScore/(3*pc.nullScore) : Infinity,
                    (pc.templateNullRms > 0) ? pc.templateScale/(5*pc.templateNullRms) : Infinity );
}

// a lattice as the record keeps it
function LatticeOf( L, fit )
{
   return { id: L.id, K: L.K, z: L.z, accepted: L.accepted === true, forced: L.forced === true, score: L.score, nullScore: L.nullScore,
            nullScoreOwn: (typeof L.nullScoreOwn === "number") ? L.nullScoreOwn : null, acceptance: L.acceptance,
            ratio: L.score/L.nullScore, own: (typeof L.nullScoreOwn === "number") ? L.score/Math.max( L.nullScore, L.nullScoreOwn ) : null,
            channels: (L.perChannel || []).filter( pc => pc.accepted ).map( pc => pc.channel ),
            margins: (L.perChannel || []).map( pc => +Margin( pc ).toFixed( 4 ) ),
            fit: (fit !== undefined) ? { initial: fit.initial, fitSource: fit.fitSource, factor: fit.factor } : null,
            sourceFitted: L.sourceFitted === true };
}

/*
 * One search at the defaults (level: under MLRRegressionOptions( "m11s" )):
 * { result, seconds, ownSeconds, fits }.
 */
function Search( s, level )
{
   const plan = PlanOf( s );
   let options = Object.assign( {}, plan.pipeline );
   if ( s.starless === true )
      options.imageFlagsGiven = Object.assign( {}, options.imageFlagsGiven || {}, { starless: true } );
   options.ghostLevel = false; // D326 (design 7.54) came later
   if ( level )
      options = C.MLRRegressionOptions( "m11s", Object.assign( {}, options, { fitOptions: Object.assign( {}, options.fitOptions || {} ) } ) );
   else
   {
      // D292 and D293 (design 7.39, 7.40) came later: off, as the level has
      // them; so are the detection's steps since then (the 2027-01-01
      // battery: D339, D345, D346, D353, D360, D371, D372, D374)
      options = Object.assign( {}, options, { edgeSearch: false, jointFollows: false, sameSurfaces: false, ghostPair: false,
                                              sizeTries: false, brightScan: false } );
      options.fitOptions = Object.assign( {}, options.fitOptions || {}, { vanesBeside: false, vanesFromProfile: false,
                                                                          reflectionEvidence: false, fitTurn: false } );
   }
   s_fits.length = 0;
   s_ownSeconds = 0;
   const t = process.hrtime.bigint();
   const maps = C.MLRBuildMaps( s.channels, s.width, s.height, plan.pipeline.factor );
   const result = C.MLRRunPipeline( s.channels, s.width, s.height, Object.assign( {}, options, { maps, outputs: NONE } ) );
   const seconds = Number( process.hrtime.bigint() - t )/1e9;
   return { result, seconds, ownSeconds: s_ownSeconds, fits: s_fits.slice() };
}

const ResultOf = r => ( { sources: r.sources, lattices: r.lattices, allLattices: r.allLattices, report: r.report, noSource: r.noSource,
                          warnings: r.warnings, candidates: r.located.candidates, retry: r.located.retry || null,
                          imageFlags: r.imageFlags } );

function Compare( s )
{
   const a = Search( s, false );
   const offerA = C.MLRPipelineOfferCandidate( a.result );
   const needA = (offerA !== null) ? C.MLRPipelineCandidateNeed( offerA ) : null;
   const b = Search( s, true );
   const offerB = C.MLRPipelineOfferCandidate( b.result );
   const needB = (offerB !== null) ? C.MLRPipelineCandidateNeed( offerB ) : null;
   const whole = FirstDifference( ResultOf( a.result ), ResultOf( b.result ), "result", new Map(), [] );
   // (the seven solves add to a source fit's counted work, sources[].fit.work: M11s)
   const lattice = FirstDifference( ResultOf( a.result ), ResultOf( b.result ), "result", new Map(), [ "nullScoreOwn", "acceptance", "work" ] );
   const WorkOf = r => r.sources.map( q => (q.fit !== undefined && q.fit !== null && q.fit.work !== undefined) ? q.fit.work : null );
   const ghosts = FirstDifference( a.result.sources.map( q => q.ghosts || [] ), b.result.sources.map( q => q.ghosts || [] ), "ghosts", new Map(), [] );
   const rec = {
      image: s.name, width: s.width, height: s.height, channels: s.channels.length, seconds: a.seconds, secondsLevel: b.seconds,
      ownSeconds: a.ownSeconds, whole, lattice, ghosts, work: WorkOf( a.result ), workLevel: WorkOf( b.result ),
      offer: (offerA !== null) ? { K: offerA.K, z: offerA.z, need: needA } : null,
      offerLevel: (offerB !== null) ? { K: offerB.K, z: offerB.z, need: needB } : null,
      accepted: a.result.lattices.filter( L => L.accepted && L.forced !== true ).map( L => LatticeOf( L ) ),
      acceptedLevel: b.result.lattices.filter( L => L.accepted && L.forced !== true ).map( L => LatticeOf( L ) ),
      // every lattice the colour rules judged (or, in mono, none)
      judged: [].concat( ...a.fits.map( f => f.lattices.filter( L => L.acceptance !== undefined &&
                                                                     (L.acceptance.nullOwn !== undefined || L.acceptance.channel !== undefined) )
                                                       .map( L => LatticeOf( L, f ) ) ) ),
      anyOwn: a.fits.some( f => f.lattices.some( L => L.nullScoreOwn !== undefined ) )
   };
   return rec;
}

function RecordOf( name )
{
   const file = path.join( M11T, "node", SafeName( name ) + ".json" );
   if ( args.reuse === "1" && fs.existsSync( file ) )
      return JSON.parse( fs.readFileSync( file, "utf8" ) );
   const s = ReadImage( name );
   const r = Compare( s );
   fs.writeFileSync( file, JSON.stringify( r, null, 1 ) );
   Log( name + ": " + s.width + " x " + s.height + " x " + s.channels.length + ", search " + F( r.seconds, 1 ) + " s (level " +
        F( r.secondsLevel, 1 ) + " s), own-weights null " + F( r.ownSeconds, 2 ) + " s; accepted " + r.accepted.length + " (level " +
        r.acceptedLevel.length + "); whole " + (r.whole === null ? "the same" : r.whole) );
   return r;
}

const records = {};
for ( const name of IMAGES )
{
   try
   {
      records[name] = RecordOf( name );
   }
   catch ( x )
   {
      Log( "FAIL " + name + ": " + String( x ) );
   }
   if ( typeof global.gc === "function" )
      global.gc();
}

const Main = r => (r.accepted.length > 0) ? r.accepted[0] : null;

// the first source fit's counted work against the level's (M11s: the seven
// solves are the fit's own work)
function WorkChange( r )
{
   const w = (r.work || [])[0];
   const v = (r.workLevel || [])[0];
   if ( !w || !v )
      return "not recorded";
   const P = k => ((w[k]/v[k] - 1)*100).toFixed( 1 ) + " %";
   return "solve " + P( "solve" ) + ", system " + P( "system" ) + ", basis " + P( "basis" ) + ", scan " +
          (JSON.stringify( w.scan ) === JSON.stringify( v.scan ) ? "the same" : "differs");
}

// ----------------------------------------------------------------------------
// x1 Sirius
// ----------------------------------------------------------------------------

if ( Wanted( "x1" ) && records.sirius !== undefined )
{
   const r = records.sirius;
   const L = Main( r );
   const M = (r.acceptedLevel.length > 0) ? r.acceptedLevel[0] : null;
   const pass = L !== null && M !== null && r.lattice === null && r.ghosts === null && r.accepted.length === r.acceptedLevel.length &&
                L.acceptance.nullOwn === true && L.acceptance.channel === true && JSON.stringify( L.channels ) === JSON.stringify( M.channels );
   Row( "x1", "sirius", pass, (L === null) ? "nothing accepted" :
        "K " + F( L.K, 1 ) + " [5509.7], z " + F( L.z ) + " [13.36]; " + F( L.own ) + " times the larger null [5.02], today's " + F( L.ratio ) +
        " [5.28]; channels " + JSON.stringify( L.channels ) + " (level " + JSON.stringify( M ? M.channels : null ) + "); best margin " +
        F( Math.max( ...L.margins ) ) + " [2.00]; lattices and ghosts as under the level: " + (r.lattice === null ? "yes" : r.lattice) +
        ", " + (r.ghosts === null ? "yes" : r.ghosts) + "; whole result: " + (r.whole === null ? "the same" : r.whole.slice( 0, 80 )) +
        "; the source fit's work " + WorkChange( r ) );
}

// ----------------------------------------------------------------------------
// x2, x3 Mono: the same to the last bit
// ----------------------------------------------------------------------------

for ( const [ row, list ] of [ [ "x2", MONO ], [ "x3", MASTERS ] ] )
{
   if ( !Wanted( row ) )
      continue;
   for ( const name of list )
   {
      const r = records[name];
      if ( r === undefined )
         continue;
      const pass = r.whole === null && !r.anyOwn && JSON.stringify( r.offer ) === JSON.stringify( r.offerLevel );
      Row( row, name, pass, (r.whole === null ? "the same to the last bit" : "differs: " + r.whole) + "; accepted " + r.accepted.length +
           (r.accepted.length > 0 ? " (K " + r.accepted.map( q => F( q.K, 1 ) ).join( ", " ) + ")" : "") + "; offer " +
           (r.offer !== null ? "K " + F( r.offer.K, 1 ) + " z " + F( r.offer.z ) + ": " + r.offer.need : "none") +
           (r.anyOwn ? "; a nullScoreOwn in mono" : "") + "; " + F( r.seconds, 0 ) + " s" );
   }
}

// ----------------------------------------------------------------------------
// x4 Sirius declared starless
// ----------------------------------------------------------------------------

if ( Wanted( "x4" ) && records["sirius:starless"] !== undefined )
{
   const r = records["sirius:starless"];
   const L = Main( r );
   const judged = r.judged.map( q => (q.fit.initial ? "refit" : (q.fit.fitSource ? "patch" : "star")) + " K " + F( q.K, 1 ) + " " +
                                      F( q.own ) + " on own weights (" + F( q.ratio ) + " today), best margin " + F( Math.max( ...q.margins ) ) +
                                      (q.accepted ? "" : " REFUSED") );
   const pass = L !== null && r.accepted.length === r.acceptedLevel.length && r.lattice === null &&
                r.judged.every( q => q.accepted || q.acceptance.z !== true );
   Row( "x4", "sirius:starless", pass, (L === null ? "nothing accepted" : "accepted K " + F( L.K, 1 ) + ", " + F( L.own ) + " on own weights") +
        " (level " + r.acceptedLevel.length + " accepted); the colour lattices judged: " + judged.join( "; " ) +
        " [R44: patch 5.03, refit 4.10; margins 2.02, 1.90]; as under the level but the new fields: " + (r.lattice === null ? "yes" : r.lattice) );
}

// ----------------------------------------------------------------------------
// x5 The own-weights null's time on Sirius
// ----------------------------------------------------------------------------

if ( Wanted( "x5" ) && records.sirius !== undefined )
{
   const r = records.sirius;
   const share = r.ownSeconds/r.seconds;
   Row( "x5", "sirius", share < 0.05, "the own-weights null " + F( r.ownSeconds, 1 ) + " s in a search of " + F( r.seconds, 0 ) + " s (" +
        F( 100*share, 1 ) + " %; under the level " + F( r.secondsLevel, 0 ) + " s) [R44: 4.5 s beside a fit of 149 s]" );
}

Log( "done" );

// ----------------------------------------------------------------------------
// EOF score-m11t.js - Released 2026-12-06
