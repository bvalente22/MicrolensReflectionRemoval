// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness (not shipped)
// ----------------------------------------------------------------------------
// score-m11m.js - Released 2026-12-03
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
 * The rows of design section 9.3 for milestone M11m (revision 8.20, design
 * 7.31: the centre reflection of a marked or forced pattern), through the
 * built pipeline in Node. Holds no data and no path: the uncropped
 * M42-field SII master is read from the folder named by the environment
 * variable R35_DIR (. tests/local/r37/r37-env.sh sets it). Everything
 * written goes to tests/local/output/ (git-ignored).
 *
 *    node tests/local/score-m11m.js [core=<dir>] [rows=marked,fallback,forced,others]
 *
 *  1. marked: the master detected as the dialog does, the owner's marks
 *     (rules 2) applied through MLRPipelineApplyMarked(): uncropped at
 *     f/7.95 typed and at R39's 4850/610, cropped at f/7.95. The marked
 *     source's own zero order is forced and removed, its radius within 2 %
 *     of the disc radius (R39: R 575.2 of 580.6, edge 8.8 sigma, amplitude
 *     1.83e-5); the outer line at most half of the image's (R39: outer 17 %
 *     -> 7 %, hole 61 % -> 47 % of 1.93e-5); the lattice as with
 *     centreForced false (M11l), whose own state is recorded.
 *  2. fallback: uncropped at f/7.95 with the zero order's own component
 *     set aside (centreSetAside, a test option): the lattice's own disc at
 *     the pattern's middle; its steps recorded (R39: 1.22e-5 at the outer
 *     edge, 3.86e-5 at the hole, by least squares); the outer line falls
 *     (R39: 15 % -> 8 %).
 *  3. forced: [Search harder] (secondPass "force"), then [Remove anyway] on
 *     its offer: the forced source gets its ghost fit and its centre
 *     reflection (R39: before M11m, ghosts empty).
 *  4. others: the contributed H-alpha and OIII masters (tests/local/
 *     samples.json), the detection's pattern: no centre reflection is
 *     added where the tool accepts the lattice by itself.
 *
 * The lines (R39's measure): about the reflection's centre, in 16 sectors
 * and 2 px rings within 0.12 R of each edge, each sector's median profile
 * less its straight line; the rms over the rings within two edge widths of
 * the sector mean ("ring"), in % of 1.93e-5 (R39's unit, the least-squares
 * amplitude of the measured edge).
 *
 * Writes tests/local/output/scores-m11m.txt and scores-m11m.json.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );

const ROOT = path.resolve( __dirname, "..", ".." );
const OUT = path.join( __dirname, "output" );
const M11M = path.join( OUT, "m11m" );
fs.mkdirSync( M11M, { recursive: true } );

const args = {};
for ( const a of process.argv.slice( 2 ) )
{
   const m = /^([A-Za-z0-9]+)=(.*)$/.exec( a );
   if ( m !== null )
      args[m[1]] = m[2];
}
const ROWS = (args.rows || "marked,fallback,forced,others").split( "," );
const Wanted = r => ROWS.indexOf( r ) >= 0;
const lines = [];
const T0 = Date.now();
function Log( text )
{
   const line = "[" + ((Date.now() - T0)/1000).toFixed( 0 ) + " s] " + text;
   lines.push( line );
   console.log( line );
   fs.writeFileSync( path.join( OUT, "scores-m11m.txt" ), lines.join( "\n" ) + "\n" );
}
const report = { rows: [] };
function Row( row, sample, pass, text )
{
   report.rows.push( { row, sample, pass, text } );
   Log( (pass === null ? "      " : pass ? "PASS  " : "FAIL  ") + row + " | " + sample + " | " + text );
   fs.writeFileSync( path.join( OUT, "scores-m11m.json" ), JSON.stringify( report, null, 1 ) );
}

// ----------------------------------------------------------------------------
// The core: the working tree's (a copy)
// ----------------------------------------------------------------------------

