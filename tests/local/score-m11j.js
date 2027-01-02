// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness (not shipped)
// ----------------------------------------------------------------------------
// score-m11j.js - Released 2026-12-02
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
 * The rows of design section 9.3 (p) (revision 8.17, milestone M11j: vane
 * shadows where few reflections are in view; a vane amount per reflection),
 * through the built pipeline in Node. Holds no data and no path: the
 * M42-field masters are read through the local harness of R31
 * (tests/local/r31/, git-ignored; the data folder is named by the
 * environment variable R31_DIR). The uncropped masters are the files of the
 * same filter without "autocrop" in their name, in a folder under it; a
 * telescope profile, when one is there, is its *profile*.json. Everything
 * written goes to tests/local/output/ (git-ignored).
 *
 *    node tests/local/score-m11j.js [core=<dir>]
 *         [rows=sii,off,profile,turned,others,saved,removal,amount,unchanged,pictures]
 *
 * Each master is detected once as the dialog does with the focal ratio
 * typed (f/7.95); every entry is then applied alone through
 * MLRPipelineApplyMarked(), as Fit pattern does, with markedVaneFew false
 * (M11h's statements) and true.
 *
 *  1. SII uncropped, the owner's marks (3170, 2594) and (1452, 876), the
 *     star (1530.5, 2565.5), rules 2; and SII cropped, (3067, 2506) and
 *     (1349, 788): shadows from the few rule within 1 degree of 43.3 and
 *     133.2; the cross at 5 or more, each line at 3 or more; the depth 0.35
 *     to 0.65; K within 0.2 % of the fit without shadows; the turned
 *     pattern at least as many times worse as without them.
 *  2. The switch off, rules 1: both croppings with markedVaneFew false and
 *     the same marks without rules: no shadows (the reason recorded).
 *  3. The rig's telescope profile (when the data folder holds one): the
 *     profile's angles settled within 0.5 degree and 0.05 in depth of the
 *     few rule's result.
 *  4. The pattern turned: SII in both croppings, OIII and H-alpha (with
 *     the middle) with M11h's entries, the marks (and the middle) turned
 *     about the star by 15 to 75 degrees, markedVaneFew true: no cross and
 *     no shadows from the few rule in any.
 *  5. OIII, H-alpha (one mark; one mark and the middle), Blue marked
 *     (M11h's entries of 9.3 (o)): no shadows from the few rule; K and the
 *     shadows equal with the switch off.
 *  6. Another filter's saved angles: the uncropped SII fit saved to a new
 *     profile; OIII and H-alpha planned with it (vanesAny) and marked:
 *     recorded, with the plan's vanesFrom.
 *  7. The removal with the found shadows: SII uncropped corrected with and
 *     without them: per reflection, the mean of its strips (with their bright
 *     edges, d < 2.6 w) against their flanks (3 w to 8 w) over its noise;
 *     with them, (1,0) and (-1,-1) within twice their noise (recorded).
 *  8. The vane amount, one reflection only: each reflection in view at 0,
 *     0.5, 1.5 and 2: nothing outside its own footprint changes; at least
 *     95 % of the change in its strips; linear within 1 %. What each asks
 *     for: the value that brings its strips to their flanks (recorded).
 *  9. Unchanged: the six masters' detections set no vaneFew (the counters);
 *     the eight samples and R20's cases are tools/check-regression.js m11h
 *     and run-all.ps1, not repeated here.
 * 10. Time: the marked fit with and without the few rule; the lattice layer
 *     with and without a value (2 px grid).
 * 11. Pictures: SII uncropped before and after, with and without the
 *     shadows, (1,0) and (0,-1) enlarged; one reflection at 0, 1 and 2.
 *
 * Writes tests/local/output/scores-m11j.txt and scores-m11j.json, and the
 * pictures under tests/local/output/m11j/.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );

const ROOT = path.resolve( __dirname, "..", ".." );
const OUT = path.join( __dirname, "output" );
const M11J = path.join( OUT, "m11j" );
fs.mkdirSync( M11J, { recursive: true } );

const args = {};
for ( const a of process.argv.slice( 2 ) )
{
   const m = /^([A-Za-z0-9]+)=(.*)$/.exec( a );
   if ( m !== null )
      args[m[1]] = m[2];
}
const ROWS = (args.rows || "sii,off,profile,turned,others,saved,removal,amount,unchanged,pictures").split( "," );
const Wanted = r => ROWS.indexOf( r ) >= 0;
const lines = [];
const T0 = Date.now();
function Log( text )
{
   const line = "[" + ((Date.now() - T0)/1000).toFixed( 0 ) + " s] " + text;
   lines.push( line );
   console.log( line );
   fs.writeFileSync( path.join( OUT, "scores-m11j.txt" ), lines.join( "\n" ) + "\n" );
}
const report = { rows: [] };
function Row( row, sample, pass, text )
{
   report.rows.push( { row, sample, pass, text } );
   Log( (pass === null ? "      " : pass ? "PASS  " : "FAIL  ") + row + " | " + sample + " | " + text );
   fs.writeFileSync( path.join( OUT, "scores-m11j.json" ), JSON.stringify( report, null, 1 ) );
}

// ----------------------------------------------------------------------------
// The core: the working tree's (a copy)
// ----------------------------------------------------------------------------

function CopyCore()
{
   if ( args.core )
      return path.resolve( args.core );
   const dir = path.join( M11J, "core-m11j" );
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
const PNG = require( path.join( ROOT, "tools", "png-node.js" ) );
const R31 = require( path.join( __dirname, "r31", "r31-common.js" ) );

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

const F = ( x, d ) => (typeof x === "number" && x === x) ? x.toFixed( d === undefined ? 2 : d ) : "-";
const NONE = { corrected: false, mask: null, grid: false };
const TRUE_ANGLES = [ 43.3, 133.2 ];
const Apart = ( a, b ) =>
{
   const d = Math.abs( ((a - b) % 180 + 180) % 180 );
   return Math.min( d, 180 - d );
};
const AtAngles = ( angles, want, tol ) => angles !== null && angles.length === want.length &&
                                          want.every( t => angles.some( a => Apart( a, t ) <= tol ) );

function DataDir()
{
   const d = process.env.R31_DIR;
   if ( !d )
      throw new Error( "set R31_DIR to the data folder name under Sample Images" );
   return path.isAbsolute( d ) ? d : path.join( ROOT, "Sample Images", d );
}

/*
 * The uncropped master of a filter: the file of that filter without
 * "autocrop" in its name, in a folder under the data folder.
 */
function FullFile( filter )
{
   const dir = DataDir();
   for ( const sub of fs.readdirSync( dir, { withFileTypes: true } ).filter( e => e.isDirectory() ) )
   {
      const f = fs.readdirSync( path.join( dir, sub.name ) )
                  .filter( n => n.indexOf( "FILTER-" + filter + "_" ) >= 0 && /\.xisf$/i.test( n ) && !/autocrop/i.test( n ) );
      if ( f.length === 1 )
         return path.join( dir, sub.name, f[0] );
   }
   return null;
}

/*
 * A master detected as the dialog does with the focal ratio typed: set
 * "full" (uncropped) or "crop"; planExtra: more plan options.
 */
const s_masters = {};
function Master( filter, set, planExtra, tag )
{
   const key = filter + "|" + set + "|" + (tag || "");
   if ( s_masters[key] !== undefined )
      return s_masters[key];
   let s;
   if ( set === "full" )
   {
      const file = FullFile( filter );
      if ( file === null )
         return null;
      s = R31.ReadFile( file );
   }
   else
      s = R31.Read( filter );
   const plan = R31.PlanOf( C, s, "dialogF", planExtra );
   const maps = C.MLRBuildMaps( s.channels, s.width, s.height, plan.pipeline.factor );
   const options = Object.assign( {}, plan.pipeline, { maps, outputs: NONE } );
   const few0 = C.MLRVaneFewCounters().fits;
   const t = process.hrtime.bigint();
   const result = C.MLRRunPipeline( s.channels, s.width, s.height, options );
   const seconds = Number( process.hrtime.bigint() - t )/1e9;
   C.MLRPipelineKeepBase( result );
   const fewFits = C.MLRVaneFewCounters().fits - few0;
   Log( filter + " " + set + (tag ? " (" + tag + ")" : "") + ": " + s.width + " x " + s.height + "; detection " + F( seconds, 1 ) +
        " s, " + result.lattices.length + " lattice(s) accepted, " + fewFits + " fit(s) with vaneFew" );
   s_masters[key] = { s, plan, options, result, fewFits, set, filter };
   return s_masters[key];
}

/*
 * The dialog's star for marks (MLRMarksStar() on the marking pool, as
 * ui/MLRMarking.js builds it), as score-m11h.js takes it.
 */
function DialogStar( m, marks, rules )
{
   const r = m.result;
   const pool = [];
   // the detection's sources (each entry is applied alone: an earlier
   // entry's source is not in the pool; 2026-12-03)
   for ( const q of C.MLRPipelineKeepBase( r ).sources )
      pool.push( { x: q.x, y: q.y, id: q.id, kind: "source", estimated: q.estimated === true,
                   brightness: (q.lattices.length > 0) ? (q.lattices[0].sumZ || 0) : 0 } );
   for ( const c of (r.located.candidates || []) )
   {
      if ( [ "star", "spikes", "residue" ].indexOf( c.kind ) < 0 && c.kind !== undefined )
         continue;
      if ( !(c.x === c.x) || pool.some( p => Math.hypot( p.x - c.x, p.y - c.y ) <= 8 ) )
         continue;
      pool.push( { x: c.x, y: c.y, id: null, kind: c.kind || "star", estimated: false, brightness: c.flux || 0 } );
   }
   const lc = r.located.context;
   const fo = lc.fitOptions || {};
   const context = { star: null, s: (lc.s > 0) ? lc.s : 0, pitchUm: lc.pitchUm, sRange: fo.sRange || null,
                     focalRatio: lc.focalRatio, obstruction: lc.obstruction, obstructionUnknown: lc.obstructionUnknown,
                     width: lc.width, height: lc.height, sensorCentre: lc.sensorCentre, tiltBound: lc.tiltBound };
   if ( rules === 2 )
      context.rules = 2;
   const pick = C.MLRMarksStar( marks.map( q => ( { x: q[0], y: q[1], ring: q[2] || 0 } ) ), pool,
                                { clicked: -1, selected: -1, context } );
   return (pick.star !== null) ? [ pick.star.x, pick.star.y ] : null;
}

/*
 * One entry applied alone (Fit pattern): { L, src, seconds, adjust, entry }.
 * An entry without a star takes the dialog's.
 */
function Marked( m, name, e, extraOptions )
{
   const marks = e.marks.map( q => [ q[0], q[1], q[2] || 0 ] );
   const entry = { marks, star: (e.star !== undefined) ? e.star : DialogStar( m, marks, e.rules ),
                   starBy: (e.star !== undefined) ? "click" : "auto", fit: null };
   if ( e.rules === 2 )
      entry.rules = 2;
   if ( e.middle !== undefined )
      entry.middle = e.middle.slice();
   m.result.markedCache = {};
   // the marks alone (2027-01-01): since D339 the detection finds the SII
   // pattern by itself, its star 8.6 px from the marks' (no match), so that
   // the marks would be fitted on maps with the pattern already out
   const found = (e.alone === true) ? C.MLRPipelineKeepBase( m.result ).sources.map( q => [ q.x, q.y ] ) : [];
   const t = process.hrtime.bigint();
   const r = C.MLRPipelineApplyMarked( m.s.channels, m.s.width, m.s.height, m.result,
                                       C.MLRNewAdjust( Object.assign( { marked: [ entry ] }, (found.length > 0) ? { deleted: found } : {} ) ),
                                       Object.assign( {}, m.options, extraOptions || {} ) );
   const seconds = Number( process.hrtime.bigint() - t )/1e9;
   const src = m.result.sources.find( q => q.marked === true ) || null;
   const L = (src !== null) ? src.lattices[0] : null;
   const out = { name, entry, L, src, seconds, adjust: r.adjust, dropped: r.dropped,
                 result: { sources: m.result.sources, lattices: m.result.lattices, located: m.result.located } };
   Log( name + ": " + Text( out ) );
   return out;
}

function Vanes( L )
{
   return (L !== null && L.vanes !== null && L.vanes !== undefined && L.vanes.mode !== "mask") ? L.vanes : null;
}

function Few( L )
{
   return (L !== null && L.vaneRule !== null && L.vaneRule !== undefined && L.vaneRule.few !== undefined) ? L.vaneRule.few : null;
}

function Text( x )
{
   if ( x.L === null )
      return "no lattice (" + x.dropped.join( "; " ) + "); " + F( x.seconds, 1 ) + " s";
   const L = x.L;
   const v = Vanes( L );
   const f = Few( L );
   return "K " + F( L.K, 1 ) + ", disc " + F( L.discRadius, 1 ) + ", ratio " + F( L.markedReport.ratio, 1 ) + "; vanes " +
          ((v !== null) ? v.anglesDeg.map( a => F( a, 2 ) ).join( "/" ) + " width " + F( v.width, 3 ) + " depth " + F( v.depth, 2 ) :
                          "none (" + ((L.vaneRule !== null && L.vaneRule !== undefined) ? L.vaneRule.reason : "no rule") + ")") +
          ((f !== null) ? "; few " + f.code + " (" + f.discs + " discs), together z " + F( f.z ) + ", alone " +
                          (f.alone || []).map( z => F( z ) ).join( "/" ) + ", passed " + f.passed + (f.reason ? " (" + f.reason + ")" : "") :
                          "") + "; " + F( x.seconds, 1 ) + " s";
}

/*
 * The orders of the marked lattice in view: [ { m, n, key, cx, cy, cut } ].
 */
function Orders( m, x )
{
   const L = x.L;
   const W = m.s.width;
   const H = m.s.height;
   const g = C.MLRLatticeGeometry( L );
   const st = C.MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
   const R = L.discRadius;
   const out = [];
   for ( const c of C.MLROrderClasses( L.maxOrder ) )
      for ( const [ mm, nn ] of c.orders )
      {
         const p = C.MLROrderPosition( mm, nn, g, st.a0, st.b0 );
         const cx = L.star.x + p.x;
         const cy = L.star.y + p.y;
         if ( cx < -0.5*R || cy < -0.5*R || cx > W + 0.5*R || cy > H + 0.5*R )
            continue;
         out.push( { m: mm, n: nn, key: C.MLRAdjustReflectionKey( L, mm, nn ), cx, cy,
                     cut: cx - R < 0 || cy - R < 0 || cx + R > W || cy + R > H } );
      }
   return out;
}

function Plan( m, x, adjust )
{
   return C.MLRPipelineRemovalPlan( x.result.sources, x.result.lattices, m.s.width, m.s.height, m.s.channels.length,
                                    Object.assign( {}, m.options, { adjust: C.MLRNewAdjust( adjust || {} ) } ) );
}

/*
 * A reflection's strips (with their bright edges, d < 2.6 w) against their
 * flanks (3 w to 8 w) in an image, in its body, over the noise (neighbour
 * differences): the contrast in noise units, or NaN.
 */
function Strips( image, W, H, o, L, vanes )
{
   const R = L.discRadius;
   const w = vanes.width;
   const normals = vanes.anglesDeg.map( a => [ -Math.sin( a*Math.PI/180 ), Math.cos( a*Math.PI/180 ) ] );
   let ss = 0;
   let ns = 0;
   let sf = 0;
   let nf = 0;
   const diffs = [];
   for ( let y = Math.max( 1, Math.floor( o.cy - R ) ); y <= Math.min( H - 1, Math.ceil( o.cy + R ) ); ++y )
      for ( let x = Math.max( 1, Math.floor( o.cx - R ) ); x <= Math.min( W - 1, Math.ceil( o.cx + R ) ); ++x )
      {
         const u = (x + 0.5 - o.cx)/R;
         const v = (y + 0.5 - o.cy)/R;
         const rho = Math.hypot( u, v );
         if ( rho < L.epsilon + 0.06 || rho > 0.92 )
            continue;
         const d = Math.min( ...normals.map( n => Math.abs( u*n[0] + v*n[1] ) ) );
         const q = y*W + x;
         if ( d < 2.6*w )
         {
            ss += image[q];
            ++ns;
         }
         else if ( d > 3*w && d < 8*w )
         {
            sf += image[q];
            ++nf;
            diffs.push( image[q] - image[q - 1] );
         }
      }
   if ( ns < 50 || nf < 50 )
      return NaN;
   const sigma = C.MLRMADSigma( Float64Array.from( diffs ) )/Math.SQRT2;
   return (ss/ns - sf/nf)/(sigma*Math.sqrt( 1/ns + 1/nf ));
}

// ----------------------------------------------------------------------------
// The marks
// ----------------------------------------------------------------------------

const SII = {
   full: { marks: [ [ 3170, 2594, 0 ], [ 1452, 876, 0 ] ], star: [ 1530.5, 2565.5 ], rules: 2, alone: true },
   crop: { marks: [ [ 3067, 2506, 0 ], [ 1349, 788, 0 ] ], star: [ 1427.5, 2477.5 ], rules: 2, alone: true }
};
const M11H_ENTRIES = {
   OIII: { filter: "OIII", marks: [ [ 2628, 2500, 0 ], [ 3920, 2500, 0 ] ], rules: 2 },
   Ha: { filter: "Ha", marks: [ [ 3036, 2492, 0 ] ], rules: 2 },
   HaMiddle: { filter: "Ha", marks: [ [ 3036, 2492, 0 ] ], rules: 2, middle: [ 1349, 2492 ] },
   Blue: { filter: "Blue", marks: [ [ 3260, 2490, 2 ] ], rules: 2 }
};

const fits = {};

// 1 and 2. SII: the few rule against M11h's statements; rules 1
for ( const set of [ "full", "crop" ] )
{
   if ( !(Wanted( "sii" ) || Wanted( "off" ) || Wanted( "removal" ) || Wanted( "amount" ) || Wanted( "saved" ) || Wanted( "pictures" ) ||
          Wanted( "profile" ) || Wanted( "turned" )) )
      break;
   const m = Master( "SII", set );
   if ( m === null )
   {
      Row( "SII " + set, "SII", null, "no uncropped master found" );
      continue;
   }
   const off = Marked( m, "SII " + set + ", markedVaneFew false", SII[set], { markedVaneFew: false } );
   const on = Marked( m, "SII " + set + ", markedVaneFew true", SII[set], { markedVaneFew: true } );
   fits[set] = { m, off, on };
   if ( Wanted( "sii" ) && on.L !== null && off.L !== null )
   {
      const v = Vanes( on.L );
      const f = Few( on.L );
      const ok = v !== null && AtAngles( v.anglesDeg, TRUE_ANGLES, 1 ) && f !== null && f.passed === true && f.z >= 5 &&
                 f.alone.every( z => z >= 3 ) && v.depth >= 0.35 && v.depth <= 0.65 && Math.abs( on.L.K/off.L.K - 1 ) < 0.002 &&
                 on.L.markedReport.ratio >= off.L.markedReport.ratio;
      Row( "SII, the owner's marks", "SII " + set, ok, ((v !== null) ? "shadows " + v.anglesDeg.map( a => F( a, 2 ) ).join( ", " ) +
           " depth " + F( v.depth, 2 ) : "no shadows") + ((f !== null) ? "; " + f.discs + " discs, cross " + F( f.z ) + ", alone " +
           f.alone.map( z => F( z ) ).join( "/" ) : "") + "; K " + F( on.L.K, 1 ) + " against " + F( off.L.K, 1 ) + " (" +
           F( 100*(on.L.K/off.L.K - 1), 3 ) + " %); turned pattern " + F( on.L.markedReport.ratio, 0 ) + " against " +
           F( off.L.markedReport.ratio, 0 ) + " times" );
   }
   if ( Wanted( "off" ) )
   {
      const one = Marked( m, "SII " + set + ", rules 1, markedVaneFew true", { marks: SII[set].marks, star: SII[set].star, alone: true } );
      for ( const x of [ off, one ] )
         Row( "SII, the switch off; rules 1", "SII " + set, x.L !== null && Vanes( x.L ) === null && Few( x.L ) === null,
              x.name + ": " + ((x.L !== null) ? "vanes " + ((Vanes( x.L ) !== null) ? "found" : "none (" + ((x.L.vaneRule || {}).reason || "no rule") + ")") +
                                                ", few " + ((Few( x.L ) !== null) ? "ran" : "not reached") : "no lattice") );
   }
}

// 3. the rig's telescope profile
if ( Wanted( "profile" ) && fits.full !== undefined )
{
   const json = fs.readdirSync( DataDir() ).filter( n => /profile.*\.json$/i.test( n ) );
   if ( json.length !== 1 )
      Row( "SII with the rig's telescope profile", "SII full", null, "no single profile in the data folder" );
   else
   {
      const text = JSON.parse( fs.readFileSync( path.join( DataDir(), json[0] ), "utf8" ) );
      const trains = (text.trains || [ text ]).map( t => C.MLRNewOpticalTrain( t ) );
      const m = Master( "SII", "full", { trains: C.MLRSeedOpticalTrains().concat( trains ) }, "profile" );
      const x = Marked( m, "SII full with the profile, markedVaneFew false", SII.full, { markedVaneFew: false } );
      const v = Vanes( x.L );
      const f = Vanes( fits.full.on.L );
      const ok = v !== null && f !== null && v.anglesDeg.every( a => f.anglesDeg.some( b => Apart( a, b ) <= 0.5 ) ) &&
                 Math.abs( v.depth - f.depth ) <= 0.05;
      Row( "SII with the rig's telescope profile", "SII full", ok, "the profile's angles " +
           ((m.plan.pipeline.vanes !== undefined) ? m.plan.pipeline.vanes.anglesDeg.join( "/" ) : "none") + " settled at " +
           ((v !== null) ? v.anglesDeg.map( a => F( a, 2 ) ).join( "/" ) + " depth " + F( v.depth, 2 ) : "none") + "; the few rule " +
           ((f !== null) ? f.anglesDeg.map( a => F( a, 2 ) ).join( "/" ) + " depth " + F( f.depth, 2 ) : "none") );
   }
}

// 4. the pattern turned: the marks turned about the star, so that the fit
// looks where there is no reflection; no cross may be found
if ( Wanted( "turned" ) )
{
   const cases = [];
   for ( const set of [ "full", "crop" ] )
      if ( fits[set] !== undefined )
         cases.push( { m: fits[set].m, label: "SII " + set, entry: SII[set] } );
   for ( const name of [ "OIII", "HaMiddle" ] )
      cases.push( { m: Master( M11H_ENTRIES[name].filter, "crop" ), label: name, entry: M11H_ENTRIES[name] } );
   let crosses = 0;
   let shadows = 0;
   let tried = 0;
   for ( const c of cases )
   {
      const star = (c.entry.star !== undefined) ? c.entry.star : DialogStar( c.m, c.entry.marks, 2 );
      if ( star === null )
      {
         Row( "The pattern turned", c.label, null, "no star for the marks" );
         continue;
      }
      for ( const t of [ 15, 30, 45, 60, 75 ] )
      {
         const a = t*Math.PI/180;
         const Turn = q => [ star[0] + (q[0] - star[0])*Math.cos( a ) - (q[1] - star[1])*Math.sin( a ),
                             star[1] + (q[0] - star[0])*Math.sin( a ) + (q[1] - star[1])*Math.cos( a ) ];
         const e = Object.assign( {}, c.entry, { marks: c.entry.marks.map( q => Turn( q ).concat( [ q[2] || 0 ] ) ), star } );
         if ( c.entry.middle !== undefined )
            e.middle = Turn( c.entry.middle );
         const x = Marked( c.m, c.label + ", the pattern turned by " + t + " degrees", e, { markedVaneFew: true } );
         ++tried;
         const f = Few( x.L );
         if ( f !== null && f.cross !== null && f.cross !== undefined )
            ++crosses;
         if ( f !== null && f.passed === true )
            ++shadows;
      }
   }
   Row( "The pattern turned", "SII, OIII, Ha", crosses === 0 && shadows === 0, crosses + " cross(es) and " + shadows +
        " shadow set(s) from the few rule in " + tried + " turned patterns" );
}

// 5. OIII, H-alpha, Blue as M11h
if ( Wanted( "others" ) )
   for ( const filter of [ "OIII", "Ha", "HaMiddle", "Blue" ] )
   {
      const m = Master( M11H_ENTRIES[filter].filter, "crop" );
      const off = Marked( m, filter + ", markedVaneFew false", M11H_ENTRIES[filter], { markedVaneFew: false } );
      const on = Marked( m, filter + ", markedVaneFew true", M11H_ENTRIES[filter], { markedVaneFew: true } );
      const f = Few( on.L );
      const same = off.L !== null && on.L !== null && Object.is( off.L.K, on.L.K ) &&
                   JSON.stringify( Vanes( off.L ) ) === JSON.stringify( Vanes( on.L ) );
      Row( "OIII, Ha, Blue, marked", filter, (off.L === null && on.L === null) || (same && (f === null || f.passed !== true)),
           "few " + ((f !== null) ? f.code + " (" + f.discs + " discs" + (f.reason ? "; " + f.reason : "") + ")" : "not reached") +
           "; equal to the switch off " + same );
   }

// 6. another filter's saved angles
if ( Wanted( "saved" ) && fits.full !== undefined && fits.full.on.L !== null )
{
   const { m, on } = fits.full;
   const made = C.MLRProfileResultFromFit( on.result, on.src.id, on.adjust, m.plan );
   if ( made.record === null )
      Row( "Another filter's saved angles", "SII", false, "the SII fit was not saved: " + made.refused );
   else
   {
      const nt = C.MLRNewTrainFromPlan( m.plan, { name: "Test scope", taken: [], epsilon: on.L.epsilon } );
      const train = C.MLRTrainSaveResult( nt.train, made.key, made.record, made.measurement );
      const extra = { trains: [ train ] };
      if ( nt.camera !== null )
         extra.cameras = C.MLRSeedCameraProfiles().concat( [ nt.camera ] );
      for ( const filter of [ "OIII", "HaMiddle" ] )
      {
         const mm = Master( M11H_ENTRIES[filter].filter, "crop", extra, "saved" );
         const x = Marked( mm, filter + " with SII's saved angles", M11H_ENTRIES[filter], { markedVaneFew: true } );
         const v = Vanes( x.L );
         Row( "Another filter's saved angles", filter, null, "the plan's vanes from " + (mm.plan.summary.vanesFrom || "nowhere") +
              " (" + ((mm.plan.pipeline.vanes !== undefined) ? mm.plan.pipeline.vanes.anglesDeg.map( a => F( a, 2 ) ).join( "/" ) : "none") +
              "); " + ((v !== null) ? "shadows " + v.anglesDeg.map( a => F( a, 2 ) ).join( "/" ) + " depth " + F( v.depth, 2 ) :
                                      "no shadows (" + ((x.L !== null && x.L.vaneRule !== null) ? x.L.vaneRule.reason : "-") + ")") +
              ((x.L !== null) ? "; K " + F( x.L.K, 1 ) + ", " + F( x.L.markedReport.ratio, 2 ) + " times" : "") );
      }
   }
}

// 7. the removal with the found shadows; 8. the vane amount
if ( (Wanted( "removal" ) || Wanted( "amount" )) && fits.full !== undefined && Vanes( fits.full.on.L ) !== null )
{
   const { m, off, on } = fits.full;
   const W = m.s.width;
   const H = m.s.height;
   const vanes = Vanes( on.L );
   const Corrected = ( x, adjust ) => C.MLRApplyRemoval( m.s.channels, W, H, Plan( m, x, adjust ),
                                                         { skyModels: x.result.located.skyModels } ).channels[0];
   const orders = Orders( m, on );
   if ( Wanted( "removal" ) )
   {
      const without = Corrected( off, {} );
      const withShadows = Corrected( on, {} );
      for ( const o of orders )
      {
         const a = Strips( without, W, H, o, on.L, vanes );
         const b = Strips( withShadows, W, H, o, on.L, vanes );
         const target = (o.m === 1 && o.n === 0) || (o.m === -1 && o.n === -1);
         Row( "The removal with the found shadows", "(" + o.m + "," + o.n + ")" + (o.cut ? " cut" : ""),
              target ? Math.abs( b ) <= 2 : null, "strips against their flanks after the correction: " + F( a, 2 ) +
              " without the shadows, " + F( b, 2 ) + " with them (noise units)" );
      }
   }
   if ( Wanted( "amount" ) )
   {
      const tile = C.MLRNewTile( 0, 0, Math.ceil( W/2 ), Math.ceil( H/2 ), 2 );
      const plan0 = Plan( m, on, {} );
      const item = plan0.items.findIndex( it => it.lattice.sourceId === on.src.id );
      const Layer = ( plan, order ) => C.MLRRenderLatticeLayer( plan, tile, (order !== undefined) ? { only: { kind: "disc", item, order } } : {} )[0];
      let t = process.hrtime.bigint();
      const base = Layer( plan0 );
      const plainSeconds = Number( process.hrtime.bigint() - t )/1e9;
      let valueSeconds = 0;
      for ( const o of orders )
      {
         const order = o.m + "," + o.n;
         const own1 = Layer( plan0, order );
         const own = {};
         const outside = [];
         let strips = NaN;
         for ( const v of [ 0, 0.5, 1.5, 2 ] )
         {
            const plan = Plan( m, on, { reflections: { [on.src.id]: { [o.key]: { vane: v } } } } );
            t = process.hrtime.bigint();
            const whole = Layer( plan );
            valueSeconds = Math.max( valueSeconds, Number( process.hrtime.bigint() - t )/1e9 );
            own[v] = Layer( plan, order );
            let out = 0;
            let top = 0;
            for ( let q = 0; q < whole.length; ++q )
            {
               if ( whole[q] !== base[q] && own1[q] === 0 && own[v][q] === 0 )
                  ++out;
               top = Math.max( top, Math.abs( whole[q] - base[q] ) );
            }
            outside.push( out );
            if ( v === 0 )
            {
               let total = 0;
               let inside = 0;
               for ( let q = 0; q < whole.length; ++q )
               {
                  const d = Math.abs( whole[q] - base[q] );
                  total += d;
                  if ( d > 0.05*top )
                     inside += d;
               }
               strips = (total > 0) ? inside/total : NaN;
            }
         }
         let scale = 0;
         for ( let q = 0; q < own1.length; ++q )
            scale = Math.max( scale, Math.abs( own1[q] - own[0][q] ) );
         const Off = v =>
         {
            let worst = 0;
            for ( let q = 0; q < own1.length; ++q )
               worst = Math.max( worst, Math.abs( (own[v][q] - own[0][q]) - v*(own1[q] - own[0][q]) ) );
            return (scale > 0) ? worst/scale : NaN;
         };
         const ok = outside.every( n => n === 0 ) && strips >= 0.95 && Off( 0.5 ) < 0.01 && Off( 1.5 ) < 0.01;
         Row( "The vane amount: one reflection only", "(" + o.m + "," + o.n + ")" + (o.cut ? " cut" : ""), ok, "outside its footprint " +
              outside.join( ", " ) + " samples change at 0, 0.5, 1.5, 2; " + F( 100*strips, 1 ) + " % of the change in its strips; off " +
              "the line by " + F( 100*Off( 0.5 ), 2 ) + " % and " + F( 100*Off( 1.5 ), 2 ) + " %" );
         // what it asks for: the value that brings its strips to their flanks (linear between 0 and 1)
         const c1 = Strips( Corrected( on, {} ), W, H, o, on.L, vanes );
         const c0 = Strips( Corrected( on, { reflections: { [on.src.id]: { [o.key]: { vane: 0 } } } } ), W, H, o, on.L, vanes );
         Row( "The vane amount: what the reflections ask", "(" + o.m + "," + o.n + ")", null, "strips against flanks " + F( c1, 2 ) +
              " at 1, " + F( c0, 2 ) + " at 0; the value that levels them " + F( (c0 !== c1) ? c0/(c0 - c1) : NaN, 2 ) );
      }
      Row( "Time", "SII full", null, "the lattice layer on a 2 px grid: " + F( plainSeconds, 2 ) + " s without a value, at most " +
           F( valueSeconds, 2 ) + " s with one" );
   }
}

// 9. unchanged: the detections set no vaneFew
if ( Wanted( "unchanged" ) )
   for ( const filter of [ "SII", "OIII", "Ha", "Blue", "Green", "Red" ] )
   {
      const m = Master( filter, "crop" );
      Row( "Unchanged", filter, m.fewFits === 0, m.fewFits + " automatic fit(s) with vaneFew; " + m.result.lattices.length +
           " lattice(s) accepted (the eight samples: tools/check-regression.js m11h and run-all.ps1)" );
   }

// 10. time of the marked fit
for ( const set of Object.keys( fits ) )
   Row( "Time", "SII " + set, null, "the marked fit " + F( fits[set].on.seconds, 1 ) + " s with the few rule against " +
        F( fits[set].off.seconds, 1 ) + " s without" );

// 11. pictures
if ( Wanted( "pictures" ) && fits.full !== undefined && fits.full.on.L !== null )
{
   const { m, off, on } = fits.full;
   const W = m.s.width;
   const H = m.s.height;
   const Corrected = ( x, adjust ) => C.MLRApplyRemoval( m.s.channels, W, H, Plan( m, x, adjust ),
                                                         { skyModels: x.result.located.skyModels } ).channels[0];
   const lo = R31.Percentile( R31.Bin( m.s.channels[0], W, H, 4, "mean" ).data, 0.05, 7 );
   const hi = R31.Percentile( R31.Bin( m.s.channels[0], W, H, 4, "mean" ).data, 0.995, 7 );
   const Write = ( name, data, x0, y0, w, h, b ) =>
   {
      const bw = Math.floor( w/b );
      const bh = Math.floor( h/b );
      const px = Buffer.alloc( 3*bw*bh );
      for ( let j = 0; j < bh; ++j )
         for ( let i = 0; i < bw; ++i )
         {
            let s = 0;
            for ( let jj = 0; jj < b; ++jj )
               for ( let ii = 0; ii < b; ++ii )
               {
                  const x = Math.min( W - 1, Math.max( 0, x0 + i*b + ii ) );
                  const y = Math.min( H - 1, Math.max( 0, y0 + j*b + jj ) );
                  s += data[y*W + x];
               }
            let v = (s/(b*b) - lo)/(hi - lo);
            v = Math.max( 0, Math.min( 1, Math.asinh( 50*((v === v) ? v : 0) )/Math.asinh( 50 ) ) );
            px[3*(j*bw + i)] = px[3*(j*bw + i) + 1] = px[3*(j*bw + i) + 2] = Math.round( 255*v );
         }
      PNG.WritePNG( path.join( M11J, name + ".png" ), bw, bh, 3, px );
   };
   const pictures = { before: m.s.channels[0], without: Corrected( off, {} ), with: Corrected( on, {} ) };
   for ( const k of Object.keys( pictures ) )
      Write( "sii-" + k, pictures[k], 0, 0, W, H, 4 );
   const R = on.L.discRadius;
   for ( const o of Orders( m, on ).filter( q => (q.m === 1 && q.n === 0) || (q.m === 0 && q.n === -1) ) )
      for ( const k of Object.keys( pictures ) )
         Write( "sii-" + k + "-" + o.m + "_" + o.n, pictures[k], Math.round( o.cx - 1.1*R ), Math.round( o.cy - 1.1*R ),
                Math.round( 2.2*R ), Math.round( 2.2*R ), 1 );
   const one = Orders( m, on ).find( q => q.m === 1 && q.n === 0 );
   if ( one !== undefined )
      for ( const v of [ 0, 1, 2 ] )
         Write( "sii-vane-" + v, Corrected( on, { reflections: { [on.src.id]: { [one.key]: { vane: v } } } } ),
                Math.round( one.cx - 1.1*R ), Math.round( one.cy - 1.1*R ), Math.round( 2.2*R ), Math.round( 2.2*R ), 1 );
   Row( "Pictures for the owner", "SII full", null, "tests/local/output/m11j/sii-*.png" );
}

Log( "done in " + ((Date.now() - T0)/60000).toFixed( 1 ) + " min; " + report.rows.filter( r => r.pass === false ).length + " failed" );

// ----------------------------------------------------------------------------
// EOF score-m11j.js - Released 2026-12-02
// ----------------------------------------------------------------------------
