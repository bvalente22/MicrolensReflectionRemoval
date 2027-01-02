// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness (not shipped)
// ----------------------------------------------------------------------------
// score-m11k.js - Released 2026-12-03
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
 * The rows of design section 9.3 (q) (revision 8.18, milestone M11k: a
 * pattern needs a source), through the built pipeline in Node, with the
 * rule on (needSource true, the default) and off (needSource false: M11j's
 * statements). Holds no data and no path: the M42-field masters are read
 * from the folders that the environment variables R31_DIR (cropped) and
 * R35_DIR (uncropped) name; the other samples are the entries of
 * tests/local/samples.json (FITS through the local tests/local/r21/
 * harness). Everything written goes to tests/local/output/ (git-ignored).
 *
 *    node tests/local/score-m11k.js [core=<dir>]
 *         [rows=blue,green,sii,oiiiSub,unchanged,m42,pictures] [off=0|1]
 *
 * "The three steps" are the focal ratio (f/7.94), Use suggested area (R35's
 * eight rectangles, read from tests/local/output/r35/detect/) and Detect
 * again. off=1 also runs the cropped Blue master with the rule off (397 s
 * in R37), for the pictures and its pixel count.
 *
 *  1. blue: the cropped Blue master, the three steps: no lattice accepted,
 *     no pixel changed; noSource names the star at (3803 +- 2, 203 +- 2)
 *     with a ratio of 5 or more, or the rule was never asked (the lattice
 *     was not accepted before it); Remove anyway offers the candidate about
 *     (1431 +- 2, 2476 +- 2). Recorded: the refused lattice, the status and
 *     console lines, the centre ghost, the edge and blind stages, the time.
 *  2. green: the cropped Green master, the three steps: nothing accepted,
 *     the rule's test not evaluated, bit for bit as with the rule off.
 *     Recorded: the flux check its two best lattices would get.
 *  3. sii: the cropped and the uncropped SII master, the three steps: bit
 *     for bit as with the rule off; the star's flux ratio under 0.2.
 *  4. oiiiSub: one source, S1 by star at (4869 +- 1, 3172 +- 1); no source
 *     without a star; noSource names (9413 +- 2, 3041 +- 2); S1's K, disc,
 *     centre and z as with the rule off.
 *  5. unchanged: Sirius, the three IC2220 masters, the contributed H-alpha
 *     and OIII masters, haSub: the rule's test not evaluated; corrected
 *     image and report bit for bit as with the rule off.
 *  6. m42: the M42-field masters in R35's other configurations, the rule
 *     on: the rule's test not evaluated; equal to R37's stored record where
 *     there is one (tests/local/output/r37/runs/).
 *  7. The hidden cases: every run whose rule's test met a border
 *     candidate or a patch in reach (none expected).
 *  8. pictures (with off=1): the cropped Blue master, what the false
 *     pattern removes with the rule off, under tests/local/output/m11k/.
 *
 * Writes tests/local/output/scores-m11k.txt and scores-m11k.json.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const crypto = require( "node:crypto" );

const ROOT = path.resolve( __dirname, "..", ".." );
const OUT = path.join( __dirname, "output" );
const M11K = path.join( OUT, "m11k" );
fs.mkdirSync( M11K, { recursive: true } );

const args = {};
for ( const a of process.argv.slice( 2 ) )
{
   const m = /^([A-Za-z0-9]+)=(.*)$/.exec( a );
   if ( m !== null )
      args[m[1]] = m[2];
}
const ROWS = (args.rows || "blue,green,sii,oiiiSub,unchanged,m42,pictures").split( "," );
const Wanted = r => ROWS.indexOf( r ) >= 0;
const lines = [];
const T0 = Date.now();
function Log( text )
{
   const line = "[" + ((Date.now() - T0)/1000).toFixed( 0 ) + " s] " + text;
   lines.push( line );
   console.log( line );
   fs.writeFileSync( path.join( OUT, "scores-m11k.txt" ), lines.join( "\n" ) + "\n" );
}
const report = { rows: [] };
function Row( row, sample, pass, text )
{
   report.rows.push( { row, sample, pass, text } );
   Log( (pass === null ? "      " : pass ? "PASS  " : "FAIL  ") + row + " | " + sample + " | " + text );
   fs.writeFileSync( path.join( OUT, "scores-m11k.json" ), JSON.stringify( report, null, 1 ) );
}