function CopyCore()
{
   if ( args.core )
      return path.resolve( args.core );
   const dir = path.join( M11M, "core-m11m" );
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
const E = x => (typeof x === "number" && x === x) ? x.toExponential( 2 ) : "-";
const NONE = { corrected: false, mask: null, grid: false };
const UNIT = 1.93e-5;
const MARKS = {
   uncropped: { marks: [ [ 3170, 2594, 0 ], [ 1452, 876, 0 ] ], star: [ 1530.5, 2565.5 ], starBy: "click", fit: null, rules: 2 },
   cropped: { marks: [ [ 3067, 2506, 0 ], [ 1349, 788, 0 ] ], star: [ 1427.5, 2477.5 ], starBy: "click", fit: null, rules: 2 }
};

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
 * The SII master: set "uncropped" (R35_DIR; the file without "autocrop")
 * or "cropped" (R31_DIR).
 */
function ReadSII( set )
{
   const name = (set === "cropped") ? "R31_DIR" : "R35_DIR";
   const d = process.env[name];
   if ( !d )
      throw new Error( "set " + name + " (. tests/local/r37/r37-env.sh)" );
   const dir = path.isAbsolute( d ) ? d : path.join( ROOT, "Sample Images", d );
   const f = fs.readdirSync( dir ).filter( n => n.indexOf( "FILTER-SII_" ) >= 0 && /\.xisf$/i.test( n ) &&
                                                (set === "cropped" || !/autocrop/i.test( n )) );
   if ( f.length !== 1 )
      throw new Error( "no single " + set + " SII file (" + f.length + ")" );
   return ReadFile( path.join( dir, f[0] ) );
}

function ReadSample( name )
{
   const config = JSON.parse( fs.readFileSync( path.join( __dirname, "samples.json" ), "utf8" ) ).samples[name];
   if ( config === undefined )
      return null;
   const s = ReadFile( path.join( ROOT, config.file ) );
   s.config = config;
   return s;
}

/*
 * The plan as the session builds it, the focal ratio typed in the dialog.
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
function Detect( s, label, extra, focalRatio )
{
   const plan = PlanOf( s, (focalRatio === undefined) ? 7.95 : focalRatio );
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
 * MLRPipelineApplyMarked() under adjust fields and extra options; returns
 * { adjust, seconds }.
 */
function Apply( m, fields, extra )
{
   const adjust = C.MLRNewAdjust( fields );
   const t = process.hrtime.bigint();
   C.MLRPipelineApplyMarked( m.s.channels, m.s.width, m.s.height, m.result, adjust, Object.assign( {}, m.options, extra || {} ) );
   return { adjust, seconds: Number( process.hrtime.bigint() - t )/1e9 };
}

function Corrected( m, adjust )
{
   const plan = C.MLRPipelineRemovalPlan( m.result.sources, m.result.lattices, m.s.width, m.s.height, m.s.channels.length,
                                          Object.assign( {}, m.options, { adjust } ) );
   return C.MLRApplyRemoval( m.s.channels, m.s.width, m.s.height, plan, { skyModels: m.result.located.skyModels } ).channels[0];
}

function Median( a )
{
   if ( a.length === 0 )
      return NaN;
   const b = Float64Array.from( a ).sort();
   return (b.length & 1) ? b[b.length >> 1] : 0.5*(b[(b.length >> 1) - 1] + b[b.length >> 1]);
}

/*
 * R39's lines about a circle (cx, cy, R, hole radius eps R, edge width w)
 * in image data: { outer, hole } in % of UNIT.
 */
function Lines( data, W, H, cx, cy, R, eps, w )
{
   const S = 16, DR = 2;
   const out = {};
   for ( const [ name, r0 ] of [ [ "outer", R ], [ "hole", eps*R ] ] )
   {
      const ZH = 0.12*R;
      const NB = Math.floor( 2*ZH/DR );
      const bins = [];
      for ( let k = 0; k < S*NB; ++k )
         bins.push( { v: [], u: 0 } );
      const x0 = Math.max( 0, Math.floor( cx - r0 - ZH ) ), x1 = Math.min( W - 1, Math.ceil( cx + r0 + ZH ) );
      const y0 = Math.max( 0, Math.floor( cy - r0 - ZH ) ), y1 = Math.min( H - 1, Math.ceil( cy + r0 + ZH ) );
      for ( let y = y0; y <= y1; ++y )
         for ( let x = x0; x <= x1; ++x )
         {
            const dx = x - cx, dy = y - cy;
            const u = Math.hypot( dx, dy ) - r0;
            if ( u < -ZH || u >= ZH )
               continue;
            const b = Math.floor( (u + ZH)/DR );
            if ( b >= NB )
               continue;
            let th = Math.atan2( dy, dx );
            if ( th < 0 )
               th += 2*Math.PI;
            const s = Math.min( S - 1, Math.floor( th/(2*Math.PI)*S ) );
            const bin = bins[s*NB + b];
            bin.v.push( data[y*W + x] );
            bin.u += u;
         }
      // each sector's median profile less its straight line
      const prof = new Float64Array( S*NB ).fill( NaN );
      const uu = new Float64Array( S*NB );
      for ( let s = 0; s < S; ++s )
      {
         let s0 = 0, s1 = 0, s2 = 0, t0 = 0, t1 = 0;
         for ( let b = 0; b < NB; ++b )
         {
            const bin = bins[s*NB + b];
            if ( bin.v.length < 30 )
               continue;
            const k = s*NB + b;
            uu[k] = bin.u/bin.v.length;
            prof[k] = Median( bin.v );
            s0++; s1 += uu[k]; s2 += uu[k]*uu[k]; t0 += prof[k]; t1 += prof[k]*uu[k];
         }
         if ( s0 < 3 )
         {
            for ( let b = 0; b < NB; ++b )
               prof[s*NB + b] = NaN;
            continue;
         }
         const det = s0*s2 - s1*s1, a = (t0*s2 - t1*s1)/det, bb = (s0*t1 - s1*t0)/det;
         for ( let b = 0; b < NB; ++b )
         {
            const k = s*NB + b;
            if ( prof[k] === prof[k] )
               prof[k] -= a + bb*uu[k];
         }
      }
      // the ring: the rms over ring pairs within 2 edge widths of the mean
      let r2 = 0, n = 0;
      for ( let b = 0; b + 1 < NB; b += 2 )
      {
         let m0 = 0, cn = 0, u0 = 0;
         for ( let s = 0; s < S; ++s )
         {
            let a = 0, an = 0;
            for ( let q = 0; q < 2; ++q )
            {
               const k = s*NB + b + q;
               if ( prof[k] === prof[k] )
               {
                  a += prof[k];
                  an++;
                  u0 = uu[k];
               }
            }
            if ( an > 0 )
            {
               m0 += a/an;
               cn++;
            }
         }
         if ( cn === 0 || Math.abs( u0 ) > 2*w )
            continue;
         m0 /= cn;
         r2 += m0*m0;
         n++;
      }
      out[name] = (n > 0) ? 100*Math.sqrt( r2/n )/UNIT : NaN;
   }
   return out;
}

function Describe( g )
{
   const pc = g.perChannel[0];
   return "R " + F( g.R0, 1 ) + " about (" + F( g.centre.x, 1 ) + ", " + F( g.centre.y, 1 ) + "), eps " + F( g.epsilon, 3 ) + ", " +
          g.centreReflection + ", edge " + F( g.edgeZ, 2 ) + " sigma, amplitude " + E( pc.amplitude ) + ", steps " + E( pc.edgeStep ) +
          " / " + E( pc.holeStep ) + ", gradient " + F( g.gradient, 3 ) + ", forced " + g.forced + ", note " + g.note;
}

/*
 * The lines about ghost g before and after the removal under adjust.
 *
 * The rule: share, the largest after/before of the outer line that passes.
 */
function LineRows( m, label, g, adjust, wanted, share )
{
   const W = m.s.width, H = m.s.height;
   const w = g.perChannel[0].edgeWidth;
   const before = Lines( m.s.channels[0], W, H, g.centre.x, g.centre.y, g.R0, g.epsilon, w );
   const after = Lines( Corrected( m, adjust ), W, H, g.centre.x, g.centre.y, g.R0, g.epsilon, w );
   Row( label + ": the outer line", "SII", after.outer <= share*before.outer,
        F( before.outer, 1 ) + " % -> " + F( after.outer, 1 ) + " % of " + E( UNIT ) + ", at most " + F( share, 2 ) + " of it (" +
        wanted.outer + ")" );
   Row( label + ": the hole's line", "SII", null, F( before.hole, 1 ) + " % -> " + F( after.hole, 1 ) + " % (" + wanted.hole + ")" );
}

// ----------------------------------------------------------------------------
// 1, 2. The owner's marks
// ----------------------------------------------------------------------------

/*
 * The lattice's fitted values, to compare with and without the switch.
 */
function LatticeKey( L )
{
   return JSON.stringify( { K: L.K, s: L.s, R: L.discRadius, c: L.patternCentre, eps: L.epsilon, w: L.edgeWidth,
                            a: L.perChannel.map( p => Array.from( p.amplitudes ) ) } );
}

const s_sii = {};
function SII( set )
{
   if ( s_sii[set] === undefined )
      s_sii[set] = ReadSII( set );
   return s_sii[set];
}

if ( Wanted( "marked" ) )
   for ( const [ set, focal, focalLabel ] of [ [ "uncropped", 7.95, "f/7.95" ], [ "uncropped", 4850/610, "R39's f/7.9508" ],
                                               [ "cropped", 7.95, "f/7.95" ] ] )
   {
      const label = "marked, " + set + ", " + focalLabel;
      const m = Detect( SII( set ), label, {}, focal );
      const marks = MARKS[set];
      // M11l: the switch off
      let a = Apply( m, { marked: [ marks ] }, { centreForced: false, centreFallback: false } );
      let src = m.result.sources.find( q => q.marked === true );
      const latticeOff = LatticeKey( src.lattices[0] );
      const own = (src.ghosts || []).find( g => g.ownZero === true ) || null;
      Row( label + ", centreForced false (M11l)", "SII", null,
           "marked fit " + F( a.seconds, 1 ) + " s; " + ((own !== null) ? "own zero order " + own.note + " (tests " +
           JSON.stringify( [ own.tests.edge, own.tests.disc, own.tests.amplitude, own.tests.flat, own.tests.halo, own.tests.flux ] ) +
           ", flatness " + JSON.stringify( (own.tests.flatness || []).map( v => v && +v.ratio.toFixed( 3 ) ) ) + ")" : "no own zero order") +
           " [R39: measured, not removed, test 4 -0.316]" );
      a = Apply( m, { marked: [ marks ] } );
      src = m.result.sources.find( q => q.marked === true );
      const g = C.MLRCentreGhost( src );
      const L = src.lattices[0];
      Log( label + ": marked fit " + F( a.seconds, 1 ) + " s; status: " + C.MLRCentreStatusText( src, a.adjust ) );
      for ( const l of C.MLRCentreReportLines( m.result, a.adjust ) )
         Log( label + ": report: " + l );
      const removed = g !== null && C.MLRAdjustGhostSelected( g, a.adjust ) && g.perChannel[0].amplitude > 0;
      Row( label + ": the centre reflection removed", "SII",
           removed && g.centreReflection === "measured" && Math.abs( g.R0/L.discRadius - 1 ) <= 0.02,
           (g !== null) ? Describe( g ) + "; disc radius " + F( L.discRadius, 1 ) +
                          " [R39: R 575.2 of 580.6, edge 8.77 sigma, amplitude 1.83e-5, gradient -0.772]" : "none" );
      Row( label + ": the lattice as M11l", "SII", LatticeKey( L ) === latticeOff,
           (LatticeKey( L ) === latticeOff) ? "bit for bit" : "it differs" );
      if ( g !== null )
         LineRows( m, label, g, a.adjust, { outer: "R39: 17 % -> 7 %", hole: "R39: 61 % -> 47 %" }, 0.5 );
   }

if ( Wanted( "fallback" ) )
{
   const m = Detect( SII( "uncropped" ), "fallback" );
   const a = Apply( m, { marked: [ MARKS.uncropped ] }, { centreSetAside: true } );
   const src = m.result.sources.find( q => q.marked === true );
   const g = C.MLRCentreGhost( src );
   const L = src.lattices[0];
   Log( "fallback: marked fit " + F( a.seconds, 1 ) + " s; status: " + C.MLRCentreStatusText( src, a.adjust ) );
   const ok = g !== null && g.centreReflection === "fallback" && C.MLRAdjustGhostSelected( g, a.adjust );
   Row( "fallback: the lattice's own disc removed", "SII", ok,
        (g !== null) ? Describe( g ) + "; the lattice R " + F( L.discRadius, 1 ) + " about (" + F( L.patternCentre.x, 1 ) + ", " +
                       F( L.patternCentre.y, 1 ) + ") [R39: 1.22e-5 / 3.86e-5 by least squares]" : "none" );
   if ( g !== null )
      LineRows( m, "fallback", g, a.adjust, { outer: "R39: 15 % -> 8 %", hole: "R39: not given" }, 1 );
}

// ----------------------------------------------------------------------------
// 3. [Search harder], then [Remove anyway]
// ----------------------------------------------------------------------------

if ( Wanted( "forced" ) )
{
   const m = Detect( SII( "uncropped" ), "SII Search harder", { secondPass: "force" } );
   const offer = C.MLRPipelineOfferCandidate( m.result );
   if ( offer === null )
      Row( "forced: the offer", "SII", false, "none" );
   else
   {
      Log( "offer K " + F( offer.K, 1 ) + ", disc " + F( offer.discRadius, 1 ) + ", star (" + F( offer.star.x, 1 ) + ", " +
           F( offer.star.y, 1 ) + ")" );
      const forced = [ [ offer.star.x, offer.star.y ] ];
      let a = Apply( m, { forced }, { forcedGhostFit: false } );
      let src = m.result.sources.find( q => q.forcedByUser === true );
      Row( "forced, forcedGhostFit false", "SII", src !== undefined && (src.ghosts || []).length === 0,
           (src !== undefined) ? (src.ghosts || []).length + " ghosts [M11l: none]" : "no forced source" );
      a = Apply( m, { forced } );
      src = m.result.sources.find( q => q.forcedByUser === true );
      const g = (src !== undefined) ? C.MLRCentreGhost( src ) : null;
      Log( "Remove anyway " + F( a.seconds, 1 ) + " s; " + ((src !== undefined) ? src.ghosts.length + " ghosts; status: " +
           C.MLRCentreStatusText( src, a.adjust ) : "no forced source") );
      for ( const l of C.MLRCentreReportLines( m.result, a.adjust ) )
         Log( "report: " + l );
      Row( "forced: the centre reflection removed", "SII", g !== null && C.MLRAdjustGhostSelected( g, a.adjust ) && g.perChannel[0].amplitude > 0,
           (g !== null) ? Describe( g ) : "none" );
      if ( g !== null )
         LineRows( m, "forced", g, a.adjust, { outer: "the marked row's", hole: "the marked row's" }, 0.5 );
   }
}

// ----------------------------------------------------------------------------
// 4. The contributed masters, the detection's pattern
// ----------------------------------------------------------------------------

if ( Wanted( "others" ) )
   for ( const name of [ "ha", "oiii" ] )
   {
      const s = ReadSample( name );
      if ( s === null )
      {
         Row( "others", name, null, "not in samples.json: not run" );
         continue;
      }
      const m = Detect( s, name, {}, 0 );
      const report = JSON.stringify( m.result.report );
      const a = Apply( m, {} );
      const centre = m.result.sources.filter( q => C.MLRCentreGhost( q ) !== null );
      Row( "others: no centre reflection added", name, centre.length === 0 && JSON.stringify( m.result.report ) === report &&
           C.MLRCentreReportLines( m.result, a.adjust ).length === 0,
           m.result.lattices.length + " lattice(s) accepted; " + centre.length + " centre reflection(s); the report " +
           ((JSON.stringify( m.result.report ) === report) ? "as detected" : "changed") );
   }

Log( "done in " + F( (Date.now() - T0)/1000, 0 ) + " s" );

// ----------------------------------------------------------------------------
// EOF score-m11m.js - Released 2026-12-03
