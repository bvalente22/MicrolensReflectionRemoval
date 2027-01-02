// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness (not shipped)
// ----------------------------------------------------------------------------
// score-m11s.js - Released 2026-12-05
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
 * The rows of design section 9.3 (w) for milestone M11s (revision 8.25,
 * design 7.36: the two time estimates from the work the first fit
 * counted), through the built pipeline in Node. Holds no data and no path:
 * the cropped M42-field masters are read from the folder named by R31_DIR,
 * the uncropped ones from R35_DIR (. tests/local/r37/r37-env.sh sets both),
 * IC2220 and the contributed H-alpha master by their names in
 * tests/local/samples.json. R43's records (tests/local/output/r43/, local)
 * are the reference: its Node records for the M42-field masters, its
 * PixInsight records for the other two and for [Search harder]'s times.
 * Everything written goes to tests/local/output/m11s/ (git-ignored).
 *
 *    node tests/local/score-m11s.js [rows=w1,...,w6] [images=crop:SII,...] [reuse=1]
 *
 * Each image is searched once at its defaults (the M42-field masters at
 * f/7.95 typed, as R43), its record written to m11s/node/<image>.json;
 * reuse=1 reads the records instead of searching again.
 *
 *  w1 The counts: the first fit of every star fit has R43's counts for the
 *     same fit (the cropped masters exactly; the others reported).
 *  w2 T2: the five first passes in the band, 255, 65, 97, 69 and 75 s
 *     within 2 % (design 7.36's table); costModel "work" in each report.
 *  w3 D20's rule: the cropped Blue's, the cropped Green's and the uncropped
 *     Green's passes not tried ("not a near miss and not cheap"); IC2220's
 *     and the H-alpha candidate's run as near misses; IC2220 accepted at
 *     z 9.84; every other candidate as R43's search at commit 428ef7b (the
 *     level m11r).
 *  w4 The search's time: in PixInsight the cropped Green's search 84 s
 *     within 20 % (tests/local/output/m11s/pi/, written by the PixInsight
 *     one-off of the same folder; reported as not run without it).
 *  w5 The line: the figure after each M42-field master's search against
 *     R43's measured [Search harder] in PixInsight, within 50 % on at
 *     least 8 of 12; the cropped masters within 5 % of 35, 51, 33, 329, 415
 *     and 705 s once the search's time in PixInsight is put in (R43's, less
 *     the in-band pass that no longer runs by itself).
 *  w6 The level: with MLRRegressionOptions( "m11r" ) the cropped SII's and
 *     Halpha's reports, step figure and line sum as R43's at commit
 *     428ef7b; the frame figures of every image (55, 58, 33, 79 and Sirius's
 *     690 s; 56.8 and 59.7 s a star).
 *
 * Writes tests/local/output/scores-m11s.txt and scores-m11s.json.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );

const ROOT = path.resolve( __dirname, "..", ".." );
const OUT = path.join( __dirname, "output" );
const M11S = path.join( OUT, "m11s" );
const R43 = path.join( OUT, "r43" );
fs.mkdirSync( path.join( M11S, "node" ), { recursive: true } );

const args = {};
for ( const a of process.argv.slice( 2 ) )
{
   const m = /^([A-Za-z0-9]+)=(.*)$/.exec( a );
   if ( m !== null )
      args[m[1]] = m[2];
}
const ROWS = (args.rows || "w1,w2,w3,w4,w5,w6").split( "," );
const Wanted = r => ROWS.indexOf( r ) >= 0;
const FILTERS = [ "Ha", "OIII", "SII", "Red", "Green", "Blue" ];
const MASTERS = [].concat( FILTERS.map( f => "crop:" + f ), FILTERS.map( f => "full:" + f ) );
const IMAGES = args.images ? args.images.split( "," ) : MASTERS.concat( [ "ic2220", "ha" ] );
const lines = [];
const T0 = Date.now();
function Log( text )
{
   const line = "[" + ((Date.now() - T0)/1000).toFixed( 0 ) + " s] " + text;
   lines.push( line );
   console.log( line );
   fs.writeFileSync( path.join( OUT, "scores-m11s.txt" ), lines.join( "\n" ) + "\n" );
}
const report = { rows: [] };
function Row( row, sample, pass, text )
{
   report.rows.push( { row, sample, pass, text } );
   Log( (pass === null ? "      " : pass ? "PASS  " : "FAIL  ") + row + " | " + sample + " | " + text );
   fs.writeFileSync( path.join( OUT, "scores-m11s.json" ), JSON.stringify( report, null, 1 ) );
}

