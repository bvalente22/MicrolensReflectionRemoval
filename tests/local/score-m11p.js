// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness (not shipped)
// ----------------------------------------------------------------------------
// score-m11p.js - Released 2026-12-04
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
 * The rows of design section 9.3 (u) for milestone M11p (revision 8.22,
 * design 7.33: the finer measurement), through the built pipeline and
 * MLRAnalyseReflections() with the image handed over, in Node. Holds no
 * data and no path: the M42-field masters are read from the folders named
 * by the environment variables R35_DIR (uncropped) and R31_DIR (cropped;
 * . tests/local/r37/r37-env.sh sets both), the contributed masters through
 * tests/local/samples.json. Everything written goes to tests/local/output/
 * (git-ignored).
 *
 *    node tests/local/score-m11p.js [core=<dir>] [rows=sii,siicrop,ha,oiii] [png=0]
 *
 * For each master: the detection as the dialog runs it (the M42-field
 * masters with the focal ratio typed, f/7.95, and the owner's or M11h's
 * marks, rules 2, through MLRPipelineApplyMarked()); then Analyse three
 * ways: without the edge step (edgeSuggestions false: "none"), as M11o ran
 * it (no image: the grid's step, "M11o"), and with the image and fineEdges
 * true ("fine": its time, megapixels of boxes and the peak memory sampled
 * at its heartbeats). Each reflection whose edges were measured gets R39's
 * lines at full resolution (score-m11o.js's measure) on the image corrected
 * through MLRApplyRemoval() with each analysis's suggestions set. Then the
 * second Analyse with the fine suggestions set: nothing further.
 *
 * Writes tests/local/output/scores-m11p.txt and scores-m11p.json, and
 * crops at a hard stretch in tests/local/output/m11p/ for each reflection
 * that gets a value from the fine pass (original, M11o, fine).
 */


"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );

const ROOT = path.resolve( __dirname, "..", ".." );
const OUT = path.join( __dirname, "output" );
const M11P = path.join( OUT, "m11p" );
fs.mkdirSync( M11P, { recursive: true } );

const args = {};
for ( const a of process.argv.slice( 2 ) )
{
   const m = /^([A-Za-z0-9]+)=(.*)$/.exec( a );
   if ( m !== null )
      args[m[1]] = m[2];
}
const ROWS = (args.rows || "sii,siicrop,ha,oiii").split( "," );
const Wanted = r => ROWS.indexOf( r ) >= 0;
const lines = [];
const T0 = Date.now();
function Log( text )
{
   const line = "[" + ((Date.now() - T0)/1000).toFixed( 0 ) + " s] " + text;
   lines.push( line );
   console.log( line );
   fs.writeFileSync( path.join( OUT, "scores-m11p.txt" ), lines.join( "\n" ) + "\n" );
}
const report = { rows: [] };
function Row( row, sample, pass, text )
{
   report.rows.push( { row, sample, pass, text } );
   Log( (pass === null ? "      " : pass ? "PASS  " : "FAIL  ") + row + " | " + sample + " | " + text );
   fs.writeFileSync( path.join( OUT, "scores-m11p.json" ), JSON.stringify( report, null, 1 ) );
}

// ----------------------------------------------------------------------------
// The core: the working tree's (a copy)
// ----------------------------------------------------------------------------

function CopyCore()
{
   if ( args.core )
      return path.resolve( args.core );
   const dir = path.join( M11P, "core-m11p" );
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
   const f = fs.readdirSync( dir ).filter( n => n.indexOf( "FILTER-" + filter + "_" ) >= 0 && /\.xisf$/i.test( n ) &&
                                                (set === "cropped" || !/autocrop/i.test( n )) );
   if ( f.length !== 1 )
      throw new Error( "no single file for filter " + filter + " (" + f.length + ")" );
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
 * The detection as the dialog runs it: { s, plan, options, result, ref }.
 */
function Detect( s, focalRatio, label )
{
   const plan = PlanOf( s, focalRatio );
   const maps = C.MLRBuildMaps( s.channels, s.width, s.height, plan.pipeline.factor );
   const options = Object.assign( {}, plan.pipeline, AS_MARKED, { maps, outputs: NONE } );
   const t = process.hrtime.bigint();
   const result = C.MLRRunPipeline( s.channels, s.width, s.height, options );
   C.MLRPipelineKeepBase( result );
   Log( label + ": " + s.width + " x " + s.height + "; detection " + F( Number( process.hrtime.bigint() - t )/1e9, 1 ) + " s, " +
        result.lattices.length + " lattice(s) accepted" );
   return { s, plan, options, result, ref: 0 };
}


/*
 * Analyse three ways (see the file's header): { none, grid, fine, seconds
 * (each analysis's), fine's peak memory { heap, rss } in bytes }.
 */
function Analyse( m, adjust )
{
   m.ref = C.MLRPipelineReferenceChannel( m.result.sources );
   const s = m.s;
   const Run = options =>
   {
      const t = process.hrtime.bigint();
      const an = C.MLRAnalyseReflections( m.result.located.maps, m.result, adjust,
                                          Object.assign( {}, m.plan.pipeline.analysis || {}, options, { ref: m.ref } ) );
      return { an, seconds: Number( process.hrtime.bigint() - t )/1e9 };
   };
   const none = Run( { edgeSuggestions: false } );
   const grid = Run( {} );
   const peak = { heap: 0, rss: 0 };
   // the seconds of each reflection: from its first heartbeat to the next
   // reflection's
   const each = [];
   C.MLRSetHeartbeat( label =>
   {
      const now = Number( process.hrtime.bigint() )/1e9;
      if ( typeof label === "string" && label.indexOf( "Measuring edges on the full image" ) === 0 &&
           (each.length === 0 || each[each.length - 1].label !== label) )
      {
         if ( each.length > 0 )
            each[each.length - 1].seconds = now - each[each.length - 1].t0;
         each.push( { label, t0: now, seconds: NaN } );
      }
      const u = process.memoryUsage();
      peak.heap = Math.max( peak.heap, u.heapUsed + u.arrayBuffers );
      peak.rss = Math.max( peak.rss, u.rss );
   } );
   let fine;
   try
   {
      fine = Run( { image: { channels: s.channels, width: s.width, height: s.height }, fineEdges: true,
                    clock: () => Number( process.hrtime.bigint() )/1e9 } );
   }
   finally
   {
      C.MLRSetHeartbeat( null );
   }
   // the last: the pass's own seconds less the others' (its first
   // heartbeat is about the pass's start)
   if ( each.length > 0 && fine.an.fine !== undefined && typeof fine.an.fine.seconds === "number" )
      each[each.length - 1].seconds = fine.an.fine.seconds - (each[each.length - 1].t0 - each[0].t0);
   return { none: none.an, grid: grid.an, fine: fine.an, seconds: { none: none.seconds, grid: grid.seconds, fine: fine.seconds }, peak,
            each };
}

function Corrected( m, adjust )
{
   const s = m.s;
   const p = C.MLRPipelineRemovalPlan( m.result.sources, m.result.lattices, s.width, s.height, s.channels.length,
                                       Object.assign( {}, m.options, { adjust } ) );
   return C.MLRApplyRemoval( s.channels, s.width, s.height, p, { skyModels: m.result.located.skyModels } ).channels[m.ref];
}

function Median( a )
{
   if ( a.length === 0 )
      return NaN;
   const b = Float64Array.from( a ).sort();
   return (b.length & 1) ? b[b.length >> 1] : 0.5*(b[(b.length >> 1) - 1] + b[b.length >> 1]);
}

/*
 * R39's lines at full resolution (score-m11n.js's Lines()): corr the
 * corrected channel (W x H), about (cx, cy), radius R, hole eps, edge width
 * w0, in % of height. { outer: { ring, oneSided }, hole: { ... } }.
 */
function Lines( corr, W, H, cx, cy, R, eps, w0, height )
{
   const half = Math.round( 1.25*R );
   const x0 = Math.max( 0, Math.round( cx ) - half );
   const y0 = Math.max( 0, Math.round( cy ) - half );
   const x1 = Math.min( W, Math.round( cx ) + half );
   const y1 = Math.min( H, Math.round( cy ) + half );
   const S = 16;
   const DR = 2;
   const ZH = 0.12*R;
   const NB = Math.floor( 2*ZH/DR );
   const nBins = 2*S*NB;
   const zones = (eps > 0.05) ? 2 : 1;
   const vals = [];
   for ( let k = 0; k < nBins; ++k )
      vals.push( [] );
   const usum = new Float64Array( nBins );
   const radii = [ R, eps*R ];
   for ( let j = y0; j < y1; ++j )
      for ( let i = x0; i < x1; ++i )
      {
         const dx = i - cx;
         const dy = j - cy;
         const r = Math.hypot( dx, dy );
         for ( let z = 0; z < zones; ++z )
         {
            const u = r - radii[z];
            if ( u < -ZH || u >= ZH )
               continue;
            const b = Math.floor( (u + ZH)/DR );
            if ( b >= NB )
               continue;
            let th = Math.atan2( dy, dx );
            if ( th < 0 )
               th += 2*Math.PI;
            const sct = Math.min( S - 1, Math.floor( th/(2*Math.PI)*S ) );
            const k = (z*S + sct)*NB + b;
            vals[k].push( corr[j*W + i] );
            usum[k] += u;
         }
      }
   const y = new Float64Array( nBins );
   const uu = new Float64Array( nBins );
   const wgt = new Float64Array( nBins );
   for ( let k = 0; k < nBins; ++k )
      if ( vals[k].length >= 30 )
      {
         y[k] = Median( vals[k] );
         uu[k] = usum[k]/vals[k].length;
         wgt[k] = 1;
      }
   // a sector with fewer than 70 % of its rings (the frame's edge) is left out
   for ( let g = 0; g < 2*S; ++g )
   {
      let n = 0;
      for ( let b = 0; b < NB; ++b )
         n += wgt[g*NB + b];
      if ( n < 0.7*NB )
         for ( let b = 0; b < NB; ++b )
            wgt[g*NB + b] = 0;
   }
   // each sector's straight line in the radius taken out
   const yp = new Float64Array( nBins );
   for ( let g = 0; g < 2*S; ++g )
   {
      let s0 = 0, s1 = 0, s2 = 0, t0 = 0, t1 = 0;
      for ( let b = 0; b < NB; ++b )
      {
         const k = g*NB + b;
         if ( wgt[k] > 0 )
         {
            s0++;
            s1 += uu[k];
            s2 += uu[k]*uu[k];
            t0 += y[k];
            t1 += y[k]*uu[k];
         }
      }
      if ( s0 < 3 )
         continue;
      const det = s0*s2 - s1*s1;
      const a = (t0*s2 - t1*s1)/det;
      const bb = (s0*t1 - s1*t0)/det;
      for ( let b = 0; b < NB; ++b )
      {
         const k = g*NB + b;
         if ( wgt[k] > 0 )
            yp[k] = y[k] - a - bb*uu[k];
      }
   }
   const Zone = z =>
   {
      let full = true;
      let any = 0;
      for ( let sct = 0; sct < S; ++sct )
         if ( !(wgt[(z*S + sct)*NB + (NB >> 1)] > 0) )
            full = false;
         else
            ++any;
      let r2 = 0, e2 = 0, n = 0;
      for ( let b = 0; b + 1 < NB; b += 2 )
      {
         let m0 = 0, c1 = 0, s1 = 0, cn = 0, u0 = 0;
         for ( let sct = 0; sct < S; ++sct )
         {
            let a = 0, an = 0;
            for ( let q = 0; q < 2; ++q )
            {
               const k = (z*S + sct)*NB + b + q;
               if ( wgt[k] > 0 )
               {
                  a += yp[k];
                  an++;
                  u0 = uu[k];
               }
            }
            if ( an === 0 )
               continue;
            a /= an;
            const th = (sct + 0.5)/S*2*Math.PI;
            m0 += a;
            c1 += a*Math.cos( th );
            s1 += a*Math.sin( th );
            cn++;
         }
         if ( cn === 0 || Math.abs( u0 ) > 2*w0 )
            continue;
         m0 /= cn;
         c1 *= 2/cn;
         s1 *= 2/cn;
         r2 += m0*m0;
         e2 += c1*c1 + s1*s1;
         n++;
      }
      return { ring: (any >= 4) ? 100*Math.sqrt( r2/Math.max( 1, n ) )/height : NaN,
               oneSided: full ? 100*Math.sqrt( e2/Math.max( 1, n ) )/height : NaN };
   };
   return { outer: Zone( 0 ), hole: (zones > 1) ? Zone( 1 ) : { ring: NaN, oneSided: NaN } };
}

const LINES = [ [ "outer", "ring" ], [ "outer", "oneSided" ], [ "hole", "ring" ], [ "hole", "oneSided" ] ];
const LT = L => F( L.outer.ring, 1 ) + " / " + F( L.outer.oneSided, 1 ) + " | " + F( L.hole.ring, 1 ) + " / " + F( L.hole.oneSided, 1 );
const Sum = L => Math.sqrt( LINES.reduce( ( t, [ z, k ] ) => t + ((L[z][k] === L[z][k]) ? L[z][k]*L[z][k] : 0), 0 ) );
// the largest rise of any line, before -> after (points)
const Rise = ( a, b ) => LINES.reduce( ( m, [ z, k ] ) => (a[z][k] === a[z][k] && b[z][k] === b[z][k]) ? Math.max( m, b[z][k] - a[z][k] ) : m,
                                       -Infinity );

function EdgeText( s )
{
   if ( s === null || s === undefined )
      return "none";
   const parts = [];
   if ( s.rim !== 0 )
      parts.push( "rim " + F( s.rim, 2 ) );
   if ( s.edge !== 0 )
      parts.push( "outer edge " + F( 100*s.edge, 1 ) + " %" );
   if ( s.soft !== 0 )
      parts.push( "soft " + F( s.soft, 3 ) );
   if ( s.hole[0] !== 0 || s.hole[1] !== 0 )
      parts.push( "hole moved (" + F( s.hole[0], 1 ) + ", " + F( s.hole[1], 1 ) + ")" );
   return (parts.length > 0) ? parts.join( ", " ) : "all zero";
}


const Pair = ( v, d ) => (v !== null && v !== undefined) ? "(" + F( v[0], d ) + ", " + F( v[1], d ) + ")" : "-";

/*
 * One row's fine record: every value, error, null and floor, the amount
 * and the place, the two edges' amounts, what was tried.
 */
function Describe( r )
{
   const em = r.edgesMeasured;
   if ( em === undefined )
      return r.label + ": not measured (" + r.verdict + ")";
   const why = (em.why !== null && em.why !== undefined) ? Object.keys( em.why ).map( k => k + " " + em.why[k] ).join( ", " ) : "";
   let t = r.label + " [contrast " + F( r.scores.contrast, 1 ) + (em.onNebula ? ", on nebula" : "") + "]: " + em.state +
           ((em.box !== null && em.box !== undefined) ? ", box " + em.box[0] + " x " + em.box[1] : "");
   if ( em.values !== null && em.values !== undefined )
   {
      t += "; " + C.MLRReflEdgeMeasuredText( em ) + "; errors " + em.errors.map( v => (v === v && v !== null) ? +v.toPrecision( 2 ) : "-" ).join( "/" ) +
           "; nulls " + em.nulls.map( v => (v === v && v !== null) ? +v.toPrecision( 2 ) : "-" ).join( "/" ) +
           "; floors " + em.floors.map( v => (v === v && v !== null) ? +v.toPrecision( 2 ) : "-" ).join( "/" );
      const A = em.amount;
      if ( A !== undefined && A !== null )
         t += "; amount " + F( A.value, 3 ) + " ± " + F( A.error, 3 ) + " (null " + F( A.null, 3 ) + ", floor " + F( A.floor, 3 ) + "; " +
              ((A.value === A.value && A.floor > 0) ? F( Math.abs( A.value )/A.floor, 1 ) + " floors; " : "") + A.reason +
              ((A.edges !== null && A.edges !== undefined) ? "; outer " + ((A.edges[0] !== null) ? F( A.edges[0][0], 2 ) + " ± " + F( A.edges[0][1], 2 ) : "-") +
               ", hole " + ((A.edges[1] !== null) ? F( A.edges[1][0], 2 ) + " ± " + F( A.edges[1][1], 2 ) : "-") : "") + ")";
      const P = em.placeMeasured;
      if ( P !== undefined && P !== null && P.value !== null )
         t += "; place " + Pair( P.value, 1 ) + " ± " + Pair( P.error, 1 ) + " (null " + Pair( P.null, 1 ) + ", floor " + Pair( P.floor, 1 ) + "; " +
              F( Math.hypot( P.value[0], P.value[1] )/Math.max( P.floor[0], P.floor[1] ), 1 ) + " floors; " + P.reason + ")";
   }
   return t + "; sectors " + JSON.stringify( em.sectors ) + ", screened " + em.screened + ", rounds " + em.rounds + "; why: " + why +
          "; suggested " + EdgeText( em.suggested ) + (em.refused ? ", refused as drawn" : "") + (em.same ? ", same as drawn" : "") +
          "; tried " + em.tried.map( q => "[" + q.keep.join( "+" ) + (q.pass ? " pass" : " fail") + " gain " + F( q.gain, 2 ) + " line " +
                                          F( q.lineRise, 1 ) + " score " + F( q.scoreRise, 1 ) + "]" ).join( " " ) +
          "; renders " + em.renders + "; verdict " + r.verdict;
}

/*
 * A hard stretch of a crop to 8 bits (lo and hi from the "before" crop: its
 * median less 3 sigma to its median plus 8 sigma), binned by 2, as PNG.
 */
function WritePNG( file, data, W, o, lo, hi )
{
   const b = 2;
   const bw = Math.floor( o.w/b );
   const bh = Math.floor( o.h/b );
   const px = Buffer.alloc( 3*bw*bh );
   for ( let j = 0; j < bh; ++j )
      for ( let i = 0; i < bw; ++i )
      {
         let sum = 0;
         for ( let jj = 0; jj < b; ++jj )
            for ( let ii = 0; ii < b; ++ii )
               sum += data[(o.y0 + j*b + jj)*W + o.x0 + i*b + ii];
         let v = (sum/(b*b) - lo)/(hi - lo);
         v = Math.max( 0, Math.min( 1, (v === v) ? v : 0 ) );
         px[3*(j*bw + i)] = px[3*(j*bw + i) + 1] = px[3*(j*bw + i) + 2] = Math.round( 255*v );
      }
   PNG.WritePNG( file, bw, bh, 3, px );
}


// the rows a fine value was set on (a field marked "edge lines")
const FineRows = an => an.rows.filter( r => r.suggestion !== null && [ "edges", "amount", "nudge" ].some( g => r.marks[g] === "edge lines" ) );
const SetText = r => [ (r.marks.edges === "edge lines") ? EdgeText( r.suggestion ) : null,
                       (r.marks.amount === "edge lines") ? "amount " + F( r.suggestion.amount, 2 ) : null,
                       (r.marks.nudge === "edge lines") ? "moved to " + Pair( r.suggestion.nudge, 2 ) : null ].filter( x => x !== null ).join( ", " );

/*
 * The whole score of one master: m the detection, base the adjust before
 * Analyse, tag the file names' prefix. Returns { a, rows: { key@source: {
 * key, label, none, grid, fine (the lines), set (a fine value), rise
 * (fine against none), riseGrid (fine against M11o) } }, again }.
 */
function Score( m, base, label, tag )
{
   const s = m.s;
   const W = s.width;
   const H = s.height;
   const a = Analyse( m, base );
   const f = a.fine.fine;
   for ( const l of a.fine.summary )
      Log( "   " + label + " summary: " + l );
   for ( const r of a.fine.rows )
      Log( "   " + label + " " + Describe( r ) );
   Row( "Time and memory", label, null, "Analyse " + F( a.seconds.fine, 1 ) + " s with the fine pass (the pass " + F( f.seconds, 1 ) +
        " s for " + F( f.mpx, 1 ) + " Mpx of boxes, " + F( f.seconds/f.mpx, 2 ) + " s per Mpx; the estimate at 0.9 s per Mpx " +
        F( f.estimate, 1 ) + " s), " + F( a.seconds.grid, 1 ) + " s as M11o, " + F( a.seconds.none, 1 ) + " s without the edge step; " +
        f.measured + " measured, " + f.suggested + " suggested; peak heap " + F( a.peak.heap/1e6, 0 ) + " MB, rss " +
        F( a.peak.rss/1e6, 0 ) + " MB" );
   const adjusts = { none: C.MLRApplySuggestions( base, a.none ).adjust, grid: C.MLRApplySuggestions( base, a.grid ).adjust };
   const applied = C.MLRApplySuggestions( base, a.fine );
   adjusts.fine = applied.adjust;
   Log( "   " + label + ": the fine analysis set " + applied.set + " value(s) on " + applied.reflections + " reflection(s), kept " + applied.kept );
   for ( const r of a.fine.rows )
      if ( r.suggestion !== null )
         Log( "   " + label + " suggestion " + r.label + ": " + JSON.stringify( r.suggestion ) + " " + JSON.stringify( r.marks ) );
   // the info box's sentence of each measured reflection, with the fine
   // suggestions set
   for ( const r of a.fine.rows )
      if ( r.edgesMeasured !== undefined && r.edgesMeasured.state === "measured" )
         Log( "   " + label + " info box " + r.label + ": " +
              C.MLRReflEdgeSentence( r.edgesMeasured, C.MLRAdjustReflection( adjusts.fine, r.sourceId, r.key ) ) );
   Log( "   " + label + " seconds per reflection (from its first heartbeat to the next one's): " +
        a.each.map( e => e.label.replace( /^.*reflection /, "" ) + " " + F( e.seconds, 1 ) ).join( ", " ) );
   const t = process.hrtime.bigint();
   const corr = { none: Corrected( m, adjusts.none ), grid: Corrected( m, adjusts.grid ), fine: Corrected( m, adjusts.fine ) };
   Log( "   " + label + ": three corrections " + F( Number( process.hrtime.bigint() - t )/1e9, 1 ) + " s" );
   const plan = C.MLRPipelineRemovalPlan( m.result.sources, m.result.lattices, W, H, s.channels.length,
                                          Object.assign( {}, m.options, { adjust: adjusts.none } ) );
   const items = C.MLRReflItems( plan, m.result, adjusts.none, m.ref );
   const out = {};
   Log( "   " + label + ": lines at full resolution, % of each reflection's brightness: outer ring / one-sided | hole ring / one-sided" );
   for ( const r of a.fine.rows )
   {
      const em = r.edgesMeasured;
      if ( em === undefined || em.state !== "measured" || r.kind !== "disc" )
         continue;
      const rr = items.find( q => q.kind === "disc" && q.sourceId === r.sourceId && q.key === r.key );
      if ( rr === undefined )
         continue;
      const cx = rr.centres[0].x - rr.dx;
      const cy = rr.centres[0].y - rr.dy;
      // the brightness: the reflection's own model over 0.80 to 0.90 R
      const half = Math.round( 1.25*rr.R );
      const o = { x0: Math.max( 0, Math.round( cx ) - half ), y0: Math.max( 0, Math.round( cy ) - half ) };
      o.w = Math.min( W, Math.round( cx ) + half ) - o.x0;
      o.h = Math.min( H, Math.round( cy ) + half ) - o.y0;
      const idx = plan.items.findIndex( it => it.lattice !== undefined && it.lattice === rr.lattice );
      const Ms = C.MLRRenderLatticeLayer( plan, C.MLRNewTile( o.x0, o.y0, o.w, o.h, 1 ), { only: { kind: "disc", item: Math.max( 0, idx ), order: r.key } } );
      const M = Ms[Math.min( m.ref, Ms.length - 1 )];
      const body = [];
      for ( let j = 0; j < o.h; j += 3 )
         for ( let i = 0; i < o.w; i += 3 )
         {
            const q = Math.hypot( o.x0 + i - (cx + rr.dx), o.y0 + j - (cy + rr.dy) )/rr.R;
            if ( q > 0.8 && q < 0.9 )
               body.push( M[j*o.w + i] );
         }
      const height = Median( body );
      const w0 = Math.max( rr.edgeWidth, 2 );
      const L = {};
      for ( const k of [ "none", "grid", "fine" ] )
         L[k] = Lines( corr[k], W, H, cx, cy, rr.R, rr.eps, w0, height );
      const set = FineRows( a.fine ).indexOf( r ) >= 0;
      const g = a.grid.rows.find( q => q.sourceId === r.sourceId && q.key === r.key );
      const gs = (g !== undefined && g.suggestion !== null && g.suggestion.hole !== undefined) ? EdgeText( g.suggestion ) : "none";
      out[r.key + "@" + r.sourceId] = { key: r.key, label: r.label, none: L.none, grid: L.grid, fine: L.fine, set,
                                        rise: Rise( L.none, L.fine ), riseGrid: Rise( L.grid, L.fine ) };
      Log( "   " + label + " " + r.label + (set ? " *" : "") + ": none " + LT( L.none ) + " (" + F( Sum( L.none ), 1 ) + "), M11o " +
           LT( L.grid ) + " (" + F( Sum( L.grid ), 1 ) + "; " + gs + "), fine " + LT( L.fine ) + " (" + F( Sum( L.fine ), 1 ) +
           "; " + (set ? SetText( r ) : "nothing") + "); largest rise " + F( Rise( L.none, L.fine ), 1 ) + " points on none, " +
           F( Rise( L.grid, L.fine ), 1 ) + " on M11o" );
      if ( set && args.png !== "0" )
      {
         const sample = [];
         for ( let j = 0; j < o.h; j += 3 )
            for ( let i = 0; i < o.w; i += 3 )
               sample.push( corr.none[(o.y0 + j)*W + o.x0 + i] );
         const med = Median( sample );
         const mad = 1.4826*Median( sample.map( v => Math.abs( v - med ) ) );
         const name = tag + "-" + r.key.replace( ",", "_" );
         WritePNG( path.join( M11P, name + "-original.png" ), s.channels[m.ref], W, o, med - 3*mad, med + 8*mad );
         WritePNG( path.join( M11P, name + "-m11o.png" ), corr.grid, W, o, med - 3*mad, med + 8*mad );
         WritePNG( path.join( M11P, name + "-fine.png" ), corr.fine, W, o, med - 3*mad, med + 8*mad );
      }
   }
   // the second Analyse, every fine suggestion set
   const again = C.MLRAnalyseReflections( m.result.located.maps, m.result, adjusts.fine,
                                          Object.assign( {}, m.plan.pipeline.analysis || {},
                                                         { image: { channels: s.channels, width: W, height: H }, fineEdges: true,
                                                           ref: m.ref } ) );
   const more = FineRows( again );
   Row( "A second Analyse", label, more.length === 0, (more.length === 0) ? "nothing further" :
        "again on " + more.map( r => r.label + " " + SetText( r ) ).join( "; " ) );
   return { a, rows: out, again };
}

const Find = ( sc, key ) => Object.values( sc.rows ).find( q => q.key === key );
const NoRise = ( sc, label, sample, others ) =>
{
   const rises = Object.values( sc.rows ).filter( q => (others === undefined || others( q )) && q.rise > 1 );
   Row( label + ": no line more than 1 point higher", sample, rises.length === 0,
        (rises.length === 0 ? "none" : rises.map( q => q.label + " +" + F( q.rise, 1 ) ).join( ", " )) + " (" +
        Object.keys( sc.rows ).length + " reflections measured)" );
};

/*
 * A star for marks as the dialog picks it (score-m11j.js's DialogStar()).
 */
function DialogStar( m, marks, rules )
{
   const r = m.result;
   const pool = [];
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
   return (pick !== null && pick !== undefined && pick.star !== undefined && pick.star !== null) ? [ pick.star.x, pick.star.y ] : null;
}

/*
 * A marked master: the detection, the marks applied; returns { m, base }.
 */
function Marked( filter, set, marks, star, label )
{
   const m = Detect( ReadMaster( filter, set ), 7.95, label );
   const s0 = (star !== null) ? star : DialogStar( m, marks, 2 );
   const entry = { marks: marks.map( q => [ q[0], q[1], q[2] || 0 ] ), star: s0, starBy: (star !== null) ? "click" : "auto", fit: null,
                   rules: 2 };
   const t = process.hrtime.bigint();
   C.MLRPipelineApplyMarked( m.s.channels, m.s.width, m.s.height, m.result, C.MLRNewAdjust( { marked: [ entry ] } ), Object.assign( {}, m.options ) );
   Log( label + ": marked fit " + F( Number( process.hrtime.bigint() - t )/1e9, 1 ) + " s, star " + JSON.stringify( s0 ) );
   return { m, base: C.MLRNewAdjust( { marked: [ entry ] } ) };
}

// ----------------------------------------------------------------------------
// 1. SII, uncropped and cropped, the owner's marks
// ----------------------------------------------------------------------------

const SII = [ [ "sii", "uncropped", [ [ 3170, 2594 ], [ 1452, 876 ] ], [ 1530.5, 2565.5 ] ],
              [ "siicrop", "cropped", [ [ 3067, 2506 ], [ 1349, 788 ] ], [ 1427.5, 2477.5 ] ] ];
for ( const [ row, set, marks, star ] of SII )
{
   if ( !Wanted( row ) )
      continue;
   const label = "SII, " + set;
   const { m, base } = Marked( "SII", set, marks, star, label );
   const sc = Score( m, base, label, "sii-" + set );
   const f = sc.a.fine.fine;
   if ( set === "uncropped" )
   {
      NoRise( sc, label, "SII" );
      const w = Find( sc, "-1,0" );
      const wr = sc.a.fine.rows.find( r => r.key === "-1,0" );
      Row( label + ": (-1,0) gets a soft edge, its outer line falls", "SII",
           w !== undefined && wr.suggestion !== null && wr.suggestion.soft > 0 && w.fine.outer.ring < w.none.outer.ring,
           (w === undefined) ? "not measured" : "values " + ((wr.suggestion !== null) ? SetText( wr ) : "none") + "; outer ring " +
           F( w.none.outer.ring, 1 ) + " -> " + F( w.fine.outer.ring, 1 ) + " % (M11o " + F( w.grid.outer.ring, 1 ) +
           ") [R41: soft 0.052; 22.2 -> 18.9 %; M11o: 0.063, 18.7 %]" );
      const set2 = sc.a.fine.rows.filter( r => r.suggestion !== null && (r.marks.amount === "edge lines" || r.marks.nudge === "edge lines") );
      Row( label + ": no amount and no place unless it passes as drawn", "SII",
           set2.every( r => r.edgesMeasured.tried.some( q => q.pass ) ),
           (set2.length === 0) ? "none [R41: none reaches 4 or 5 floors]" : set2.map( r => r.label + " " + SetText( r ) ).join( "; " ) );
      Row( label + ": the fine pass under 12 s", "SII", f.seconds < 12, F( f.seconds, 1 ) + " s for " + F( f.mpx, 1 ) + " Mpx [R41: 9.8 s]" );
   }
   else
      Row( label + ": recorded", "SII", null, FineRows( sc.a.fine ).map( r => r.label + " " + SetText( r ) ).join( "; " ) || "nothing set" );
}

// ----------------------------------------------------------------------------
// 2. The contributed H-alpha master (the detection's pattern)
// ----------------------------------------------------------------------------

if ( Wanted( "ha" ) )
{
   const s = ReadSample( "ha" );
   if ( s === null )
      Row( "H-alpha", "ha", null, "not in samples.json: not run" );
   else
   {
      const m = Detect( s, 0, "H-alpha" );
      const sc = Score( m, C.MLRNewAdjust( {} ), "H-alpha", "ha" );
      for ( const [ key, r41 ] of [ [ "-1,0", "(7.7, 6.6) px, 24.8 -> 13.6 %; M11o 13.4" ],
                                    [ "1,0", "(9.5, 8.4) px, place revised by (-5.8, -4.8) px, 22.6 -> 14.7 %; M11o 14.7" ] ] )
      {
         const q = Find( sc, key );
         const r = sc.a.fine.rows.find( x => x.key === key );
         Row( "H-alpha (" + key + ") Hole moved, lines as M11o's within 1 point", "ha",
              q !== undefined && r.suggestion !== null && r.suggestion.hole !== undefined && (r.suggestion.hole[0] !== 0 || r.suggestion.hole[1] !== 0) &&
              Math.abs( Sum( q.fine ) - Sum( q.grid ) ) <= 1,
              (q === undefined) ? "not measured" : "values " + ((r.suggestion !== null) ? SetText( r ) : "none") +
              ((r.suggestion !== null && r.suggestion.nudge !== undefined) ? ", place " + Pair( r.suggestion.nudge, 1 ) : "") + "; lines " +
              F( Sum( q.none ), 1 ) + " -> " + F( Sum( q.fine ), 1 ) + " % (M11o " + F( Sum( q.grid ), 1 ) + ") [R41: " + r41 + "]" );
      }
      NoRise( sc, "H-alpha (the others)", "ha", q => q.key !== "-1,0" && q.key !== "1,0" );
      const f = sc.a.fine.fine;
      Row( "H-alpha: the fine pass under 60 s", "ha", f.seconds < 60, F( f.seconds, 1 ) + " s for " + F( f.mpx, 1 ) + " Mpx [R41: 115 s]" );
   }
}

// ----------------------------------------------------------------------------
// 3. The M42-field OIII master as marked for M11h
// ----------------------------------------------------------------------------

if ( Wanted( "oiii" ) )
{
   const { m, base } = Marked( "OIII", "cropped", [ [ 2628, 2500, 0 ], [ 3920, 2500, 0 ] ], null, "OIII, cropped" );
   const sc = Score( m, base, "OIII, cropped", "oiii" );
   const set = FineRows( sc.a.fine );
   Row( "OIII: no value", "OIII", set.length === 0, (set.length === 0) ? "none" : set.map( r => r.label + " " + SetText( r ) ).join( "; " ) );
   NoRise( sc, "OIII", "OIII" );
}

Log( "done in " + F( (Date.now() - T0)/1000, 0 ) + " s" );

// ----------------------------------------------------------------------------
// EOF score-m11p.js - Released 2026-12-04
