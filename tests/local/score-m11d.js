// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness (not shipped)
// ----------------------------------------------------------------------------
// score-m11d.js - Released 2026-12-02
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
 * The rows of design section 9.3 (k) (revision 8.12, milestone M11d), on the
 * private samples, with their targets and verdicts. Holds no data and no
 * path: the samples are read through the local harness (tests/local/r29/,
 * tests/local/r28/, tests/local/r27/ and tests/local/r23/, all git-ignored,
 * which hold the private paths), and everything written goes to
 * tests/local/output/ (git-ignored).
 *
 *    node tests/local/score-m11d.js [reuse=1] [time=1] [pictures=1] [core=<dir>]
 *
 * 1. The core: a copy of the working tree's src/ and tools/ in
 *    tests/local/output/r29/core-score/ (core=<dir> uses another copy; the
 *    harness never loads the working tree directly).
 * 2. The fits: each sample's fit at commit 609378a ("<sample>-m11c" in
 *    tests/local/output/r29/step1/cache/; made by r29-step1-fit.js when
 *    missing). M11d changes nothing before the interior stage, so its
 *    result is that fit with the stage run again by the copy
 *    (r29-stage.js, saved as "<sample>-m11d"; reuse=1 keeps a saved one).
 * 3. R28's line scores on half 1 (r29-score.js): the OIII and H-alpha
 *    masters at 609378a, as built now, with the Rings switch on and after
 *    Analyse (its suggestions applied).
 * 4. The analysis: the pair of the OIII master (its suggestion, its marks,
 *    its self-check) and every row with pairRule true and false; on every
 *    sample, each row's body and edge scores against 609378a's.
 * 5. IC2220: the feet's gate as built, and whether the lattice layer
 *    changed (if not, R27's sky-free rows are those of 609378a).
 * 6. time=1: the stage alone, 609378a's and this one's, one after the
 *    other. pictures=1: R28's review set (09_frame_*, 09_disc_*) for the
 *    OIII and H-alpha masters in tests/local/output/r29/pictures/.
 *
 * Writes tests/local/output/scores-m11d.txt and scores-m11d.json.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const v8 = require( "node:v8" );
const childProcess = require( "node:child_process" );

const ROOT = path.resolve( __dirname, "..", ".." );
const OUT = path.join( __dirname, "output" );
const R29 = path.join( __dirname, "r29" );
const STEP1 = path.join( OUT, "r29", "step1" );
const CACHE = path.join( STEP1, "cache" );
const PICS = path.join( OUT, "r29", "pictures" );

const args = {};
for ( const a of process.argv.slice( 2 ) )
{
   const m = /^([A-Za-z]+)=(.*)$/.exec( a );
   if ( m !== null )
      args[m[1]] = m[2];
}
const lines = [];
const T0 = Date.now();
function Log( text )
{
   const line = "[" + ((Date.now() - T0)/1000).toFixed( 0 ) + " s] " + text;
   lines.push( line );
   console.log( line );
}

// ----------------------------------------------------------------------------
// 1. The core copy
// ----------------------------------------------------------------------------

function CopyCore()
{
   if ( args.core )
      return path.resolve( args.core );
   const dir = path.join( OUT, "r29", "core-score" );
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

function Run( script, list )
{
   const t = Date.now();
   const out = childProcess.execFileSync( process.execPath, [ path.join( R29, script ) ].concat( list ),
                                          { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 } );
   Log( "   " + script + " " + list.join( " " ) + " (" + ((Date.now() - t)/1000).toFixed( 0 ) + " s)" );
   return out;
}

const Has = name => fs.existsSync( path.join( CACHE, name + ".v8" ) );
const Load = name => v8.deserialize( fs.readFileSync( path.join( CACHE, name + ".v8" ) ) );
const ScoreJson = save => JSON.parse( fs.readFileSync( path.join( STEP1, "score_" + save + ".json" ), "utf8" ) );

const core = CopyCore();
Log( "core " + path.relative( ROOT, core ) );
const C = require( path.join( core, "tools", "pjsr-node.js" ) ).Load( path.join( core, "tests", "local", "node-entry.js" ) ).context;
// the samples through the harness's reader (XISF, and FITS for the subs)
const S1 = require( path.join( R29, "r29-step1-common.js" ) );

// ----------------------------------------------------------------------------
// 2. The fits and the stage
// ----------------------------------------------------------------------------

const SAMPLES = [ "oiii", "ha", "ic2220", "sirius", "haSub", "oiiiSub" ];
const MASTERS = { oiii: "dialogF", ha: "dialogF", ic2220: "harness" };
const report = { samples: {}, rows: [] };
for ( const s of SAMPLES )
{
   if ( !Has( s + "-m11c" ) )
      Run( "r29-step1-fit.js", [ "sample=" + s, "mode=" + (MASTERS[s] || "harness"), "core=609378a", "name=" + s + "-m11c" ] );
   if ( !(args.reuse === "1" && Has( s + "-m11d" )) )
      Run( "r29-stage.js", [ "sample=" + s, "from=" + s + "-m11c", "core=" + core, "save=" + s + "-m11d" ] );
}

/*
 * A lattice's verdicts per gate, in words.
 */
function Verdicts( L )
{
   const out = { classes: [], alignment: [], feet: null, rings: null, reach: null, vaneLines: null };
   for ( const c of (L.interiorClasses || []) )
      if ( c.reason !== "no amplitude" )
         out.classes.push( c.key + " " + (c.candidate || (c.used ? "pattern" : "ramp")) +
                           ((c.rimRatio === c.rimRatio && c.rimRatio !== undefined) ? " (rim " + c.rimRatio.toFixed( 3 ) + ")" : "") +
                           ((c.contrast === c.contrast) ? " [bg " + c.contrast.toFixed( 2 ) + "]" : "") );
   const A = L.interiorAlignment;
   if ( A !== null && A !== undefined && A.classes !== undefined )
      for ( const c of A.classes )
         out.alignment.push( c.key + " " + (c.kept ? "kept" + ((c.estimator === "shift") ? " (D32 fallback)" : "") : "refused") + " " +
                             ((c.ringBefore > 0) ? (c.ringAfter/c.ringBefore).toFixed( 3 ) : "-") +
                             ((c.fallback !== undefined) ? "; fallback " + ((c.fallback.ringAfter/c.ringBefore).toFixed( 3 )) : "") );
   if ( L.interiorFeet !== undefined )
      out.feet = [ "outer", "hole" ].map( e => e + " " + (L.interiorFeet[e].tried ? (L.interiorFeet[e].kept ? "kept" : "refused") +
                                                  " " + ((L.interiorFeet[e].ratio === L.interiorFeet[e].ratio) ? L.interiorFeet[e].ratio.toFixed( 4 ) : "") +
                                                  " (" + L.interiorFeet[e].better + " of " + L.interiorFeet[e].discs + " lower)" : "not tried") +
                                          ((L.interiorFeet[e].reason === "fewer than six discs") ? ", fewer than six discs" : "") ).join( "; " );
   if ( L.ownRings !== undefined )
   {
      const measured = L.ownRings.report.filter( d => d.before > 0 );
      out.rings = "kept " + measured.filter( d => d.kept ).length + " of " + measured.length + ": " +
                  measured.map( d => d.order + (d.kept ? "+" : "-") ).join( " " );
   }
   if ( L.interior !== null && L.interior !== undefined && L.interior.reach !== undefined )
      out.reach = L.interior.reach;
   if ( L.vaneLinesReport !== undefined )
      out.vaneLines = L.vaneLinesReport.kept;
   return out;
}

/*
 * The lattice layer of a fit's reference channel at factor 8, at the
 * defaults (or with adjust).
 */
function LayerOf( fit, adjust )
{
   const f = 8;
   const W = Math.ceil( fit.width/f );
   const H = Math.ceil( fit.height/f );
   const plan = C.MLRRemovalPlan( fit.lattices, fit.width, fit.height, fit.channelCount,
                                  { sources: fit.sources, adjust: C.MLRNewAdjust( adjust || {} ) } );
   return C.MLRRenderLatticeLayer( plan, C.MLRNewTile( 0, 0, W, H, f ) )[(fit.reference >= 0) ? fit.reference : 0];
}

function Same( a, b )
{
   if ( a.length !== b.length )
      return false;
   for ( let q = 0; q < a.length; ++q )
      if ( !Object.is( a[q], b[q] ) )
         return false;
   return true;
}

for ( const s of SAMPLES )
{
   const before = Load( s + "-m11c" );
   const after = Load( s + "-m11d" );
   const e = { lattices: [], layerUnchanged: Same( LayerOf( before ), LayerOf( after ) ),
               ringsOffUnchanged: null, stageSeconds: after.stageSeconds };
   // rings off: bit for bit the same fit with lattice.ownRings deleted
   const Bare = L =>
   {
      const x = Object.assign( {}, L );
      delete x.ownRings;
      return x;
   };
   const bare = Object.assign( {}, after, { lattices: after.lattices.map( Bare ) } );
   e.ringsOffUnchanged = Same( LayerOf( after ), LayerOf( bare ) );
   for ( const L of after.lattices )
      if ( L.accepted || L.forced )
         e.lattices.push( Object.assign( { id: L.id, sourceId: L.sourceId, accepted: L.accepted }, Verdicts( L ) ) );
   report.samples[s] = e;
   Log( s + ": layer " + (e.layerUnchanged ? "unchanged" : "changed") + " against 609378a; rings off " +
        (e.ringsOffUnchanged ? "bit for bit" : "DIFFERS") + "; stage " + Number( after.stageSeconds ).toFixed( 1 ) + " s" );
   for ( const L of e.lattices )
   {
      Log( "   " + L.sourceId + " " + L.id + (L.accepted ? "" : " (forced)") + ": classes " + L.classes.join( ", " ) );
      if ( L.alignment.length > 0 )
         Log( "      alignment " + L.alignment.join( "; " ) );
      Log( "      reach " + JSON.stringify( L.reach ) + "; feet " + (L.feet || "not tried") + "; rings " + (L.rings || "none") +
           "; vane lines " + L.vaneLines );
   }
}

// ----------------------------------------------------------------------------
// 3. R28's line scores (OIII, H-alpha)
// ----------------------------------------------------------------------------

const scores = {};
for ( const s of [ "oiii", "ha" ] )
{
   const pics = (args.pictures === "1");
   Run( "r29-score.js", [ "sample=" + s, "fit=" + s + "-m11c", "core=609378a", "save=" + s + "-from" ].concat( pics ? [ "scene=" + s + "-609" ] : [] ) );
   Run( "r29-score.js", [ "sample=" + s, "fit=" + s + "-m11d", "core=" + core, "vs=" + s + "-m11c", "save=" + s + "-m11d" ]
        .concat( pics ? [ "scene=" + s + "-m11d" ] : [] ) );
   Run( "r29-score.js", [ "sample=" + s, "fit=" + s + "-m11d", "core=" + core, "rings=1", "save=" + s + "-m11d-rings" ]
        .concat( pics ? [ "scene=" + s + "-rings" ] : [] ) );
   Run( "r29-score.js", [ "sample=" + s, "fit=" + s + "-m11d", "core=" + core, "suggest=1", "save=" + s + "-m11d-sugg" ]
        .concat( pics ? [ "scene=" + s + "-sugg" ] : [] ) );
   scores[s] = { from: ScoreJson( s + "-from" ), built: ScoreJson( s + "-m11d" ), rings: ScoreJson( s + "-m11d-rings" ),
                 sugg: ScoreJson( s + "-m11d-sugg" ) };
}
const V = ( j, cls, key ) => (j.byClass[cls] !== undefined) ? j.byClass[cls][key] : NaN;
const F1 = x => (x === x) ? x.toFixed( 1 ) : "-";
const Triple = ( j, key, classes ) => classes.map( c => F1( V( j, c, key ) ) ).join( " / " );

/*
 * A row: values per class against limits ( [ lo, hi ] or a maximum ).
 */
function Row( name, j, key, classes, limits, from )
{
   const vals = classes.map( c => V( j, c, key ) );
   const miss = [];
   vals.forEach( ( v, k ) =>
   {
      const lim = limits[k];
      if ( lim === null || lim === undefined )
         return;
      const ok = Array.isArray( lim ) ? (v >= lim[0] && v <= lim[1]) : v <= lim;
      if ( !ok )
         miss.push( classes[k] );
   } );
   const r = { row: name, result: vals.map( F1 ).join( " / " ) + ((from !== undefined) ? " (from " + Triple( from, key, classes ) + ")" : ""),
               target: limits.map( l => (l === null || l === undefined) ? "recorded" : (Array.isArray( l ) ? l[0] + " ... " + l[1] : "<= " + l) ).join( " / " ),
               verdict: (miss.length === 0) ? "hit" : "missed (" + miss.join( ", " ) + ")" };
   report.rows.push( r );
   return r;
}

// the OIII sub, whose classes take a table now: its tails before and after
Run( "r29-score.js", [ "sample=oiiiSub", "fit=oiiiSub-m11c", "core=609378a", "save=oiiiSub-from" ] );
Run( "r29-score.js", [ "sample=oiiiSub", "fit=oiiiSub-m11d", "core=" + core, "save=oiiiSub-m11d" ] );
scores.oiiiSub = { from: ScoreJson( "oiiiSub-from" ), built: ScoreJson( "oiiiSub-m11d" ) };
const O = scores.oiii;
const H3 = [ "1,0", "1,1", "2,0" ];
Row( "OIII tail, outer", O.built, "tailOut", H3, [ [ -3, 3 ], [ -3, 3 ], [ -4, 4 ] ], O.from );
Row( "OIII tail, hole", O.built, "tailHole", H3, [ [ -3, 3 ], [ -3, 3 ], null ], O.from );
Row( "OIII corner discs, tail outer", O.built, "tailOut", [ "2,1" ], [ 12 ], O.from );
Row( "OIII ring, outer", O.built, "ringOutHp", H3, [ 11, 9, 11 ], O.from );
Row( "OIII ring, hole", O.built, "ringHoleHp", H3, [ 11, 7, 10 ], O.from );
Row( "OIII peak, outer", O.built, "peakOut", H3, [ 24, 21, 24 ], O.from );
for ( const key of [ "sector", "body16", "body64" ] )
   Row( "OIII not worse, " + key, O.built, key, H3, H3.map( c => V( O.from, c, key ) + 1 ), O.from );
Row( "OIII corner discs (not in 9.3 (k)), sector", O.built, "sector", [ "2,1" ], [ null ], O.from );
Row( "OIII corner discs (not in 9.3 (k)), body64", O.built, "body64", [ "2,1" ], [ null ], O.from );
Row( "OIII rings on, contour", O.rings, "contour", H3, [ 10, 6, 6 ], O.built );
Row( "OIII rings on, ring outer", O.rings, "ringOutHp", H3, [ 9, 6, 6 ], O.built );
Row( "OIII rings on, ring hole", O.rings, "ringHoleHp", H3, [ 9, 4, 5 ], O.built );
Row( "OIII rings on, peak outer", O.rings, "peakOut", H3, [ 20, 13, 13 ], O.built );
Row( "OIII after Analyse, (2,0) sector", O.sugg, "sector", [ "2,0" ], [ 12 ], O.built );
Row( "OIII after Analyse, (2,0) body64", O.sugg, "body64", [ "2,0" ], [ 16 ], O.built );
const A = scores.ha;
const H2 = [ "1,0", "1,1" ];
Row( "Halpha ring, outer", A.built, "ringOutHp", H2, [ null, 20 ], A.from );
Row( "Halpha ring, hole", A.built, "ringHoleHp", H2, [ null, 12 ], A.from );
Row( "Halpha contour", A.built, "contour", H2, [ null, 12 ], A.from );
Row( "Halpha sector", A.built, "sector", H2, [ null, 23 ], A.from );
for ( const key of [ "sector", "body16", "body64" ] )
   Row( "Halpha not worse, " + key, A.built, key, H2, H2.map( c => V( A.from, c, key ) + 1 ), A.from );
Row( "Halpha after Analyse, hole ring (1,0)", A.sugg, "ringHoleHp", [ "1,0" ], [ 13 ], A.from );
Row( "Halpha after Analyse, sector (1,0)", A.sugg, "sector", [ "1,0" ], [ 22 ], A.from );
Row( "Halpha rings on, ring outer (1,1)", A.rings, "ringOutHp", [ "1,1" ], [ 15 ], A.built );
const U = scores.oiiiSub;
Row( "OIII sub, tail outer (recorded)", U.built, "tailOut", H3, [ null, null, null ], U.from );
Row( "OIII sub, tail hole (recorded)", U.built, "tailHole", H3, [ null, null, null ], U.from );
for ( const key of [ "sector", "body16", "body64" ] )
   Row( "OIII sub not worse, " + key, U.built, key, H3, H3.map( c => V( U.from, c, key ) + 1 ), U.from );

// ----------------------------------------------------------------------------
// 4. The analysis: the pair, and every row against 609378a's
// ----------------------------------------------------------------------------

const analyses = {};
for ( const s of SAMPLES )
{
   const sample = S1.ReadSample( s );
   const m11d = Load( s + "-m11d" );
   const m11c = Load( s + "-m11c" );
   const maps = C.MLRBuildMaps( sample.channels, sample.width, sample.height, m11d.factor );
   const ref = (m11d.reference >= 0) ? m11d.reference : 0;
   const Analyse = ( fit, pairRule ) => C.MLRAnalyseReflections( maps, { sources: fit.sources, lattices: fit.lattices, imageFlags: fit.imageFlags },
                                                                C.MLRNewAdjust( {} ), { ref, pairRule } );
   const on = Analyse( m11d, true );
   const off = Analyse( m11d, false );
   const old = Analyse( m11c, false );
   const Key = r => r.sourceId + " " + r.key;
   const differ = on.rows.filter( r =>
   {
      const o = off.rows.find( x => Key( x ) === Key( r ) );
      return o === undefined || JSON.stringify( [ o.verdict, o.suggestion ] ) !== JSON.stringify( [ r.verdict, r.suggestion ] );
   } ).map( r => r.label );
   const worse = [];
   for ( const r of on.rows )
   {
      const o = old.rows.find( x => Key( x ) === Key( r ) );
      if ( o === undefined || r.verdict === "clipped" || r.verdict === "halo" )
         continue;
      for ( const k of [ "body", "edge" ] )
         if ( r.scores[k] > o.scores[k] + 1 )
            worse.push( r.label + " " + k + " " + o.scores[k].toFixed( 1 ) + " -> " + r.scores[k].toFixed( 1 ) );
   }
   analyses[s] = { summary: on.summary, differ, worse };
   Log( s + " analysis: " + on.summary[0] );
   Log( "   rows that differ between pairRule true and false: " + ((differ.length > 0) ? differ.join( ", " ) : "none") );
   Log( "   body or edge score more than 1 point above 609378a's: " + ((worse.length > 0) ? worse.join( "; " ) : "none") );
   if ( s === "oiii" )
   {
      for ( const r of on.rows.filter( x => x.key === "-2,0" || x.key === "2,0" ) )
      {
         const fine = (r.measure !== undefined && r.measure.fine !== undefined) ? r.measure.fine : null;
         const pair = (fine !== null && fine.pair !== undefined) ? fine.pair : null;
         const check = (r.measure !== undefined) ? r.measure.check : undefined;
         Log( "   " + r.label + ": " + r.verdict + ", suggestion " + JSON.stringify( r.suggestion ) + ", marks " + JSON.stringify( r.marks ) +
              (pair !== null ? ", chi2 " + Number( pair.chi2 ).toFixed( 1 ) + ", body ratio " + JSON.stringify( pair.body ) : "") +
              ((check !== undefined) ? ", self-check " + JSON.stringify( check, ( k, v ) => (typeof v === "number") ? Number( v.toFixed( 2 ) ) : v ) : "") );
         analyses[s][r.key] = { verdict: r.verdict, suggestion: r.suggestion, marks: r.marks, pair, check };
      }
      for ( const line of on.summary )
         if ( /\(-?2,0\)/.test( line ) )
            Log( "   class line: " + line );
      const corners = on.rows.filter( x => /^-?[12],-?[12]$/.test( x.key ) && Math.abs( Number( x.key.split( "," )[0] ) ) !== Math.abs( Number( x.key.split( "," )[1] ) ) );
      Log( "   corner discs with an amount or a slope: " +
           (corners.filter( x => x.suggestion !== null && (x.suggestion.amount !== undefined || x.suggestion.slope !== undefined) ).map( x => x.label ).join( ", " ) || "none") );
   }
}

// ----------------------------------------------------------------------------
// 5. IC2220
// ----------------------------------------------------------------------------

{
   const e = report.samples.ic2220;
   Log( "IC2220: the feet " + (e.lattices[0].feet || "not tried") + "; the lattice layer " + (e.layerUnchanged ? "unchanged: " +
        "R27's sky-free rows are 609378a's (r29-step1-truth.js ic2220-m11c)" : "CHANGED: run r29-step1-truth.js on its scene") );
}

// ----------------------------------------------------------------------------
// 6. Time and pictures
// ----------------------------------------------------------------------------

if ( args.time === "1" )
   for ( const s of [ "oiii", "ha", "ic2220" ] )
   {
      Run( "r29-stage.js", [ "sample=" + s, "from=" + s + "-m11c", "core=609378a", "save=" + s + "-time609" ] );
      Run( "r29-stage.js", [ "sample=" + s, "from=" + s + "-m11c", "core=" + core, "save=" + s + "-timeM11d" ] );
      const a = Load( s + "-time609" ).stageSeconds;
      const b = Load( s + "-timeM11d" ).stageSeconds;
      report.rows.push( { row: "Time, " + s + " stage", result: b.toFixed( 1 ) + " s (609378a " + a.toFixed( 1 ) + " s, " + (b/a).toFixed( 2 ) + " times)",
                          target: "<= 1.5 times", verdict: (b <= 1.5*a) ? "hit" : "missed" } );
   }

if ( args.pictures === "1" )
{
   const P = require( path.join( __dirname, "r28", "r28-lib.js" ) ).P;
   fs.mkdirSync( PICS, { recursive: true } );
   for ( const s of [ "oiii", "ha" ] )
   {
      const stages = [ [ "1_609378a", Load( "scene-" + s + "-609" ) ], [ "2_m11d", Load( "scene-" + s + "-m11d" ) ],
                       [ "3_m11d_analyse", Load( "scene-" + s + "-sugg" ) ], [ "4_m11d_rings", Load( "scene-" + s + "-rings" ) ] ];
      const S0 = stages[0][1];
      const { W, H } = S0;
      const before = new Float32Array( W*H );
      for ( let q = 0; q < W*H; ++q )
         before[q] = S0.y[q] + S0.C[q];
      const Frame = ( name, y, range ) =>
      {
         const b = 2;
         const w = Math.floor( W/b );
         const h = Math.floor( H/b );
         const m = new Float32Array( w*h ).fill( NaN );
         for ( let j = 0; j < h; ++j )
            for ( let i = 0; i < w; ++i )
            {
               let sum = 0;
               let c = 0;
               for ( let yy = 0; yy < b; ++yy )
                  for ( let xx = 0; xx < b; ++xx )
                  {
                     const q = (j*b + yy)*W + i*b + xx;
                     if ( S0.usable[q] )
                     {
                        sum += y[q];
                        ++c;
                     }
                  }
               if ( c >= 2 )
                  m[j*w + i] = sum/c;
            }
         const cv = P.Canvas( w, h + 12 );
         P.Text( cv, 2, 2, s + " " + name + ((name === "0_before") ? ": image less background, +-1.5e-4" : ": leftover, 8 px mean, +-3e-5") );
         P.Image( cv, 0, 12, { v: m, w, h }, -range, range, 1 );
         P.Save( cv, path.join( PICS, "09_frame_" + s + "_" + name + ".png" ) );
      };
      Frame( "0_before", before, 1.5e-4 );
      for ( const [ name, S ] of stages )
         Frame( name, S.y, 3e-5 );
      for ( const d of S0.discs )
      {
         const F = S0.F;
         const half = Math.ceil( 1.2*d.R/F );
         const cx = Math.round( d.centre.x/F );
         const cy = Math.round( d.centre.y/F );
         const i0 = Math.max( 0, cx - half );
         const i1 = Math.min( W, cx + half );
         const j0 = Math.max( 0, cy - half );
         const j1 = Math.min( H, cy + half );
         const w = i1 - i0;
         const h = j1 - j0;
         if ( w < 40 || h < 40 || !(d.mean > 0) )
            continue;
         const Crop = y =>
         {
            const a = new Float32Array( w*h ).fill( NaN );
            for ( let j = 0; j < h; ++j )
               for ( let i = 0; i < w; ++i )
               {
                  const q = (j0 + j)*W + i0 + i;
                  if ( S0.usable[q] )
                     a[j*w + i] = y[q]/d.mean;
               }
            return a;
         };
         const cols = [ [ "before +-150 %", Crop( before ), 1.5 ] ].concat( stages.map( ( [ name, S ] ) => [ name, Crop( S.y ), 0.6 ] ) );
         const cv = P.Canvas( cols.length*(w + 6), h + 14 );
         P.Text( cv, 2, 2, s + " " + d.tag + ": leftover, +-60 % of the disc's mean; 4 px per pixel" );
         cols.forEach( ( [ name, a, range ], k ) =>
         {
            P.Image( cv, k*(w + 6), 14, { v: a, w, h }, -range, range, 1 );
            P.Text( cv, k*(w + 6) + 4, 18, name, [ 255, 255, 0 ] );
         } );
         P.Save( cv, path.join( PICS, "09_disc_" + s + "_" + d.tag + ".png" ) );
      }
      Log( "pictures for " + s + " in " + path.relative( ROOT, PICS ) );
   }
}

// ----------------------------------------------------------------------------

Log( "" );
Log( "Row | Result | Target | Verdict" );
for ( const r of report.rows )
   Log( r.row + " | " + r.result + " | " + r.target + " | " + r.verdict );
report.analyses = analyses;
fs.writeFileSync( path.join( OUT, "scores-m11d.txt" ), lines.join( "\n" ) + "\n" );
fs.writeFileSync( path.join( OUT, "scores-m11d.json" ), JSON.stringify( report, ( k, v ) => ArrayBuffer.isView( v ) ? undefined :
                                                                         ((typeof v === "number" && !Number.isFinite( v )) ? null : v ), 1 ) );
Log( "written tests/local/output/scores-m11d.txt and .json" );

// ----------------------------------------------------------------------------
// EOF score-m11d.js - Released 2026-12-02