const F = ( x, d ) => (typeof x === "number" && x === x) ? x.toFixed( d === undefined ? 1 : d ) : "-";
const SafeName = name => name.replace( /[^A-Za-z0-9_.-]/g, "_" );
const NONE = { corrected: false, mask: null, grid: false };

// ----------------------------------------------------------------------------
// The core (a copy of the working tree's) and the images
// ----------------------------------------------------------------------------

function CopyCore()
{
   const dir = path.join( M11S, "core-m11s" );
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
const C = require( path.join( core, "tools", "pjsr-node.js" ) ).Load( path.join( core, "tests", "local", "node-entry.js" ) ).context;
const XISF = require( path.join( ROOT, "tools", "xisf-node.js" ) );
Log( "core " + path.relative( ROOT, core ) );

// every fit's star, factor and counted work, in call order
const s_fits = [];
const s_fit0 = C.MLRFitLattice;
C.MLRFitLattice = function( maps, options )
{
   const r = s_fit0.apply( this, arguments );
   const o = options || {};
   s_fits.push( { star: (o.star !== undefined && o.star !== null) ? [ Math.round( o.star.x ), Math.round( o.star.y ) ] : null,
                  factor: maps.factor, discSky: o.discSky === true, work: r.work } );
   return r;
};

function ReadFile( file, channelsToo )
{
   const header = XISF.ReadXISFHeader( file );
   const image = header.images[0];
   const channels = [];
   if ( channelsToo !== false )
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
   // (the uncropped set's folder may also hold a cropped copy)
   const f = fs.readdirSync( dir ).filter( n => n.indexOf( "FILTER-" + filter + "_" ) >= 0 && /\.xisf$/i.test( n ) &&
                                                (set === "crop" || !/autocrop/i.test( n )) );
   if ( f.length !== 1 )
      throw new Error( "no single " + set + " file for filter " + filter + " (" + f.length + ")" );
   return path.join( dir, f[0] );
}

function Samples()
{
   return JSON.parse( fs.readFileSync( path.join( __dirname, "samples.json" ), "utf8" ) ).samples;
}

/*
 * An image by its R43 name: the M42-field masters with f/7.95 typed, a
 * sample with its entry's train and pipeline.
 */
function ReadImage( name, channelsToo )
{
   const p = name.split( ":" );
   if ( p[0] === "crop" || p[0] === "full" )
      return Object.assign( ReadFile( MasterFile( p[0], p[1] ), channelsToo ), { name, focalRatio: 7.95 } );
   const config = Samples()[name];
   if ( config === undefined )
      throw new Error( "unknown sample " + name );
   const s = ReadFile( path.join( ROOT, config.file ), channelsToo );
   s.config = config;
   return Object.assign( s, { name, focalRatio: 0 } );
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
      width: s.width, height: s.height, channelCount: s.channels.length || s.image.channels, colour: s.image.channels > 1,
      keywords: s.image.keywords.map( k => ( { name: k.name, value: k.value, comment: k.comment } ) ),
      properties: props.map( p => ( { id: p.id, value: p.value } ) ), history }, planOptions );
}

