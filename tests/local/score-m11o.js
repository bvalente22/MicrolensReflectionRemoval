// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness (not shipped)
// ----------------------------------------------------------------------------
// score-m11o.js - Released 2026-12-04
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
 * The rows of design section 9.3 (t) for milestone M11o (revision 8.21,
 * design 7.32: Analyse suggests the four edge values), through the built
 * pipeline and MLRAnalyseReflections() in Node. Holds no data and no path:
 * the M42-field SII masters are read from the folders named by the
 * environment variables R35_DIR (uncropped) and R31_DIR (cropped; . tests/
 * local/r37/r37-env.sh sets both), the contributed masters through
 * tests/local/samples.json. Everything written goes to tests/local/output/
 * (git-ignored).
 *
 *    node tests/local/score-m11o.js [core=<dir>] [rows=sii,siicrop,ha,oiii] [png=0]
 *
 * For each master: the detection as the dialog runs it (the SII masters
 * with the focal ratio typed, f/7.95, and the owner's marks, rules 2,
 * through MLRPipelineApplyMarked()); then Analyse at the defaults and with
 * analysis.edgeSuggestions false (the times: the median of three runs of
 * each, alternated). "Before" is the image corrected through
 * MLRApplyRemoval() with the suggestions of the analysis without the edge
 * step set, "after" with all of Analyse's suggestions set: the edge values
 * and the revised place included. Each reflection whose edges were
 * measured gets R39's lines at full resolution (score-m11n.js's measure:
 * 16 sectors, 2 px rings within 0.12 R of each edge, each sector's straight
 * line taken out; "ring" the rms of the all-round mean, "one-sided" that
 * of the first harmonic, over the rings within two edge widths, in % of the
 * reflection's brightness) about its fitted centre, before and after. Then
 * the second Analyse, with every suggestion set: no further edge value.
 *
 * Writes tests/local/output/scores-m11o.txt and scores-m11o.json, and
 * crops at a hard stretch in tests/local/output/m11o/ for each reflection
 * that gets an edge value (original, before, after).
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );

const ROOT = path.resolve( __dirname, "..", ".." );
const OUT = path.join( __dirname, "output" );
const M11O = path.join( OUT, "m11o" );
fs.mkdirSync( M11O, { recursive: true } );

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
   fs.writeFileSync( path.join( OUT, "scores-m11o.txt" ), lines.join( "\n" ) + "\n" );
}
const report = { rows: [] };
function Row( row, sample, pass, text )
{
   report.rows.push( { row, sample, pass, text } );
   Log( (pass === null ? "      " : pass ? "PASS  " : "FAIL  ") + row + " | " + sample + " | " + text );
   fs.writeFileSync( path.join( OUT, "scores-m11o.json" ), JSON.stringify( report, null, 1 ) );
}

// ----------------------------------------------------------------------------
// The core: the working tree's (a copy)
// ----------------------------------------------------------------------------