// ----------------------------------------------------------------------------
// The core: the working tree's (a copy)
// ----------------------------------------------------------------------------

function CopyCore()
{
   if ( args.core )
      return path.resolve( args.core );
   const dir = path.join( M11K, "core-m11k" );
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
const PNG = require( path.join( ROOT, "tools", "png-node.js" ) );

// ----------------------------------------------------------------------------
// Reading and planning
// ----------------------------------------------------------------------------

const F = ( x, d ) => (typeof x === "number" && x === x) ? x.toFixed( d === undefined ? 2 : d ) : "-";
const Near = ( p, x, y, tol ) => p !== null && p !== undefined && Math.hypot( p.x - x, p.y - y ) <= tol;
const Hash = a => crypto.createHash( "sha1" ).update( Buffer.from( a.buffer, a.byteOffset, a.byteLength ) ).digest( "hex" );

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
 * An M42-field master: set "cropped" (R31_DIR) or "uncropped" (R35_DIR),
 * config "b" (f/7.94) or "cb" (and R35's rectangles). Returns { s, plan,
 * name } or null when the folder or the file is not there.
 */
function M42( set, filter, config )
{
   const env = (set === "cropped") ? "R31_DIR" : "R35_DIR";
   if ( !process.env[env] )
      return null;
   const dir = path.isAbsolute( process.env[env] ) ? process.env[env] : path.join( ROOT, "Sample Images", process.env[env] );
   if ( !fs.existsSync( dir ) )
      return null;
   const f = fs.readdirSync( dir ).filter( n => n.indexOf( "FILTER-" + filter + "_" ) >= 0 && /\.xisf$/i.test( n ) );
   if ( f.length !== 1 )
      return null;
   const s = ReadXISF( path.join( dir, f[0] ), {} );
   const planOptions = { focalRatio: 7.94 };
   if ( config === "cb" )
      planOptions.exclusion = { areas: JSON.parse( fs.readFileSync( path.join( OUT, "r35", "detect", set + "-" + filter + "-cb.json" ),
                                                                    "utf8" ) ).areas, cells: null };
   return { s, plan: PlanOf( s, planOptions ), name: "m42-" + set + "-" + filter + "-" + config };
}

/*
 * A sample of tests/local/samples.json with the harness's plan (its train
 * and pipeline options), as node-real.js plans it.
 */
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
 * One detection with the rule on or off: the result, the time, the hashes
 * of the corrected channels and of the report.
 */
function Detect( x, needSource )
{
   const { s, plan } = x;
   const maps = C.MLRBuildMaps( s.channels, s.width, s.height, plan.pipeline.factor );
   const options = Object.assign( {}, plan.pipeline, { maps, needSource, outputs: { corrected: true, mask: null, grid: false } } );
   const t = process.hrtime.bigint();
   const result = C.MLRRunPipeline( s.channels, s.width, s.height, options );
   const seconds = Number( process.hrtime.bigint() - t )/1e9;
   const corrected = (result.corrected !== null && result.corrected !== undefined) ? result.corrected.map( Hash ) : null;
   const r = { result, seconds, maps, corrected, reportHash: crypto.createHash( "sha1" ).update( JSON.stringify( result.report ) ).digest( "hex" ),
               changed: (result.removal !== null && result.removal !== undefined) ? result.removal.changed : 0,
               tested: result.located.noSourceTested, hidden: result.located.noSourceHidden || [] };
   Log( x.name + " (rule " + (needSource ? "on" : "off") + "): " + F( seconds, 1 ) + " s, " + result.lattices.length +
        " lattice(s) accepted, " + result.sources.length + " source(s), " + r.changed + " px changed; the rule's test evaluated " +
        r.tested + " time(s), refused " + result.noSource.length );
   if ( r.hidden.length > 0 )
      s_hidden.push( { name: x.name, hidden: r.hidden } );
   return r;
}

const s_hidden = [];
const Same = ( a, b ) => a.corrected !== null && b.corrected !== null && a.corrected.join() === b.corrected.join() &&
                         a.reportHash === b.reportHash;

/*
 * R37's stored record of a run (the prototype on M11h's core), or null.
 */
function R37Record( name, need )
{
   const f = path.join( OUT, "r37", "runs", name + "-rule-" + need + ".json" );
   return fs.existsSync( f ) ? JSON.parse( fs.readFileSync( f, "utf8" ) ) : null;
}

/*
 * The flux check a star-fitted lattice would get (the pipeline makes it
 * only for an accepted one): the model's light in the frame against the
 * detection's flux of the star it was fitted about (R37's measure).
 */
function WouldCheck( d, L )
{
   const located = d.result.located;
   if ( L.star === undefined || L.star === null || located.detection === undefined || (L.perChannel || []).length === 0 )
      return null;
   let near = null;
   for ( const c of located.detection.candidates )
   {
      const r = Math.hypot( c.x - L.star.x, c.y - L.star.y );
      if ( r <= 2*d.maps.factor + 6 && (near === null || r < near.r) )
         near = { c, r };
   }
   if ( near === null )
      return null;
   const ref = (L.perChannel.length === 1) ? 0 : Math.max( 0, L.perChannel.findIndex( p => p.accepted ) );
   const pc = L.perChannel[ref];
   const model = C.MLRLatticeModelMap( L, pc.amplitudes, d.maps );
   let reflected = 0;
   for ( let q = 0; q < model.length; ++q )
      reflected += model[q];
   reflected *= d.maps.factor*d.maps.factor;
   const c = near.c;
   const starFlux = (c.fluxPerChannel !== null && c.fluxPerChannel !== undefined) ?
                    c.fluxPerChannel[Math.min( pc.channel, c.fluxPerChannel.length - 1 )] : c.flux;
   return { star: { x: c.x, y: c.y }, ratio: (starFlux > 0) ? reflected/starFlux : Infinity };
}

const LatText = L => "K " + F( L.K, 1 ) + ", disc " + F( L.discRadius, 1 ) + ", z " + F( L.z ) + ", " +
                     F( L.score/Math.max( L.nullScore, 1e-30 ), 2 ) + " times its null";

// ----------------------------------------------------------------------------
// 1. The cropped Blue master
// ----------------------------------------------------------------------------

let blueOff = null;
let blue = null;
if ( Wanted( "blue" ) )
{
   blue = M42( "cropped", "Blue", "cb" );
   if ( blue === null )
      Row( "Blue, the false lattice", "cropped Blue", null, "not run: R31_DIR or the file is not there" );
   else
   {
      const on = Detect( blue, true );
      const r = on.result;
      const e = (r.noSource.length > 0) ? r.noSource[0] : null;
      const unchanged = on.corrected !== null && blue.s.channels.every( ( a, c ) => Hash( a ) === on.corrected[c] );
      Row( "Blue, the false lattice", "cropped Blue", r.lattices.length === 0 && on.changed === 0 && unchanged,
           r.lattices.length + " lattice(s) accepted, " + on.changed + " px changed (the corrected image " +
           (unchanged ? "equals" : "differs from") + " the input) [R37: 0; 12,436,394 with the rule off]; " + F( on.seconds, 0 ) + " s [124 s]" );
      // The 2027-01-01 battery: the false lattice is not accepted any more
      // before the star rule is asked, so there is nothing to refuse (the same
      // with reflectionEvidence, fitTurn, sizeTries and brightScan off)
      const neverProposed = e === null && on.tested === 0 && r.lattices.length === 0;
      Row( "Blue, the refused pattern", "cropped Blue",
           neverProposed || e !== null && Near( e.star, 3803, 203, 2 ) && e.ratio >= 5,
           (e === null) ? "no noSource entry; the rule asked " + on.tested + " time(s)" :
           "the star (" + F( e.star.x, 1 ) + ", " + F( e.star.y, 1 ) + "), ratio " + F( e.ratio, 2 ) + " [10.9]; K " + F( e.K, 1 ) +
           ", disc " + F( e.discRadius, 1 ) + ", z " + F( e.z ) + ", " + F( e.nullRatio, 2 ) + " times its null [K 14150.5, z 7.24, 9.52]; " +
           "others in reach " + JSON.stringify( (e.others || []).map( o => [ +o.x.toFixed( 1 ), +o.y.toFixed( 1 ), +o.ratio.toFixed( 1 ) ] ) ) +
           "; confirmedBy " + JSON.stringify( e.confirmedBy ) );
      const offer = C.MLRPipelineOfferCandidate( r );
      Row( "Blue, Remove anyway's offer", "cropped Blue", offer !== null && Near( offer.star, 1431, 2476, 2 ),
           (offer === null) ? "nothing offered" : "about (" + F( offer.star.x, 1 ) + ", " + F( offer.star.y, 1 ) + "): " + LatText( offer ) +
           " [K 7140.6, z 6.10]; its line: " + C.MLRPipelineCandidateNeed( offer ) );
      Row( "Blue, the lines", "cropped Blue", null, C.MLRNoSourceStatusLines( r, offer ).join( " | " ) + " || " +
           r.noSource.map( q => C.MLRNoSourceReportLine( q, C.MLRNoSourceState( r, q ) ) ).join( " | " ) );
      const later = r.located.candidates.filter( c => c.kind === "edge" || c.kind === "blind" );
      const ghosts = (r.located.ghostSources || []).map( g => "(" + F( g.x, 0 ) + ", " + F( g.y, 0 ) + ")" );
      Row( "Blue, after the refusal", "cropped Blue", null, "edge and blind candidates: " +
           ((later.length > 0) ? later.map( c => c.kind + " z " + F( c.z ) + (c.accepted ? " accepted" : "") ).join( ", " ) : "none") +
           "; ghost-only sources " + ((ghosts.length > 0) ? ghosts.join( ", " ) : "none") + " [the R0 230 ghost measured, not removed]; " +
           "the retry: " + C.MLRRetryStatusLine( r.located ) );
      if ( args.off === "1" )
      {
         blueOff = Detect( blue, false );
         const rec = R37Record( blue.name, false );
         Row( "Blue, the rule off", "cropped Blue", null, blueOff.changed + " px changed [12,436,394]; " +
              blueOff.result.lattices.map( LatText ).join( "; " ) + "; " + F( blueOff.seconds, 0 ) + " s [397 s]" +
              ((rec !== null) ? "; corrected " + ((rec.correctedHash.join() === blueOff.corrected.join()) ? "equal to" : "differs from") +
                                " R37's record" : "") );
      }
      blue.on = on;
   }
}

// ----------------------------------------------------------------------------
// 2. Green, 3. SII
// ----------------------------------------------------------------------------

function OnOff( row, x, extra )
{
   const on = Detect( x, true );
   const off = Detect( x, false );
   const same = Same( on, off );
   const rec = R37Record( x.name, true );
   const recSame = (rec !== null && on.corrected !== null) ? rec.correctedHash.join() === on.corrected.join() : null;
   const text = "the rule's test evaluated " + on.tested + " time(s); " + (same ? "bit for bit" : "DIFFERS") + " with the rule off" +
                ((recSame !== null) ? "; corrected " + (recSame ? "equal to" : "differs from") + " R37's record" : "") +
                "; " + on.changed + " px; " + F( on.seconds, 1 ) + " s on, " + F( off.seconds, 1 ) + " s off" +
                ((extra !== undefined) ? "; " + extra( on, off ) : "");
   Row( row, x.name, on.tested === 0 && same, text );
   return { on, off };
}

if ( Wanted( "green" ) )
{
   const x = M42( "cropped", "Green", "cb" );
   if ( x === null )
      Row( "Green", "cropped Green", null, "not run" );
   else
      OnOff( "Green", x, ( on ) =>
      {
         const all = on.result.allLattices.slice().sort( ( a, b ) => b.z - a.z ).slice( 0, 2 );
         return on.result.lattices.length + " accepted; the best: " + all.map( L =>
         {
            const w = WouldCheck( on, L );
            return LatText( L ) + " about (" + F( L.star ? L.star.x : NaN, 0 ) + ", " + F( L.star ? L.star.y : NaN, 0 ) + ")" +
                   ((w !== null) ? ", its flux check would read " + F( w.ratio, 2 ) : "");
         } ).join( "; " ) + " [z 8.95, 2.29, 5.4; z 8.79, 1.59, 9.1]";
      } );
}

if ( Wanted( "sii" ) )
   for ( const set of [ "cropped", "uncropped" ] )
   {
      const x = M42( set, "SII", "cb" );
      if ( x === null )
      {
         Row( "SII", set + " SII", null, "not run" );
         continue;
      }
      OnOff( "SII", x, ( on ) =>
      {
         const src = on.result.sources.find( q => q.method === "star" );
         const L = on.result.lattices[0];
         return ((L !== undefined) ? LatText( L ) : "no lattice") + "; the star's flux ratio " +
                ((src !== undefined && src.fluxCheck) ? F( src.fluxCheck.ratio, 3 ) : "-") +
                ((set === "cropped") ? " [K 9438.0, disc 574.4, z 9.08, 83.1; 3,202,941 px; 0.059]" :
                                       " [K 9455.6, disc 573.7, z 8.01, 85.4; 5,594,940 px; 0.065]");
      } );
   }

// ----------------------------------------------------------------------------
// 4. The OIII sub
// ----------------------------------------------------------------------------

if ( Wanted( "oiiiSub" ) )
{
   const x = Sample( "oiiiSub" );
   if ( x === null )
      Row( "The OIII sub", "oiiiSub", null, "not run" );
   else
   {
      const on = Detect( x, true );
      const off = Detect( x, false );
      const r = on.result;
      const s1 = r.sources.find( q => q.method === "star" && Near( q, 4869, 3172, 1 ) );
      const s1off = off.result.sources.find( q => q.method === "star" && Near( q, 4869, 3172, 1 ) );
      const e = (r.noSource.length > 0) ? r.noSource[0] : null;
      const L = (s1 !== undefined) ? s1.lattices[0] : undefined;
      const Loff = (s1off !== undefined) ? s1off.lattices[0] : undefined;
      const same = L !== undefined && Loff !== undefined && [ "K", "discRadius", "z" ].every( k => Object.is( L[k], Loff[k] ) ) &&
                   Object.is( L.patternCentre.x, Loff.patternCentre.x ) && Object.is( L.patternCentre.y, Loff.patternCentre.y );
      Row( "The OIII sub", "oiiiSub", r.sources.length === 1 && s1 !== undefined && e !== null && Near( e.star, 9413, 3041, 2 ) && same,
           r.sources.length + " source(s); S1 " + ((L !== undefined) ? LatText( L ) : "-") + ", " + on.changed + " px " +
           "[K 19017.8, disc 1151.2, z 22.11; 39,934,445 px]; as with the rule off: " + same + "; refused about " +
           ((e !== null) ? "(" + F( e.star.x, 0 ) + ", " + F( e.star.y, 0 ) + "), ratio " + F( e.ratio, 1 ) + ", K " + F( e.K, 1 ) : "-") +
           " [(9413, 3041), 41.4, K 20529.5]; " + F( on.seconds, 0 ) + " s on, " + F( off.seconds, 0 ) + " s off [174 s; 273 s]; " +
           "the rule off: " + off.result.sources.length + " source(s), " + off.changed + " px" );
   }
}

// ----------------------------------------------------------------------------
// 5. Unchanged samples, 6. the other M42-field runs
// ----------------------------------------------------------------------------

if ( Wanted( "unchanged" ) )
   for ( const name of [ "sirius", "ic2220", "ic2220EastApr", "ic2220SynFlip", "ha", "oiii", "haSub" ] )
   {
      const x = Sample( name );
      if ( x === null )
      {
         Row( "Unchanged", name, null, "not run: the file is not there" );
         continue;
      }
      OnOff( "Unchanged", x );
   }

if ( Wanted( "m42" ) )
   for ( const [ set, filter, config ] of [ [ "cropped", "OIII", "b" ], [ "cropped", "Red", "cb" ], [ "cropped", "Ha", "cb" ],
                                           [ "uncropped", "Blue", "cb" ], [ "uncropped", "Red", "cb" ], [ "uncropped", "OIII", "cb" ],
                                           [ "uncropped", "Ha", "cb" ] ] )
   {
      const x = M42( set, filter, config );
      if ( x === null )
      {
         Row( "Unchanged (M42 field)", set + " " + filter + " " + config, null, "not run" );
         continue;
      }
      const on = Detect( x, true );
      const rec = R37Record( x.name, true );
      const recSame = (rec !== null && on.corrected !== null) ? rec.correctedHash.join() === on.corrected.join() : null;
      Row( "Unchanged (M42 field)", x.name, on.tested === 0 && recSame !== false,
           "the rule's test evaluated " + on.tested + " time(s); " + on.result.lattices.length + " lattice(s), " + on.changed + " px; " +
           ((recSame === null) ? "no R37 record" : "corrected " + (recSame ? "equal to" : "differs from") + " R37's record") + "; " +
           F( on.seconds, 0 ) + " s" );
   }

// ----------------------------------------------------------------------------
// 7. The hidden cases, 8. pictures
// ----------------------------------------------------------------------------

Row( "The hidden cases", "all runs above", null, (s_hidden.length === 0) ? "none" :
     s_hidden.map( h => h.name + ": " + JSON.stringify( h.hidden ) ).join( "; " ) );

if ( Wanted( "pictures" ) && blue !== null && blueOff !== null )
{
   const s = blue.s;
   const W = s.width;
   const H = s.height;
   const b = 4;
   const bw = Math.floor( W/b );
   const bh = Math.floor( H/b );
   const Bin = data =>
   {
      const out = new Float64Array( bw*bh );
      for ( let j = 0; j < bh; ++j )
         for ( let i = 0; i < bw; ++i )
         {
            let sum = 0;
            for ( let jj = 0; jj < b; ++jj )
               for ( let ii = 0; ii < b; ++ii )
                  sum += data[(j*b + jj)*W + i*b + ii];
            out[j*bw + i] = sum/(b*b);
         }
      return out;
   };
   const Write = ( name, data, lo, hi ) =>
   {
      const px = Buffer.alloc( 3*bw*bh );
      for ( let k = 0; k < bw*bh; ++k )
      {
         let v = (data[k] - lo)/(hi - lo);
         v = Math.max( 0, Math.min( 1, Math.asinh( 50*((v === v) ? v : 0) )/Math.asinh( 50 ) ) );
         px[3*k] = px[3*k + 1] = px[3*k + 2] = Math.round( 255*v );
      }
      PNG.WritePNG( path.join( M11K, name + ".png" ), bw, bh, 3, px );
   };
   const before = Bin( s.channels[0] );
   const after = Bin( blueOff.result.corrected[0] );
   const sorted = Float64Array.from( before ).sort();
   const lo = sorted[Math.floor( 0.05*sorted.length )];
   const hi = sorted[Math.floor( 0.995*sorted.length )];
   Write( "blue-before", before, lo, hi );
   Write( "blue-rule-off", after, lo, hi );
   const removed = before.map( ( v, k ) => v - after[k] );
   const rs = Float64Array.from( removed ).sort();
   Write( "blue-rule-off-removed", removed, rs[Math.floor( 0.01*rs.length )], rs[Math.floor( 0.999*rs.length )] );
   Row( "Pictures for the owner", "cropped Blue", null, "tests/local/output/m11k/blue-*.png (with the rule on the image is unchanged: " +
        "blue-before.png)" );
}

Log( "done in " + ((Date.now() - T0)/60000).toFixed( 1 ) + " min; " + report.rows.filter( r => r.pass === false ).length + " failed" );

// ----------------------------------------------------------------------------
// EOF score-m11k.js - Released 2026-12-03
// ----------------------------------------------------------------------------