/*
 * One search at the defaults (extra: options over the plan's), as a
 * record: the search's seconds (maps and pipeline, as the dialog's
 * detectSeconds), the candidates and their finer-pass reports, the retry,
 * [Search harder]'s estimate and line, the accepted lattices, every fit's
 * counted work.
 */
function Search( s, extra )
{
   const plan = PlanOf( s );
   s_fits.length = 0;
   const t = process.hrtime.bigint();
   const maps = C.MLRBuildMaps( s.channels, s.width, s.height, plan.pipeline.factor );
   const mapsSeconds = Number( process.hrtime.bigint() - t )/1e9;
   const given = Object.assign( {}, plan.pipeline, extra || {} );
   if ( plan.pipeline.fitOptions !== undefined && (extra || {}).fitOptions !== undefined )
      given.fitOptions = Object.assign( {}, plan.pipeline.fitOptions, extra.fitOptions );
   const result = C.MLRRunPipeline( s.channels, s.width, s.height, Object.assign( given, { maps, outputs: NONE } ) );
   const seconds = Number( process.hrtime.bigint() - t )/1e9;
   const located = result.located;
   const e = C.MLRSearchHarderEstimate( located, seconds );
   const retry = (located.retry !== undefined && located.retry !== null) ? located.retry : null;
   return {
      image: s.name, width: s.width, height: s.height, channels: s.channels.length, factor: plan.pipeline.factor,
      s: plan.pipeline.s || 0, seconds, mapsSeconds, costModel: located.costModel,
      accepted: result.lattices.filter( L => L.accepted ).map( L => ( { K: L.K, z: L.z } ) ),
      candidates: (located.candidates || []).map( c => ( {
         kind: c.kind, x: Math.round( c.x ), y: Math.round( c.y ), z: c.z, accepted: c.accepted === true,
         secondPass: (c.secondPass !== undefined && c.secondPass !== null) ?
            { tried: c.secondPass.tried, firstZ: c.secondPass.firstZ, z: c.secondPass.z, T2: c.secondPass.T2,
              costModel: c.secondPass.costModel, forceable: c.secondPass.forceable, cheap: c.secondPass.cheap,
              nearMiss: c.secondPass.nearMiss, trigger: c.secondPass.trigger || null, accepted: c.secondPass.accepted,
              reason: c.secondPass.reason } : null } ) ),
      retry: (retry !== null) ? { stars: retry.stars.length, discSky: retry.discSky || null, skipped: retry.skipped || null } : null,
      estimate: e, line: C.MLRDiscSkyStatusLine( located, seconds ),
      fits: s_fits.slice()
   };
}

function RecordOf( name )
{
   const file = path.join( M11S, "node", SafeName( name ) + ".json" );
   if ( args.reuse === "1" && fs.existsSync( file ) )
      return JSON.parse( fs.readFileSync( file, "utf8" ) );
   const s = ReadImage( name );
   // D292 and D293 (design 7.39, 7.40) draw vanes on IC2220 that M11s did
   // not (z 9.82 since then): off here, for w3's comparison with m11r
   // the steps of the detection since R43 (the 2027-01-01 battery: D339, D345,
   // D346, D353, D360, D371, D372, D374) do work of their own, which its counts
   // do not hold: off
   const later = { edgeSearch: false, jointFollows: false, sameSurfaces: false, ghostPair: false, sizeTries: false, brightScan: false };
   const r = Search( s, (name === "ic2220") ?
                        Object.assign( later, { ghostLevel: false, fitOptions: { vanesBeside: false, vanesFromProfile: false,
                                                                                 reflectionEvidence: false, fitTurn: false } } ) :
                        Object.assign( later, { fitOptions: { reflectionEvidence: false, fitTurn: false } } ) );
   fs.writeFileSync( file, JSON.stringify( r, null, 1 ) );
   Log( name + ": " + s.width + " x " + s.height + " x " + s.channels.length + ", search " + F( r.seconds ) + " s, " + r.accepted.length +
        " accepted; passes " + r.candidates.filter( c => c.secondPass !== null && c.secondPass.firstZ >= 4.5 && c.secondPass.firstZ < 6 )
           .map( c => "z " + F( c.secondPass.firstZ, 2 ) + " T2 " + F( c.secondPass.T2 ) + (c.secondPass.tried ? " tried" : " not") )
           .join( "; " ) + "; line " + F( r.estimate.seconds ) + " s" );
   return r;
}