function CopyCore()
{
   if ( args.core )
      return path.resolve( args.core );
   const dir = path.join( M11O, "core-m11o" );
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
 * Analyse as the dialog runs it, with and without the edge step: { an,
 * off, seconds, secondsOff } (the times the median of three runs each,
 * alternated; the results are the same every time).
 */
function Analyse( m, adjust, reps )
{
   m.ref = C.MLRPipelineReferenceChannel( m.result.sources );
   const Run = options =>
   {
      const t = process.hrtime.bigint();
      const an = C.MLRAnalyseReflections( m.result.located.maps, m.result, adjust,
                                          Object.assign( {}, m.plan.pipeline.analysis || {}, options, { ref: m.ref } ) );
      return { an, seconds: Number( process.hrtime.bigint() - t )/1e9 };
   };
   const Median = a => a.slice().sort( ( p, q ) => p - q )[a.length >> 1];
   const on = Run( {} );
   const off = Run( { edgeSuggestions: false } );
   const ts = [ on.seconds ];
   const tsOff = [ off.seconds ];
   for ( let k = 1; k < (reps || 3); ++k )
   {
      ts.push( Run( {} ).seconds );
      tsOff.push( Run( { edgeSuggestions: false } ).seconds );
   }
   return { an: on.an, off: off.an, seconds: Median( ts ), secondsOff: Median( tsOff ) };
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

function Describe( r )
{
   const em = r.edgesMeasured;
   if ( em === undefined )
      return r.label + ": not measured (" + r.verdict + ")";
   const why = (em.why !== null && em.why !== undefined) ? Object.keys( em.why ).map( k => k + " " + em.why[k] ).join( ", " ) : "";
   return r.label + ": " + em.state + ((em.values !== null) ? "; " + C.MLRReflEdgeMeasuredText( em ) : "") +
          "; sectors " + JSON.stringify( em.sectors ) + ", screened " + em.screened + ", rounds " + em.rounds +
          ((em.nulls !== null) ? "; nulls " + em.nulls.map( v => (v === v && v !== null) ? +v.toPrecision( 2 ) : "-" ).join( "/" ) : "") +
          "; why: " + why + "; suggested " + EdgeText( em.suggested ) + ((em.place !== null) ? ", place revised by (" +
          F( em.place[0], 1 ) + ", " + F( em.place[1], 1 ) + ")" : "") + (em.refused ? ", refused as drawn" : "") +
          (em.same ? ", same as drawn" : "") + "; tried " + em.tried.map( t => "[" + t.keep.join( "+" ) + (t.pass ? " pass" : " fail") + "]" ).join( " " ) +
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

/*
 * The whole score of one master: m the detection, base the adjust before
 * Analyse, tag the file names' prefix. Returns { a, rows: { label: {
 * key, kind, before, after, suggested } }, again }.
 */
function Score( m, base, label, tag )
{
   const s = m.s;
   const W = s.width;
   const H = s.height;
   const a = Analyse( m, base );
   for ( const l of a.an.summary )
      Log( "   " + label + " summary: " + l );
   for ( const r of a.an.rows )
      Log( "   " + label + " " + Describe( r ) );
   const extra = a.seconds - a.secondsOff;
   Row( "Time", label, extra <= a.secondsOff/3, "Analyse " + F( a.seconds, 2 ) + " s, without the edge step " + F( a.secondsOff, 2 ) +
        " s: the step " + F( extra, 2 ) + " s (" + F( 100*extra/a.secondsOff, 0 ) + " % added; at most a third)" );
   const before = C.MLRApplySuggestions( base, a.off ).adjust;
   const applied = C.MLRApplySuggestions( base, a.an );
   const after = applied.adjust;
   Log( "   " + label + ": Analyse set " + applied.set + " value(s) on " + applied.reflections + " reflection(s), kept " + applied.kept );
   for ( const r of a.an.rows )
      if ( r.suggestion !== null )
         Log( "   " + label + " suggestion " + r.label + ": " + JSON.stringify( r.suggestion ) );
   // the reflections' geometry as the analysis sees it (the unmoved centre)
   const t = process.hrtime.bigint();
   const cB = Corrected( m, before );
   const cA = Corrected( m, after );
   Log( "   " + label + ": two corrections " + F( Number( process.hrtime.bigint() - t )/1e9, 1 ) + " s" );
   const plan = C.MLRPipelineRemovalPlan( m.result.sources, m.result.lattices, W, H, s.channels.length,
                                          Object.assign( {}, m.options, { adjust: before } ) );
   const items = C.MLRReflItems( plan, m.result, before, m.ref );
   const out = {};
   Log( "   " + label + ": lines at full resolution, % of each reflection's brightness: outer ring / one-sided | hole ring / one-sided" );
   for ( const r of a.an.rows )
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
      const LB = Lines( cB, W, H, cx, cy, rr.R, rr.eps, w0, height );
      const LA = Lines( cA, W, H, cx, cy, rr.R, rr.eps, w0, height );
      const sug = (r.suggestion !== null && r.suggestion.hole !== undefined) ? r.suggestion : null;
      out[r.key + "@" + r.sourceId] = { key: r.key, label: r.label, before: LB, after: LA, suggested: sug, rise: Rise( LB, LA ) };
      Log( "   " + label + " " + r.label + (sug !== null ? " *" : "") + ": before " + LT( LB ) + " (sum " + F( Sum( LB ), 1 ) + "), after " +
           LT( LA ) + " (sum " + F( Sum( LA ), 1 ) + "); largest rise " + F( Rise( LB, LA ), 1 ) + " points" +
           ((sug !== null) ? "; values " + EdgeText( sug ) + ((r.suggestion.nudge !== undefined) ? ", moved (" + F( r.suggestion.nudge[0], 2 ) +
           ", " + F( r.suggestion.nudge[1], 2 ) + ")" : "") : "") );
      if ( sug !== null && args.png !== "0" )
      {
         const sample = [];
         for ( let j = 0; j < o.h; j += 3 )
            for ( let i = 0; i < o.w; i += 3 )
               sample.push( cB[(o.y0 + j)*W + o.x0 + i] );
         const med = Median( sample );
         const mad = 1.4826*Median( sample.map( v => Math.abs( v - med ) ) );
         const name = tag + "-" + r.key.replace( ",", "_" );
         WritePNG( path.join( M11O, name + "-original.png" ), s.channels[m.ref], W, o, med - 3*mad, med + 8*mad );
         WritePNG( path.join( M11O, name + "-before.png" ), cB, W, o, med - 3*mad, med + 8*mad );
         WritePNG( path.join( M11O, name + "-after.png" ), cA, W, o, med - 3*mad, med + 8*mad );
      }
   }
   // the second Analyse, every suggestion set
   const again = C.MLRAnalyseReflections( m.result.located.maps, m.result, after,
                                          Object.assign( {}, m.plan.pipeline.analysis || {}, { ref: m.ref } ) );
   const more = again.rows.filter( r => r.suggestion !== null && r.suggestion.hole !== undefined );
   const changed = again.rows.filter( r =>
   {
      const p = a.an.rows.find( q => q.sourceId === r.sourceId && q.key === r.key );
      return p !== undefined && p.verdict !== r.verdict;
   } );
   Row( "A second Analyse", label, more.length === 0, (more.length === 0 ? "no further edge value" : "edge values again on " +
        more.map( r => r.label + " " + EdgeText( r.suggestion ) ).join( "; " )) + "; verdicts that change: " +
        ((changed.length > 0) ? changed.map( r => r.label + " " + a.an.rows.find( q => q.sourceId === r.sourceId && q.key === r.key ).verdict +
        " -> " + r.verdict ).join( ", " ) : "none") );
   return { a, rows: out, again };
}

const EdgeRows = an => an.rows.filter( r => r.suggestion !== null && r.suggestion.hole !== undefined );
const Find = ( sc, key ) => Object.values( sc.rows ).find( q => q.key === key );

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
   const m = Detect( ReadMaster( "SII", set ), 7.95, label );
   const entry = { marks: marks.map( q => [ q[0], q[1], 0 ] ), star, starBy: "click", fit: null, rules: 2 };
   const t = process.hrtime.bigint();
   C.MLRPipelineApplyMarked( m.s.channels, m.s.width, m.s.height, m.result, C.MLRNewAdjust( { marked: [ entry ] } ), Object.assign( {}, m.options ) );
   Log( label + ": marked fit " + F( Number( process.hrtime.bigint() - t )/1e9, 1 ) + " s" );
   const sc = Score( m, C.MLRNewAdjust( { marked: [ entry ] } ), label, "sii-" + set );
   const values = EdgeRows( sc.a.an );
   if ( set === "uncropped" )
   {
      const rises = Object.values( sc.rows ).filter( q => q.rise > 1 );
      Row( label + ": no line more than 1 point higher", "SII", rises.length === 0,
           (rises.length === 0 ? "none" : rises.map( q => q.label + " +" + F( q.rise, 1 ) ).join( ", " )) + " (" +
           Object.keys( sc.rows ).length + " reflections measured)" );
      const w = Find( sc, "-1,0" );
      Row( label + ": (-1,0) gets a soft edge, its outer line falls", "SII",
           w !== undefined && w.suggested !== null && w.suggested.soft > 0 && w.after.outer.ring < w.before.outer.ring,
           (w === undefined) ? "not measured" : "values " + EdgeText( w.suggested ) + "; outer ring " + F( w.before.outer.ring, 1 ) + " -> " +
           F( w.after.outer.ring, 1 ) + " % [R40: soft 0.063; 22.2 -> 18.7 %]" );
      const z = Find( sc, "0,-1" );
      Row( label + ": (0,-1) gets no value, its all-round lines stay", "SII",
           z !== undefined && z.suggested === null && Math.abs( z.after.outer.ring - z.before.outer.ring ) <= 1 &&
           !(Math.abs( z.after.hole.ring - z.before.hole.ring ) > 1),
           (z === undefined) ? "not measured" : "values " + EdgeText( z.suggested ) + "; outer ring " + F( z.before.outer.ring, 1 ) + " -> " +
           F( z.after.outer.ring, 1 ) + ", hole ring " + F( z.before.hole.ring, 1 ) + " -> " + F( z.after.hole.ring, 1 ) +
           " % [R40: 10.7 and 18.1 %]" );
   }
   else
      Row( label + ": no edge value", "SII", values.length === 0, (values.length === 0) ? "none" :
           values.map( r => r.label + " " + EdgeText( r.suggestion ) ).join( "; " ) );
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
   const sc = Score( m, C.MLRNewAdjust( {} ), rowLabel, name );
   check( sc );
}

if ( Wanted( "ha" ) )
   Sample( "ha", "H-alpha", sc =>
   {
      for ( const [ key, r40 ] of [ [ "-1,0", "(4.2, 2.9) px, 17.8 -> 13.4 %" ], [ "1,0", "(9.7, 8.6) px, place revised by (-6.0, -4.8) px, 18.0 -> 14.7 %" ] ] )
      {
         const q = Find( sc, key );
         Row( "H-alpha (" + key + ") Hole moved, lines a fifth lower", "ha",
              q !== undefined && q.suggested !== null && (q.suggested.hole[0] !== 0 || q.suggested.hole[1] !== 0) &&
              Sum( q.after ) <= 0.8*Sum( q.before ),
              (q === undefined) ? "not measured" : "values " + EdgeText( q.suggested ) + "; lines " + F( Sum( q.before ), 1 ) + " -> " +
              F( Sum( q.after ), 1 ) + " % [R40: " + r40 + "]" );
      }
      const others = Object.values( sc.rows ).filter( q => q.key !== "-1,0" && q.key !== "1,0" && q.rise > 1 );
      Row( "H-alpha: no other reflection's lines rise", "ha", others.length === 0,
           (others.length === 0) ? "none" : others.map( q => q.label + " +" + F( q.rise, 1 ) ).join( ", " ) );
   } );

if ( Wanted( "oiii" ) )
   Sample( "oiii", "OIII", sc =>
   {
      const rises = Object.values( sc.rows ).filter( q => q.rise > 1 );
      Row( "OIII: no line more than 1 point higher", "oiii", rises.length === 0,
           (rises.length === 0 ? "none" : rises.map( q => q.label + " +" + F( q.rise, 1 ) ).join( ", " )) + "; edge values on " +
           EdgeRows( sc.a.an ).length + " reflection(s) [R40: none]" );
   } );

Log( "done in " + F( (Date.now() - T0)/1000, 0 ) + " s" );

// ----------------------------------------------------------------------------
// EOF score-m11o.js - Released 2026-12-04
