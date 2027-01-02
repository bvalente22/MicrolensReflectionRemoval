// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness (not shipped)
// ----------------------------------------------------------------------------
// score-m11l.js - Released 2026-12-05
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
 * The rows of design section 9.3 (r) (revision 8.19, milestone M11l: Analyse
 * suggests the vane amount), through the built pipeline and
 * MLRAnalyseReflections() in Node. Holds no data and no path: the M42-field
 * masters are read from the folders named by the environment variables
 * R31_DIR (cropped) and R35_DIR (uncropped; . tests/local/r37/r37-env.sh
 * sets both), the contributed masters through tests/local/samples.json.
 * Everything written goes to tests/local/output/ (git-ignored).
 *
 *    node tests/local/score-m11l.js [core=<dir>] [rows=sii,ha,oiii,others]
 *
 *  1. SII uncropped and cropped (the owner's marks, rules 2, f/7.94): the
 *     master detected as the dialog does with the focal ratio typed, the
 *     entry applied through MLRPipelineApplyMarked() (Fit pattern), then
 *     Analyse at the defaults: no vane value; uncropped, (-1,0) judged and
 *     within 3 floors of 1; cropped, none judged. Recorded: every
 *     reflection's value, floor and reason; the analysis with
 *     analysis.vaneAmount false equal but for the vane fields; the
 *     measure's share of Analyse's time (at most a third). Twice: with the
 *     detection at the defaults, and as R38 measured it, without M11i's
 *     step (discSkyRetry false: the marked fit is then the only pattern);
 *     the (-1,0) row is R38's, so it is judged on the second, and with
 *     the analysis's edgeSuggestions false (R38 came before M11o; since
 *     D200 the vane measure sees the edge suggestions); with them, (-1,0)
 *     only within 3 errors of 1, judged or not.
 *  2. H-alpha (the contributed master, the pattern the detection finds): no
 *     vane value; the common value within 0.10 of 1; (-1,0) and (1,0)
 *     within 0.15 of 1. Recorded: (1,1).
 *  3. OIII (the same): no vane value. Recorded: every measure, the common
 *     value.
 *  4. The other samples of samples.json: where no vane shadows are drawn,
 *     the analysis equals the one with vaneAmount false bit for bit; where
 *     they are, every value and floor recorded.
 *
 * Writes tests/local/output/scores-m11l.txt and scores-m11l.json.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );

const ROOT = path.resolve( __dirname, "..", ".." );
const OUT = path.join( __dirname, "output" );
const M11L = path.join( OUT, "m11l" );
fs.mkdirSync( M11L, { recursive: true } );

const args = {};
for ( const a of process.argv.slice( 2 ) )
{
   const m = /^([A-Za-z0-9]+)=(.*)$/.exec( a );
   if ( m !== null )
      args[m[1]] = m[2];
}
const ROWS = (args.rows || "sii,ha,oiii,others").split( "," );
const Wanted = r => ROWS.indexOf( r ) >= 0;
const lines = [];
const T0 = Date.now();
function Log( text )
{
   const line = "[" + ((Date.now() - T0)/1000).toFixed( 0 ) + " s] " + text;
   lines.push( line );
   console.log( line );
   fs.writeFileSync( path.join( OUT, "scores-m11l.txt" ), lines.join( "\n" ) + "\n" );
}
const report = { rows: [] };
function Row( row, sample, pass, text )
{
   report.rows.push( { row, sample, pass, text } );
   Log( (pass === null ? "      " : pass ? "PASS  " : "FAIL  ") + row + " | " + sample + " | " + text );
   fs.writeFileSync( path.join( OUT, "scores-m11l.json" ), JSON.stringify( report, null, 1 ) );
}

// ----------------------------------------------------------------------------
// The core: the working tree's (a copy)
// ----------------------------------------------------------------------------