// R43's records: Node for the M42-field masters, PixInsight for the others
function R43Record( name, where )
{
   const w = where || ((name.indexOf( "crop:" ) === 0 || name.indexOf( "full:" ) === 0) ? "node" : "pi");
   const file = path.join( R43, w, SafeName( name ) + ".json" );
   return fs.existsSync( file ) ? JSON.parse( fs.readFileSync( file, "utf8" ) ) : null;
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

const InBand = c => c.secondPass !== null && c.secondPass.firstZ >= 4.5 && c.secondPass.firstZ < 6;

// ----------------------------------------------------------------------------
// w1 The counts
// ----------------------------------------------------------------------------

if ( Wanted( "w1" ) )
{
   const Same = ( a, b ) => a !== null && a.basis === b.basis && a.solve === b.solve && a.system === b.system &&
                            a.scan.basis === b.scan.basis && a.scan.solve === b.scan.solve && a.scan.system === b.scan.system;
   let cropOk = true;
   let cropFits = 0;
   for ( const name of IMAGES )
   {
      const r = records[name];
      const ref = R43Record( name );
      if ( r === undefined || ref === null )
         continue;
      const starFits = ref.modes.normal.run.fits.filter( f => f.role === "star" && f.inPass < 0 );
      const seen = new Set();
      let equal = 0;
      let total = 0;
      const diffs = [];
      for ( const f of starFits )
      {
         const key = f.o.star.join( "," );
         if ( seen.has( key ) )
            continue;
         seen.add( key );
         ++total;
         let nnz = 0;
         for ( const k in f.basis )
            nnz += f.basis[k].nnz;
         const want = { basis: nnz, solve: (f.solve) ? f.solve.nm : 0, system: (f.system) ? f.system.cells : 0,
                        scan: { basis: (f.scanWork) ? f.scanWork.basis : 0, solve: (f.scanWork) ? f.scanWork.solve : 0,
                                system: (f.scanWork) ? f.scanWork.system : 0 } };
         const mine = r.fits.find( q => q.star !== null && q.star.join( "," ) === key && q.factor === f.factor && !q.discSky );
         if ( mine !== undefined && Same( mine.work, want ) )
            ++equal;
         else
            diffs.push( key + ": " + JSON.stringify( mine ? mine.work : null ) + " against " + JSON.stringify( want ) );
      }
      const crop = name.indexOf( "crop:" ) === 0;
      if ( crop )
      {
         cropOk = cropOk && equal === total && total > 0;
         cropFits += total;
      }
      Row( "w1", name, crop ? (equal === total && total > 0) : null, equal + " of " + total + " star fits' first fits equal to R43's " +
           (ref.where === "pi" ? "PixInsight" : "Node") + " counts" + (diffs.length > 0 ? "; " + diffs.slice( 0, 2 ).join( "; " ) : "") );
   }
   Row( "w1", "cropped masters", cropOk && cropFits > 0, cropFits + " star fits compared, every count equal: " + cropOk );
}

// ----------------------------------------------------------------------------
// w2 T2, w3 D20's rule
// ----------------------------------------------------------------------------

const BAND = { "crop:Blue": 255, "crop:Green": 65, "full:Green": 97, "ha": 69, "ic2220": 75 };

if ( Wanted( "w2" ) )
   for ( const name of Object.keys( BAND ) )
   {
      const r = records[name];
      if ( r === undefined )
         continue;
      const c = r.candidates.filter( InBand );
      const ok = c.length === 1 && Math.abs( c[0].secondPass.T2/BAND[name] - 1 ) <= 0.02 && c[0].secondPass.costModel === "work";
      Row( "w2", name, ok, c.map( q => q.kind + " first z " + F( q.secondPass.firstZ, 2 ) + ": T2 " + F( q.secondPass.T2 ) + " s [" +
                                         BAND[name] + "], " + q.secondPass.costModel ).join( "; " ) || "no first pass in the band" );
   }

if ( Wanted( "w3" ) )
{
   for ( const name of [ "crop:Blue", "crop:Green", "full:Green" ] )
   {
      const r = records[name];
      if ( r === undefined )
         continue;
      const c = r.candidates.filter( InBand );
      const ok = c.length === 1 && c[0].secondPass.tried === false && /not a near miss and not cheap/.test( c[0].secondPass.reason );
      Row( "w3", name, ok, "the pass " + (c.length === 1 ? (c[0].secondPass.tried ? "tried" : "not tried") + " (" + c[0].secondPass.reason + ")" : "?") );
   }
   for ( const name of [ "ic2220", "ha" ] )
   {
      const r = records[name];
      if ( r === undefined )
         continue;
      const c = r.candidates.filter( InBand );
      let ok = c.length === 1 && c[0].secondPass.tried === true && c[0].secondPass.trigger === "nearMiss";
      let text = c.map( q => q.kind + " trigger " + q.secondPass.trigger + ", z after " + F( q.secondPass.z, 2 ) +
                             (q.secondPass.accepted ? ", accepted" : ", " + q.secondPass.reason) ).join( "; " );
      if ( name === "ic2220" )
      {
         ok = ok && c[0].secondPass.accepted === true && Math.abs( c[0].secondPass.z - 9.84 ) < 0.005;
         text += " [9.84]";
      }
      Row( "w3", name, ok, text );
   }
   // every other candidate as R43's search at commit 428ef7b
   for ( const name of IMAGES )
   {
      const r = records[name];
      const ref = R43Record( name );
      if ( r === undefined || ref === null )
         continue;
      const a = r.candidates;
      const b = ref.modes.normal.candidates;
      const diffs = [];
      if ( a.length !== b.length )
         diffs.push( "candidates " + a.length + " against " + b.length );
      for ( let k = 0; k < Math.min( a.length, b.length ); ++k )
      {
         const p = a[k];
         const q = b[k];
         const zSame = (p.z === null && q.z === null) || Math.abs( p.z - q.z ) <= 1e-6*Math.max( 1, Math.abs( q.z ) );
         if ( p.kind !== q.kind || p.x !== q.x || p.y !== q.y || p.accepted !== q.accepted || !zSame )
            diffs.push( k + ": " + p.kind + " (" + p.x + ", " + p.y + ") z " + F( p.z, 4 ) + (p.accepted ? " accepted" : "") + " against " +
                        q.kind + " (" + q.x + ", " + q.y + ") z " + F( q.z, 4 ) + (q.accepted ? " accepted" : "") );
      }
      if ( r.accepted.length !== ref.modes.normal.accepted )
         diffs.push( "accepted " + r.accepted.length + " against " + ref.modes.normal.accepted );
      Row( "w3", name + " (as m11r)", diffs.length === 0, (diffs.length === 0 ? a.length + " candidates and " + r.accepted.length +
           " accepted as R43's (" + ref.where + ")" : diffs.slice( 0, 3 ).join( "; " )) );
   }
}

// ----------------------------------------------------------------------------
// w4 The search's time in PixInsight
// ----------------------------------------------------------------------------

if ( Wanted( "w4" ) )
   for ( const [ name, want ] of [ [ "crop:Green", 84 ], [ "crop:SII", null ] ] )
   {
      const file = path.join( M11S, "pi", SafeName( name ) + ".json" );
      if ( !fs.existsSync( file ) )
      {
         Row( "w4", name, null, "not run in PixInsight (tests/local/output/m11s/pi/)" );
         continue;
      }
      const p = JSON.parse( fs.readFileSync( file, "utf8" ) );
      const ref = R43Record( name, "pi" );
      const before = (ref !== null) ? ref.modes.normal.seconds : NaN;
      Row( "w4", name, (want !== null) ? Math.abs( p.seconds/want - 1 ) <= 0.2 : null,
           "search " + F( p.seconds ) + " s in PixInsight" + ((want !== null) ? " [" + want + " s within 20 %]" : "") + "; " + F( before ) +
           " s at commit 428ef7b; the line " + F( p.estimate.seconds ) + " s" );
   }

// ----------------------------------------------------------------------------
// w5 The line
// ----------------------------------------------------------------------------

const NEW_LINE = { "crop:SII": 35, "crop:OIII": 51, "crop:Ha": 33, "crop:Red": 329, "crop:Green": 415, "crop:Blue": 705 };

if ( Wanted( "w5" ) )
{
   let near = 0;
   let counted = 0;
   for ( const name of MASTERS )
   {
      const r = records[name];
      const pi = R43Record( name, "pi" );
      if ( r === undefined || pi === null || pi.modes.harder === undefined )
         continue;
      ++counted;
      const measured = pi.modes.harder.seconds;
      const ratio = r.estimate.seconds/measured;
      const ok50 = Math.abs( ratio - 1 ) <= 0.5;
      if ( ok50 )
         ++near;
      let text = "line " + F( r.estimate.seconds ) + " s (search " + F( r.estimate.search ) + ", finer " + F( r.estimate.finer ) + ", step " +
                 F( r.estimate.step ) + ") against [Search harder] " + F( measured ) + " s: " + F( ratio, 2 ) + " times";
      let pass = null;
      if ( NEW_LINE[name] !== undefined )
      {
         // the search's time in PixInsight, less the in-band pass the search
         // no longer runs by itself
         let search = pi.modes.normal.seconds;
         const c = r.candidates.filter( InBand );
         if ( c.length === 1 && c[0].secondPass.tried === false )
         {
            const pass0 = pi.modes.normal.run.passes.find( q => q.report.tried === true && Math.abs( q.first.z - c[0].secondPass.firstZ ) < 1e-6 );
            if ( pass0 !== undefined )
               search -= pass0.seconds;
         }
         const figure = search + r.estimate.finer + r.estimate.step;
         pass = Math.abs( figure/NEW_LINE[name] - 1 ) <= 0.05;
         text += "; with PixInsight's search " + F( search ) + " s: " + F( figure ) + " s [" + NEW_LINE[name] + "]";
      }
      Row( "w5", name, pass, text + (ok50 ? "" : " (outside 50 %)") );
   }
   Row( "w5", "M42-field masters", near >= 8 && counted === 12, near + " of " + counted + " within 50 % of [Search harder]" );
   for ( const name of MASTERS )
      if ( records[name] !== undefined )
         Log( "      line | " + name + " | " + records[name].line );
}

// ----------------------------------------------------------------------------
// w6 The level
// ----------------------------------------------------------------------------

if ( Wanted( "w6" ) )
{
   // the frame figures of every image, against R43's reports
   const frames = IMAGES.filter( n => records[n] !== undefined ).map( n => records[n] );
   for ( const r of frames )
   {
      const ref = R43Record( r.image );
      const mode = C.MLRSecondPassMode( r.channels, r.s );
      const T2 = C.MLRSecondPassCost( r.width, r.height, r.channels, r.factor, mode ).seconds;
      const step = C.MLRDiscSkyStepCost( r.width, r.height, r.factor, 1, 2.5e-4 ).seconds;
      const old = (ref !== null) ? ref.modes.normal.candidates.filter( c => c.secondPass !== null ).map( c => c.secondPass.T2 ) : [];
      const oldStep = (ref !== null && ref.modes.normal.retry !== null && ref.modes.normal.retry.discSky) ?
                      ref.modes.normal.retry.discSky.estimate : null;
      const ok = old.every( v => Object.is( v, T2 ) ) && (oldStep === null || Object.is( oldStep, step ));
      Row( "w6", r.image + " (frame)", ok, "T2 " + F( T2 ) + " s (R43 " + (old.length > 0 ? F( old[0] ) : "-") + "), step " + F( step ) +
           " s a star (R43 " + F( oldStep ) + ")" );
   }
   try
   {
      const sirius = ReadImage( "sirius", false );
      const T2 = C.MLRSecondPassCost( sirius.width, sirius.height, sirius.image.channels, 8,
                                      C.MLRSecondPassMode( sirius.image.channels, 0 ) ).seconds;
      Row( "w6", "sirius (frame)", Math.round( T2 ) === 690, "T2 " + F( T2 ) + " s [690] (" + sirius.width + " x " + sirius.height + ")" );
   }
   catch ( x )
   {
      Row( "w6", "sirius (frame)", null, "not read: " + String( x ) );
   }
   // the level on two cheap masters: every report as R43's
   for ( const name of [ "crop:SII", "crop:Ha" ] )
   {
      const ref = R43Record( name );
      if ( ref === null )
         continue;
      const s = ReadImage( name );
      const r = Search( s, C.MLRRegressionOptions( "m11r", {} ) );
      const n = ref.modes.normal;
      const diffs = [];
      if ( r.costModel !== "frame" )
         diffs.push( "costModel " + r.costModel );
      if ( r.candidates.length !== n.candidates.length )
         diffs.push( "candidates " + r.candidates.length + " against " + n.candidates.length );
      for ( let k = 0; k < Math.min( r.candidates.length, n.candidates.length ); ++k )
      {
         const a = r.candidates[k].secondPass;
         const b = n.candidates[k].secondPass;
         if ( (a === null) !== (b === null) || (a !== null && (!Object.is( a.T2, b.T2 ) || a.tried !== b.tried)) )
            diffs.push( k + ": T2 " + (a ? a.T2 : "-") + " against " + (b ? b.T2 : "-") );
      }
      const ra = r.retry;
      const rb = n.retry;
      if ( (ra === null) !== (rb === null) || (ra !== null && (!Object.is( ra.discSky.estimate, rb.discSky.estimate ) ||
                                                               !Object.is( ra.skipped.seconds, rb.skipped.seconds ))) )
         diffs.push( "step " + JSON.stringify( ra ) + " against " + JSON.stringify( rb ) );
      if ( !Object.is( r.estimate.finer, n.estimate.finer ) || !Object.is( r.estimate.step, n.estimate.step ) )
         diffs.push( "line's sum " + r.estimate.finer + " + " + r.estimate.step + " against " + n.estimate.finer + " + " + n.estimate.step );
      if ( r.line.indexOf( "in all)" ) < 0 )
         diffs.push( "the line's words: " + r.line );
      Row( "w6", name + " (m11r)", diffs.length === 0, diffs.length === 0 ?
           "T2 " + F( r.candidates.find( c => c.secondPass !== null ).secondPass.T2 ) + " s, step " + F( ra.discSky.estimate ) +
           " s a star, finer " + F( r.estimate.finer ) + " + step " + F( r.estimate.step ) + " s, as R43's; " + F( r.seconds ) + " s" :
           diffs.slice( 0, 3 ).join( "; " ) );
   }
}

const failed = report.rows.filter( r => r.pass === false ).length;
Log( "done: " + report.rows.filter( r => r.pass === true ).length + " passed, " + failed + " failed, " +
     report.rows.filter( r => r.pass === null ).length + " reported" );
process.exitCode = (failed > 0) ? 1 : 0;

// ----------------------------------------------------------------------------
// EOF score-m11s.js - Released 2026-12-05