function CopyCore()
{
   if ( args.core )
      return path.resolve( args.core );
   const dir = path.join( M11L, "core-m11l" );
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
// Helpers
// ----------------------------------------------------------------------------

const F = ( x, d ) => (typeof x === "number" && x === x) ? x.toFixed( d === undefined ? 2 : d ) : "-";
const NONE = { corrected: false, mask: null, grid: false };

function ReadFile( file )
{
   const header = XISF.ReadXISFHeader( file );
   const image = header.images[0];
   const channels = [];
   for ( let c = 0; c < image.channels; ++c )
      channels.push( XISF.ReadXISFChannel( file, image, c ) );
   return { config: {}, file, image, channels, width: image.width, height: image.height };
}

/*
 * An M42-field master: set "uncropped" (R35_DIR) or "cropped" (R31_DIR).
 */
function ReadMaster( filter, set )
{
   const name = (set === "cropped") ? "R31_DIR" : "R35_DIR";
   const d = process.env[name];
   if ( !d )
      throw new Error( "set " + name + " (. tests/local/r37/r37-env.sh)" );
   const dir = path.isAbsolute( d ) ? d : path.join( ROOT, "Sample Images", d );
   const f = fs.readdirSync( dir ).filter( n => n.indexOf( "FILTER-" + filter + "_" ) >= 0 && /\.xisf$/i.test( n ) );
   if ( f.length !== 1 )
      throw new Error( "no single file for filter " + filter + " (" + f.length + ")" );
   return ReadFile( path.join( dir, f[0] ) );
}

function ReadSample( name )
{
   const config = JSON.parse( fs.readFileSync( path.join( __dirname, "samples.json" ), "utf8" ) ).samples[name];
   if ( config === undefined )
      return null;
   // a FITS sample (the single subs of M11d phase B) through R29's reader:
   // this reader takes XISF only, and the others row stopped at haSub
   if ( /\.fits?$/i.test( config.file ) )
      return require( path.join( __dirname, "r29", "r29-step1-common.js" ) ).ReadSample( name );
   const s = ReadFile( path.join( ROOT, config.file ) );
   s.config = config;
   return s;
}

/*
 * The plan as the session builds it; focalRatio: typed in the dialog.
 */
function PlanOf( s, focalRatio )
{
   const props = (s.image.properties || []).filter( p => typeof p.value === "string" || typeof p.value === "number" ||
                                                          typeof p.value === "boolean" );
   const history = [];
   for ( const p of props )
      if ( p.id === "PixInsight:ProcessingHistory" )
         for ( const id of C.MLRHistoryIdsFromXML( p.value ) )
            history.push( id );
   const planOptions = {};
   if ( s.config.train !== undefined && s.config.train !== null )
      planOptions.trains = C.MLRSeedOpticalTrains().concat( [ C.MLRNewOpticalTrain( s.config.train ) ] );
   if ( s.config.pipeline !== undefined )
      planOptions.pipeline = JSON.parse( JSON.stringify( s.config.pipeline ) );
   const plan = C.MLRPlanRun( {
      width: s.width, height: s.height, channelCount: s.channels.length, colour: s.channels.length > 1,
      keywords: s.image.keywords.map( k => ( { name: k.name, value: k.value, comment: k.comment } ) ),
      properties: props.map( p => ( { id: p.id, value: p.value } ) ), history }, planOptions );
   if ( focalRatio > 0 )
      plan.pipeline.focalRatio = focalRatio;
   return plan;
}

/*
 * The 2027-01-01 battery: since D339 the detection finds the SII pattern by
 * itself, and the marks, whose star is given 8.6 px beside the one found,
 * would be fitted where it is taken out already. These rows are about the
 * marks: the later searches are off.
 */
const AS_MARKED = { edgeSearch: false, sizeTries: false };

/*
 * The detection as the dialog runs it: { s, plan, options, result }.
 */
function Detect( s, focalRatio, label, extra )
{
   const plan = PlanOf( s, focalRatio );
   const maps = C.MLRBuildMaps( s.channels, s.width, s.height, plan.pipeline.factor );
   const options = Object.assign( {}, plan.pipeline, AS_MARKED, extra || {}, { maps, outputs: NONE } );
   const t = process.hrtime.bigint();
   const result = C.MLRRunPipeline( s.channels, s.width, s.height, options );
   C.MLRPipelineKeepBase( result );
   Log( label + ": " + s.width + " x " + s.height + "; detection " + F( Number( process.hrtime.bigint() - t )/1e9, 1 ) + " s, " +
        result.lattices.length + " lattice(s) accepted" );
   return { s, plan, options, result };
}

/*
 * Analyse as the dialog runs it, with and without the vane amount: { an,
 * off, seconds, secondsOff (each the median of three runs), adjust }.
 */
function Analyse( m, adjustFields )
{
   const adjust = C.MLRNewAdjust( adjustFields || {} );
   const ref = C.MLRPipelineReferenceChannel( m.result.sources );
   const Run = options =>
   {
      const t = process.hrtime.bigint();
      const an = C.MLRAnalyseReflections( m.result.located.maps, m.result, adjust, Object.assign( {}, m.plan.pipeline.analysis || {}, options,
                                                                                                    { ref } ) );
      return { an, seconds: Number( process.hrtime.bigint() - t )/1e9 };
   };
   // the times: the median of three runs each, alternated (the results are
   // the same every time)
   const Median3 = a => a.slice().sort( ( p, q ) => p - q )[1];
   const on = Run( {} );
   const off = Run( { vaneAmount: false } );
   const ts = [ on.seconds ];
   const tsOff = [ off.seconds ];
   for ( let k = 0; k < 2; ++k )
   {
      ts.push( Run( {} ).seconds );
      tsOff.push( Run( { vaneAmount: false } ).seconds );
   }
   return { an: on.an, off: off.an, seconds: Median3( ts ), secondsOff: Median3( tsOff ), adjust };
}

// one analysis with extra analysis options (no timing)
function AnalyseOnce( m, adjustFields, options )
{
   const ref = C.MLRPipelineReferenceChannel( m.result.sources );
   return C.MLRAnalyseReflections( m.result.located.maps, m.result, C.MLRNewAdjust( adjustFields || {} ),
                                   Object.assign( {}, m.plan.pipeline.analysis || {}, options, { ref } ) );
}

const VaneValues = an => an.rows.filter( r => r.suggestion !== null && r.suggestion.vane !== undefined );

/*
 * The analysis without the vane measure's own fields (the rows' vane
 * suggestion, mark and record, the summary's vane lines, analysis.vane):
 * where nothing is suggested it equals the analysis with vaneAmount false.
 */
function WithoutVane( an )
{
   const Plain = x => JSON.parse( JSON.stringify( x, ( k, v ) => ArrayBuffer.isView( v ) ? Array.from( v ) : v ) );
   const rows = an.rows.map( r =>
   {
      const o = Plain( { sourceId: r.sourceId, key: r.key, verdict: r.verdict, sentence: r.sentence, scores: r.scores,
                         suggestion: r.suggestion, marks: r.marks } );
      if ( o.marks !== undefined )
         delete o.marks.vane;
      return o;
   } );
   const summary = an.summary.filter( l => l.indexOf( "Vane shadows: measured" ) !== 0 && l.indexOf( "Together the reflections" ) !== 0 );
   return JSON.stringify( { rows, summary } );
}

function Describe( r )
{
   const vm = r.vaneMeasured;
   if ( vm === undefined )
      return r.label + ": " + r.verdict + ", no vane measure";
   return r.label + ": " + ((vm.why === "few pieces") ? "too few pieces" : F( vm.value ) + " ± " + F( vm.error ) +
          (vm.judged ? " (judged)" : " (not judged)")) + ", " + vm.why + (vm.suggested !== null ? " -> " + F( vm.suggested ) : "") +
          "; pieces " + vm.pieces + " on " + vm.arms + " arms, sigma " + F( vm.sigma, 3 ) + ", null " + F( vm.nullRms, 3 ) +
          "; verdict " + r.verdict + ", contrast " + F( r.scores.contrast );
}

function Record( label, a )
{
   for ( const r of a.an.rows )
      if ( r.vaneMeasured !== undefined || r.kind === "disc" )
         Log( "   " + label + " " + Describe( r ) );
   for ( const l of a.an.summary )
      Log( "   " + label + " summary: " + l );
   if ( a.an.vane !== undefined )
      for ( const L of a.an.vane.lattices )
         Log( "   " + label + " common value " + F( L.common ) + " ± " + F( L.error ) + " (" + L.judged + " judged), differs " +
              L.differs + ", firm " + L.firm );
}

function Share( label, a )
{
   const extra = a.seconds - a.secondsOff;
   Row( "Time", label, extra <= a.secondsOff/3, "Analyse " + F( a.seconds, 2 ) + " s, without the measure " + F( a.secondsOff, 2 ) +
        " s: the measure " + F( extra, 2 ) + " s (" + F( 100*extra/a.secondsOff, 0 ) + " %; at most a third)" );
}

// ----------------------------------------------------------------------------
// 1. SII, the owner's marks
// ----------------------------------------------------------------------------

if ( Wanted( "sii" ) )
{
   const cases = [ [ "uncropped", [ [ 3170, 2594 ], [ 1452, 876 ] ], [ 1530.5, 2565.5 ] ],
                   [ "cropped", [ [ 3067, 2506 ], [ 1349, 788 ] ], [ 1427.5, 2477.5 ] ] ];
   const variants = [ [ "", {} ], [ ", without M11i's step", { discSkyRetry: false } ] ];
   for ( const [ set, marks, star ] of cases )
   for ( const [ variantLabel, extra ] of variants )
   {
      const label = "SII, " + set + variantLabel;
      const asR38 = variantLabel.length > 0;
      const m = Detect( ReadMaster( "SII", set ), 7.94, label, extra );
      const entry = { marks: marks.map( q => [ q[0], q[1], 0 ] ), star, starBy: "click", fit: null, rules: 2 };
      const t = process.hrtime.bigint();
      C.MLRPipelineApplyMarked( m.s.channels, m.s.width, m.s.height, m.result, C.MLRNewAdjust( { marked: [ entry ] } ),
                                Object.assign( {}, m.options ) );
      Log( label + ": marked fit " + F( Number( process.hrtime.bigint() - t )/1e9, 1 ) + " s" );
      for ( const src of m.result.sources )
         for ( const L of src.lattices )
         {
            const v = (L.vanes !== null && L.vanes !== undefined && L.vanes.mode !== "mask") ? L.vanes : null;
            Log( label + ": " + src.id + (src.marked === true ? " (marked)" : "") + " K " + F( L.K, 1 ) + ", disc " +
                 F( L.discRadius, 1 ) + ", vanes " + ((v !== null) ? v.anglesDeg.map( x => F( x, 2 ) ).join( "/" ) + " depth " +
                 F( v.depth ) : "none" + ((L.vaneRule !== null && L.vaneRule !== undefined && L.vaneRule.reason) ? " (" + L.vaneRule.reason + ")" : "")) );
         }
      const a = Analyse( m, { marked: [ entry ] } );
      Record( label, a );
      const values = VaneValues( a.an );
      Row( label, "SII", values.length === 0, (values.length === 0) ? "no vane value set" :
           "vane values set: " + values.map( r => r.label + " " + F( r.suggestion.vane ) ).join( ", " ) );
      const judged = a.an.rows.filter( r => r.vaneMeasured !== undefined && r.vaneMeasured.judged );
      if ( set === "uncropped" )
      {
         const Minus10 = an =>
         {
            const r = an.rows.find( q => q.key === "-1,0" && q.vaneMeasured !== undefined ) || an.rows.find( q => q.key === "-1,0" );
            return (r !== undefined) ? r.vaneMeasured : undefined;
         };
         const Text = vm => (vm !== undefined) ? F( vm.value ) + " ± " + F( vm.error ) + ", judged " + vm.judged : "not measured";
         const Within = vm => vm !== undefined && Math.abs( vm.value - 1 ) <= 3*vm.error;
         const vm = Minus10( a.an );
         if ( asR38 )
         {
            // R38 measured it before M11o: since D200 the vane measure sees
            // the edge suggestions, and (-1,0)'s soft edge widens its error
            // (0.28 -> 0.39, so not judged; found 2026-12-05). R38's setup
            // is the analysis without the edge step (M11n's, bit for bit)
            const r38 = Minus10( AnalyseOnce( m, { marked: [ entry ] }, { edgeSuggestions: false } ) );
            Row( label + " (-1,0), as R38 (no edge step)", "SII", r38 !== undefined && r38.judged === true && Within( r38 ),
                 Text( r38 ) + " [R38: 1.02 ± 0.28]" );
            Row( label + " (-1,0), with the edge step (D200)", "SII", Within( vm ),
                 Text( vm ) + "; within 3 errors of 1, judged or not" );
         }
         else
            Row( label + " (-1,0)", "SII", null, Text( vm ) + " [R38: 1.02 ± 0.28]" );
      }
      else
         Row( label + ": none judged", "SII", judged.length === 0, judged.length + " judged" +
              ((judged.length > 0) ? ": " + judged.map( r => r.label + " " + F( r.vaneMeasured.value ) + " ± " + F( r.vaneMeasured.error ) ).join( ", " ) : "") );
      Row( label + ": the rest as without the measure", "SII", WithoutVane( a.an ) === WithoutVane( a.off ),
           (WithoutVane( a.an ) === WithoutVane( a.off )) ? "rows and summary equal but for the vane fields" : "they differ" );
      Share( label, a );
   }
}

// ----------------------------------------------------------------------------
// 2, 3. The contributed H-alpha and OIII masters (the detection's pattern)
// ----------------------------------------------------------------------------

function Sample( name, rowLabel, check )
{
   const s = ReadSample( name );
   if ( s === null )
   {
      Row( rowLabel, name, null, "not in samples.json: not run" );
      return;
   }
   const m = Detect( s, 0, rowLabel );
   const first = Analyse( m, {} );
   // the dialog's Analyse sets the other suggestions; the measure already
   // runs after them (D178), so one Analyse is the measure as designed
   Record( rowLabel, first );
   const values = VaneValues( first.an );
   Row( rowLabel, name, values.length === 0, (values.length === 0) ? "no vane value set" :
        "vane values set: " + values.map( r => r.label + " " + F( r.suggestion.vane ) ).join( ", " ) );
   if ( check !== undefined )
      check( first.an );
   Share( rowLabel, first );
}

if ( Wanted( "ha" ) )
   Sample( "ha", "H-alpha", an =>
   {
      const L = (an.vane !== undefined) ? an.vane.lattices[0] : null;
      Row( "H-alpha common value", "ha", L !== null && Math.abs( L.common - 1 ) <= 0.10,
           (L !== null) ? F( L.common ) + " ± " + F( L.error ) + " [R38: 1.01 ± 0.09]" : "not measured" );
      for ( const key of [ "-1,0", "1,0" ] )
      {
         const r = an.rows.find( q => q.key === key );
         const vm = (r !== undefined) ? r.vaneMeasured : undefined;
         Row( "H-alpha (" + key + ")", "ha", vm !== undefined && Math.abs( vm.value - 1 ) <= 0.15,
              (vm !== undefined) ? F( vm.value ) + " ± " + F( vm.error ) : "not measured" );
      }
      const r = an.rows.find( q => q.key === "1,1" );
      Row( "H-alpha (1,1)", "ha", null, (r !== undefined && r.vaneMeasured !== undefined) ?
           F( r.vaneMeasured.value ) + " ± " + F( r.vaneMeasured.error ) + ", " + r.vaneMeasured.why + " [R38: 1.43 ± 0.25]" : "not measured" );
   } );

if ( Wanted( "oiii" ) )
   Sample( "oiii", "OIII", an =>
   {
      const L = (an.vane !== undefined) ? an.vane.lattices[0] : null;
      Row( "OIII common value", "oiii", null, (L !== null) ? F( L.common ) + " ± " + F( L.error ) + ", differs " + L.differs +
           " [R38: 1.15 ± 0.06, no clear difference]" : "not measured" );
   } );

// ----------------------------------------------------------------------------
// 4. The other samples
// ----------------------------------------------------------------------------

if ( Wanted( "others" ) )
{
   const all = JSON.parse( fs.readFileSync( path.join( __dirname, "samples.json" ), "utf8" ) ).samples;
   for ( const name of Object.keys( all ).filter( n => n !== "ha" && n !== "oiii" ) )
   {
      const s = ReadSample( name );
      const m = Detect( s, 0, name );
      const a = Analyse( m, {} );
      if ( a.an.vane === undefined )
      {
         const Plain = x => JSON.stringify( x, ( k, v ) => ArrayBuffer.isView( v ) ? Array.from( v ) : v );
         Row( "Unchanged", name, Plain( a.an ) === Plain( a.off ), "no vane shadows drawn: " +
              ((Plain( a.an ) === Plain( a.off )) ? "bit for bit as with vaneAmount false" : "the analyses differ") );
      }
      else
      {
         Record( name, a );
         const values = VaneValues( a.an );
         Row( "Recorded", name, null, a.an.vane.measured + " of " + a.an.vane.discs + " measured, " + values.length + " suggested" );
      }
   }
}

Log( "done in " + F( (Date.now() - T0)/1000, 0 ) + " s" );

// ----------------------------------------------------------------------------
// EOF score-m11l.js - Released 2026-12-05
