// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness (not shipped)
// ----------------------------------------------------------------------------
// score-m11r.js - Released 2026-12-05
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
 * The rows of design section 9.3 (v) for milestone M11r (revision 8.24,
 * design 7.35: the manual lattice), through the built pipeline in Node.
 * Holds no data and no path: the uncropped SII master is read from the
 * folder named by R35_DIR, the M42-field OIII master from R31_DIR
 * (. tests/local/r37/r37-env.sh sets both). Everything written goes to
 * tests/local/output/ (git-ignored).
 *
 *    node tests/local/score-m11r.js [core=<dir>] [rows=v1,...,v9] [old=0]
 *
 * The SII master is detected as the dialog does (f/7.95 typed). An entry of
 * rules 3 is built as Fit Manual Lattice builds it (MLRManualEntry()): the
 * star at (1530.5, 2565.5), reflections drawn at the owner's marks (3170,
 * 2594) and (1452, 876), 10 % larger than the fitted disc, the hole at 44 %
 * of the drawn size; it is applied through MLRPipelineApplyMarked().
 *
 *  v1 Rings: both reflections ring 1, not unsure.
 *  v2 The fit: K within 0.2 % of 9469.5, disc within 1 % of 580.7, centre
 *     within 2 px of (1451.8, 2595.0), vanes within 1 degree of 43.4 and
 *     133.2.
 *  v3 No focal ratio: detected with none typed: the disc within 1 %; with
 *     manualSizes false more than 4 % off.
 *  v4 The hole drawn at 34 %: the vanes found and K within 0.2 %.
 *  v5 Vanes off: no vanes, K within 0.3 %, the fit faster.
 *  v6 The correction: R39's lines (score-m11n.js) on the five reflections
 *     of the default correction no worse than the marks' (rules 2) by more
 *     than 2 points.
 *  v7 Old entry: the owner's marks (rules 2) give the lattice of commit
 *     c01f138 exactly (that commit's core read with git show; old=0 skips).
 *  v8 The ghost, SII: a ghost drawn at the fitted pattern's middle, 10 %
 *     large: matched to the measured edge, the centre reflection removed,
 *     the outer line within 2 points of the marks' (score-m11m.js's
 *     measure), the lattice of v2 within its tolerances.
 *  v9 The ghost, OIII: the owner's two marks on one side as reflections,
 *     the ghost drawn at (1373, 2488) radius 402, and 20 px off: K within
 *     1.5 % of 9359.5 and the centre within 15 px of (1348.9, 2495.2), the
 *     drawn ghost in the removal plan; the 20 px case reported only. With
 *     no ghost drawn, for the ghost step's effect.
 *
 * Writes tests/local/output/scores-m11r.txt and scores-m11r.json.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const child = require( "node:child_process" );

const ROOT = path.resolve( __dirname, "..", ".." );
const OUT = path.join( __dirname, "output" );
const M11R = path.join( OUT, "m11r" );
fs.mkdirSync( M11R, { recursive: true } );

const args = {};
for ( const a of process.argv.slice( 2 ) )
{
   const m = /^([A-Za-z0-9]+)=(.*)$/.exec( a );
   if ( m !== null )
      args[m[1]] = m[2];
}
const ROWS = (args.rows || "v1,v2,v3,v4,v5,v6,v7,v8,v9").split( "," );
const Wanted = r => ROWS.indexOf( r ) >= 0;
const lines = [];
const T0 = Date.now();
function Log( text )
{
   const line = "[" + ((Date.now() - T0)/1000).toFixed( 0 ) + " s] " + text;
   lines.push( line );
   console.log( line );
   fs.writeFileSync( path.join( OUT, "scores-m11r.txt" ), lines.join( "\n" ) + "\n" );
}
const report = { rows: [] };
function Row( row, sample, pass, text )
{
   report.rows.push( { row, sample, pass, text } );
   Log( (pass === null ? "      " : pass ? "PASS  " : "FAIL  ") + row + " | " + sample + " | " + text );
   fs.writeFileSync( path.join( OUT, "scores-m11r.json" ), JSON.stringify( report, null, 1 ) );
}

// ----------------------------------------------------------------------------
// The cores: the working tree's (a copy) and commit c01f138's
// ----------------------------------------------------------------------------

function CopyCore()
{
   if ( args.core )
      return path.resolve( args.core );
   const dir = path.join( M11R, "core-m11r" );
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

/*
 * Commit rev's src/, tools/ and the two entry files, written with git show
 * (the index and the working tree are not touched).
 */
function CommitCore( rev )
{
   const dir = path.join( M11R, "core-" + rev );
   fs.rmSync( dir, { recursive: true, force: true } );
   const Git = a => child.execFileSync( "git", a, { cwd: ROOT, maxBuffer: 1 << 28 } );
   const files = Git( [ "ls-tree", "-r", "--name-only", rev, "src", "tools" ] ).toString().split( /\r?\n/ ).filter( f => f.length > 0 )
                 .concat( [ "tests/local/node-entry.js", "tests/local/MLRLatency.js" ] );
   for ( const f of files )
   {
      const to = path.join( dir, f );
      fs.mkdirSync( path.dirname( to ), { recursive: true } );
      fs.writeFileSync( to, Git( [ "show", rev + ":" + f ] ) );
   }
   return dir;
}

const Load = dir => require( path.join( dir, "tools", "pjsr-node.js" ) ).Load( path.join( dir, "tests", "local", "node-entry.js" ) ).context;
const core = CopyCore();
Log( "core " + path.relative( ROOT, core ) );
const C = Load( core );
const XISF = require( path.join( ROOT, "tools", "xisf-node.js" ) );

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

const F = ( x, d ) => (typeof x === "number" && x === x) ? x.toFixed( d === undefined ? 2 : d ) : "-";
const E = x => (typeof x === "number" && x === x) ? x.toExponential( 2 ) : "-";
const NONE = { corrected: false, mask: null, grid: false };
const SII_REF = { K: 9469.5, disc: 580.7, centre: { x: 1451.8, y: 2595.0 }, vanes: [ 43.4, 133.2 ] };
const SII_STAR = [ 1530.5, 2565.5 ];
const SII_MARKS = [ [ 3170, 2594 ], [ 1452, 876 ] ];
const MARKS = { marks: [ [ 3170, 2594, 0 ], [ 1452, 876, 0 ] ], star: SII_STAR.slice(), starBy: "click", fit: null, rules: 2 };
const OIII_REF = { K: 9359.5, centre: { x: 1348.9, y: 2495.2 }, ghost: [ 1373, 2488, 402 ] };
const OIII_MARKS = [ [ 2628, 2500 ], [ 3920, 2500 ] ];
const UNIT = 1.93e-5;

function ReadFile( file )
{
   const header = XISF.ReadXISFHeader( file );
   const image = header.images[0];
   const channels = [];
   for ( let c = 0; c < image.channels; ++c )
      channels.push( XISF.ReadXISFChannel( file, image, c ) );
   return { config: {}, file, image, channels, width: image.width, height: image.height };
}

function ReadSII()
{
   const d = process.env.R35_DIR;
   if ( !d )
      throw new Error( "set R35_DIR (. tests/local/r37/r37-env.sh)" );
   const dir = path.isAbsolute( d ) ? d : path.join( ROOT, "Sample Images", d );
   const f = fs.readdirSync( dir ).filter( n => n.indexOf( "FILTER-SII_" ) >= 0 && /\.xisf$/i.test( n ) && !/autocrop/i.test( n ) );
   if ( f.length !== 1 )
      throw new Error( "no single uncropped SII file (" + f.length + ")" );
   return ReadFile( path.join( dir, f[0] ) );
}

function ReadOIII()
{
   const d = process.env.R31_DIR;
   if ( !d )
      throw new Error( "set R31_DIR (. tests/local/r37/r37-env.sh)" );
   const dir = path.isAbsolute( d ) ? d : path.join( ROOT, "Sample Images", d );
   const f = fs.readdirSync( dir ).filter( n => n.indexOf( "FILTER-OIII_" ) >= 0 && /\.xisf$/i.test( n ) );
   if ( f.length !== 1 )
      throw new Error( "no single OIII file (" + f.length + ")" );
   return ReadFile( path.join( dir, f[0] ) );
}

/*
 * The plan as the session builds it, the focal ratio typed in the dialog
 * (none when focalRatio is 0).
 */
function PlanOf( K, s, focalRatio )
{
   const props = (s.image.properties || []).filter( p => typeof p.value === "string" || typeof p.value === "number" ||
                                                          typeof p.value === "boolean" );
   const history = [];
   for ( const p of props )
      if ( p.id === "PixInsight:ProcessingHistory" )
         for ( const id of K.MLRHistoryIdsFromXML( p.value ) )
            history.push( id );
   const plan = K.MLRPlanRun( {
      width: s.width, height: s.height, channelCount: s.channels.length, colour: s.channels.length > 1,
      keywords: s.image.keywords.map( k => ( { name: k.name, value: k.value, comment: k.comment } ) ),
      properties: props.map( p => ( { id: p.id, value: p.value } ) ), history }, {} );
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
 * The detection as the dialog runs it: { K, s, plan, options, result }.
 */
function Detect( K, s, label, focalRatio )
{
   const plan = PlanOf( K, s, focalRatio );
   const maps = K.MLRBuildMaps( s.channels, s.width, s.height, plan.pipeline.factor );
   const options = Object.assign( {}, plan.pipeline, AS_MARKED, { maps, outputs: NONE } );
   const t = process.hrtime.bigint();
   const result = K.MLRRunPipeline( s.channels, s.width, s.height, options );
   K.MLRPipelineKeepBase( result );
   Log( label + ": " + s.width + " x " + s.height + "; detection " + F( Number( process.hrtime.bigint() - t )/1e9, 1 ) + " s, " +
        result.lattices.length + " lattice(s) accepted, f/" + F( result.located.context.focalRatio, 2 ) );
   return { K, s, plan, options, result };
}

/*
 * One entry applied (Fit Manual Lattice, or Fit pattern for rules 2) under
 * extra options: { src, L, adjust, seconds }.
 */
function Apply( m, entry, extra )
{
   const adjust = m.K.MLRNewAdjust( { marked: [ entry ] } );
   const t = process.hrtime.bigint();
   const r = m.K.MLRPipelineApplyMarked( m.s.channels, m.s.width, m.s.height, m.result, adjust,
                                         Object.assign( {}, m.options, extra || {} ) );
   const seconds = Number( process.hrtime.bigint() - t )/1e9;
   const src = m.result.sources.find( q => q.marked === true ) || null;
   const L = (src !== null) ? src.lattices[0] : null;
   if ( r.dropped !== undefined && r.dropped.length > 0 )
      Log( "  dropped: " + r.dropped.join( "; " ) );
   return { src, L, adjust: r.adjust || adjust, seconds };
}

/*
 * The entry Fit Manual Lattice writes (MLRManualEntry()): reflections at
 * xy, each of radius R and hole fraction hole; ghost { x, y, R, hole } or
 * null; vanes.
 */
function ManualEntry( star, xy, R, hole, ghost, vanes, optic )
{
   return C.MLRManualEntry( { star: { x: star[0], y: star[1] }, starBy: "click",
                              reflections: xy.map( p => ( { x: p[0], y: p[1], R, hole: hole*R, ring: 0, ringBy: "auto" } ) ),
                              ghost, optic: optic || "reflector", vanes: vanes !== false, middle: null } );
}

function Corrected( m, adjust )
{
   const plan = m.K.MLRPipelineRemovalPlan( m.result.sources, m.result.lattices, m.s.width, m.s.height, m.s.channels.length,
                                            Object.assign( {}, m.options, { adjust } ) );
   return m.K.MLRApplyRemoval( m.s.channels, m.s.width, m.s.height, plan, { skyModels: m.result.located.skyModels } ).channels[0];
}

function Median( a )
{
   if ( a.length === 0 )
      return NaN;
   const b = Float64Array.from( a ).sort();
   return (b.length & 1) ? b[b.length >> 1] : 0.5*(b[(b.length >> 1) - 1] + b[b.length >> 1]);
}

function LatticeKey( L )
{
   return JSON.stringify( { K: L.K, s: L.s, R: L.discRadius, c: L.patternCentre, eps: L.epsilon, w: L.edgeWidth,
                            a: L.perChannel.map( p => Array.from( p.amplitudes ) ),
                            v: (L.vanes && L.vanes.anglesDeg) ? L.vanes.anglesDeg : null } );
}

const Vanes = L => (L.vanes && L.vanes.anglesDeg) ? L.vanes.anglesDeg.slice().sort( ( a, b ) => a - b ) : [];
const VaneText = L => JSON.stringify( Vanes( L ).map( v => +v.toFixed( 1 ) ) );
const Dk = ( L, K ) => L.K/K - 1;
const Dc = ( L, c ) => Math.hypot( L.patternCentre.x - c.x, L.patternCentre.y - c.y );

/*
 * The vanes within tol degrees of the wanted angles (mod 180).
 */
function VanesNear( L, wanted, tol )
{
   const got = Vanes( L );
   return wanted.every( w => got.some( v => { const d = Math.abs( ((v - w)%180 + 270)%180 - 90 ); return d <= tol; } ) );
}

function FitText( L )
{
   return "K " + F( L.K, 1 ) + " (" + F( 100*Dk( L, SII_REF.K ), 2 ) + " %), disc " + F( L.discRadius, 1 ) + " (" +
          F( 100*(L.discRadius/SII_REF.disc - 1), 2 ) + " %), centre (" + F( L.patternCentre.x, 1 ) + ", " + F( L.patternCentre.y, 1 ) +
          ") " + F( Dc( L, SII_REF.centre ), 1 ) + " px, eps " + F( L.epsilon, 3 ) + ", vanes " + VaneText( L );
}

function ManualText( L )
{
   const mr = L.markedReport;
   const mm = mr.manual || {};
   return "rings " + JSON.stringify( mm.rings ) + (mm.unsure ? " unsure" : "") + ", focal ratio from " + mm.focalFrom +
          ((mm.focalRatio > 0) ? " (f/" + F( mm.focalRatio, 2 ) + ")" : "") + ", hole " +
          ((mm.hole !== null && mm.hole !== undefined) ? F( mm.hole.obstruction, 3 ) + (mm.hole.free ? " free" : " held") : "-") +
          ", centre from " + mr.centreFrom + ", kept " + mr.kept + (mr.weak ? " weak" : "") + ", ratio " + F( mr.ratio, 1 ) +
          ((mm.ghost !== null && mm.ghost !== undefined) ? ", ghost " + (mm.ghost.matched ? "matched" : "as drawn") + " R " +
           F( mm.ghost.R0, 1 ) + " at (" + F( mm.ghost.cx, 1 ) + ", " + F( mm.ghost.cy, 1 ) + ")" : "");
}

/*
 * R39's lines (score-m11n.js) of the corrected crop corr about reflection o
 * (centre cx, cy; the crop x0, y0, w, h), R its radius, eps its hole, w0
 * the edge width, height its brightness: { outer: { ring, one-sided },
 * hole: { ... } } in %.
 */
function Lines( corr, o, R, eps, w0, height )
{
   const S = 16;
   const DR = 2;
   const ZH = 0.12*R;
   const NB = Math.floor( 2*ZH/DR );
   const nBins = 2*S*NB;
   const vals = [];
   for ( let k = 0; k < nBins; ++k )
      vals.push( [] );
   const usum = new Float64Array( nBins );
   const zones = [ R, eps*R ];
   const cx = o.cx - o.x0;
   const cy = o.cy - o.y0;
   for ( let j = 0; j < o.h; ++j )
      for ( let i = 0; i < o.w; ++i )
      {
         const dx = i - cx;
         const dy = j - cy;
         const r = Math.hypot( dx, dy );
         for ( let z = 0; z < 2; ++z )
         {
            const u = r - zones[z];
            if ( u < -ZH || u >= ZH )
               continue;
            const b = Math.floor( (u + ZH)/DR );
            if ( b >= NB )
               continue;
            let th = Math.atan2( dy, dx );
            if ( th < 0 )
               th += 2*Math.PI;
            const s = Math.min( S - 1, Math.floor( th/(2*Math.PI)*S ) );
            const k = (z*S + s)*NB + b;
            vals[k].push( corr[j*o.w + i] );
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
   for ( let g = 0; g < 2*S; ++g )
   {
      let n = 0;
      for ( let b = 0; b < NB; ++b )
         n += wgt[g*NB + b];
      if ( n < 0.7*NB )
         for ( let b = 0; b < NB; ++b )
            wgt[g*NB + b] = 0;
   }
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
   let full = true;
   for ( let s = 0; s < S; ++s )
      if ( !(wgt[s*NB + (NB >> 1)] > 0) )
         full = false;
   const Zone = z =>
   {
      let r2 = 0, e2 = 0, n = 0;
      for ( let b = 0; b + 1 < NB; b += 2 )
      {
         let m0 = 0, c1 = 0, s1 = 0, cn = 0, u0 = 0;
         for ( let s = 0; s < S; ++s )
         {
            let a = 0, an = 0;
            for ( let q = 0; q < 2; ++q )
            {
               const k = (z*S + s)*NB + b + q;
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
            const th = (s + 0.5)/S*2*Math.PI;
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
      return { ring: 100*Math.sqrt( r2/Math.max( 1, n ) )/height, "one-sided": full ? 100*Math.sqrt( e2/Math.max( 1, n ) )/height : NaN };
   };
   return { outer: Zone( 0 ), hole: Zone( 1 ) };
}

function Crop( data, W, o )
{
   const out = new Float32Array( o.w*o.h );
   for ( let j = 0; j < o.h; ++j )
      out.set( data.subarray( (o.y0 + j)*W + o.x0, (o.y0 + j)*W + o.x0 + o.w ), j*o.w );
   return out;
}

/*
 * score-m11m.js's outer line about a centre reflection g in image data
 * (the ring's rms over 16 sectors, within 2 edge widths), in % of UNIT.
 */
function CentreLine( data, W, H, g )
{
   const o = { cx: g.centre.x, cy: g.centre.y };
   const R = g.R0;
   const ZH = 0.12*R;
   o.x0 = Math.max( 0, Math.floor( o.cx - R - ZH ) );
   o.y0 = Math.max( 0, Math.floor( o.cy - R - ZH ) );
   o.w = Math.min( W, Math.ceil( o.cx + R + ZH ) + 1 ) - o.x0;
   o.h = Math.min( H, Math.ceil( o.cy + R + ZH ) + 1 ) - o.y0;
   // the ring alone, in % of UNIT (height UNIT gives %)
   return Lines( Crop( data, W, o ), o, R, (g.epsilon > 0) ? g.epsilon : 0.5, g.perChannel[0].edgeWidth, UNIT ).outer.ring;
}

// ----------------------------------------------------------------------------
// SII: the marks (rules 2) and the manual entry (rules 3)
// ----------------------------------------------------------------------------

const siiRows = [ "v1", "v2", "v3", "v4", "v5", "v6", "v7", "v8" ];
let sii = null;
let m = null;
if ( siiRows.some( Wanted ) )
{
   sii = ReadSII();
   m = Detect( C, sii, "SII, f/7.95", 7.95 );
}
const W = (sii !== null) ? sii.width : 0;
const H = (sii !== null) ? sii.height : 0;

let two = null;      // the marks (rules 2): { L, key, adjust, corr, centre }
if ( m !== null && (Wanted( "v6" ) || Wanted( "v7" ) || Wanted( "v8" )) )
{
   const a = Apply( m, MARKS );
   two = { L: a.L, src: a.src, key: LatticeKey( a.L ), adjust: a.adjust, seconds: a.seconds, corr: null, plan: null };
   // v6: its default correction and plan, while the result holds it
   if ( Wanted( "v6" ) )
   {
      two.corr = Corrected( m, a.adjust );
      two.plan = m.K.MLRPipelineRemovalPlan( m.result.sources, m.result.lattices, W, H, sii.channels.length,
                                             Object.assign( {}, m.options, { adjust: a.adjust } ) );
   }
   Log( "the marks (rules 2): " + F( a.seconds, 1 ) + " s; " + FitText( a.L ) );
}

const R10 = 1.10*SII_REF.disc;
let v2 = null;
if ( m !== null && siiRows.some( r => r !== "v7" && Wanted( r ) ) )
{
   v2 = Apply( m, ManualEntry( SII_STAR, SII_MARKS, R10, 0.44, null, true ) );
   Log( "manual, 10 % large, hole 44 %: " + F( v2.seconds, 1 ) + " s; " + FitText( v2.L ) + "; " + ManualText( v2.L ) );
   v2.key = LatticeKey( v2.L );
   v2.corr = Wanted( "v6" ) ? Corrected( m, v2.adjust ) : null;
}

if ( v2 !== null && Wanted( "v1" ) )
{
   const mm = v2.L.markedReport.manual;
   Row( "v1 Rings", "SII", JSON.stringify( mm.rings ) === "[1,1]" && mm.unsure === false,
        "rings " + JSON.stringify( mm.rings ) + ", unsure " + mm.unsure + ", size ratio " + F( mm.sizeRatio, 3 ) );
}

const V2Pass = L => Math.abs( Dk( L, SII_REF.K ) ) <= 0.002 && Math.abs( L.discRadius/SII_REF.disc - 1 ) <= 0.01 &&
                    Dc( L, SII_REF.centre ) <= 2 && VanesNear( L, SII_REF.vanes, 1 );
if ( v2 !== null && Wanted( "v2" ) )
   Row( "v2 The fit", "SII", V2Pass( v2.L ), FitText( v2.L ) + " [R42: -0.03 %, -0.7 %, 1.1 px]" );

if ( m !== null && Wanted( "v3" ) )
{
   const m0 = Detect( C, sii, "SII, no focal ratio typed", 0 );
   const a = Apply( m0, ManualEntry( SII_STAR, SII_MARKS, R10, 0.44, null, true ) );
   const dR = a.L.discRadius/SII_REF.disc - 1;
   Log( "  " + FitText( a.L ) + "; " + ManualText( a.L ) );
   const b = Apply( m0, ManualEntry( SII_STAR, SII_MARKS, R10, 0.44, null, true ), { manualSizes: false } );
   const dRb = b.L.discRadius/SII_REF.disc - 1;
   Log( "  manualSizes false: " + FitText( b.L ) );
   Row( "v3 No focal ratio", "SII", Math.abs( dR ) <= 0.01 && Math.abs( dRb ) > 0.04,
        "the run's f/" + F( m0.result.located.context.focalRatio, 2 ) + "; disc " + F( 100*dR, 2 ) + " % (focal ratio from " +
        a.L.markedReport.manual.focalFrom + ", f/" + F( a.L.markedReport.manual.focalRatio, 2 ) + "); manualSizes false " +
        F( 100*dRb, 2 ) + " % [R42: -0.2 to 0.0 %; +5.1 %]" );
}

if ( m !== null && Wanted( "v4" ) )
{
   const a = Apply( m, ManualEntry( SII_STAR, SII_MARKS, R10, 0.34, null, true ) );
   Row( "v4 The hole", "SII", Vanes( a.L ).length >= 2 && VanesNear( a.L, SII_REF.vanes, 1 ) && Math.abs( Dk( a.L, SII_REF.K ) ) <= 0.002,
        "drawn at 34 %: " + FitText( a.L ) + "; " + ManualText( a.L ) + " [R42 under +/-0.06: lost, -0.62 %]" );
}

if ( m !== null && v2 !== null && Wanted( "v5" ) )
{
   const a = Apply( m, ManualEntry( SII_STAR, SII_MARKS, R10, 0.44, null, false ) );
   Row( "v5 Vanes off", "SII", Vanes( a.L ).length === 0 && Math.abs( Dk( a.L, SII_REF.K ) ) <= 0.003 && a.seconds < v2.seconds,
        FitText( a.L ) + "; " + F( a.seconds, 1 ) + " s against " + F( v2.seconds, 1 ) + " s [R42: -0.13 %]" );
}

if ( m !== null && two !== null && two.corr !== null && v2 !== null && v2.corr !== null && Wanted( "v6" ) )
{
   // the five reflections of design 7.31 (score-m11n.js), about the marks' lattice
   const L = two.L;
   const R = L.discRadius;
   const g0 = C.MLRLatticeGeometry( L );
   const st = C.MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
   const ZONES = { "1,0": [ [ "outer", "ring" ], [ "hole", "one-sided" ] ], "0,-1": [ [ "outer", "one-sided" ], [ "hole", "one-sided" ] ],
                   "1,-1": [ [ "hole", "one-sided" ] ], "-1,0": [ [ "outer", "ring" ] ], "2,0": [ [ "outer", "ring" ] ] };
   // the brightness is read from the marks' own plan
   const corr2 = two.corr;
   const plan2b = two.plan;
   const sid = two.src.id;
   const item = Math.max( 0, plan2b.items.findIndex( it => it.lattice !== undefined && it.lattice.sourceId === sid ) );
   let worst = -Infinity;
   for ( const key of Object.keys( ZONES ) )
   {
      const [ mm, nn ] = key.split( "," ).map( Number );
      const p = C.MLROrderPosition( mm, nn, g0, st.a0, st.b0 );
      const cx = L.star.x + p.x;
      const cy = L.star.y + p.y;
      const half = Math.round( 1.25*R );
      const x0 = Math.max( 0, Math.round( cx ) - half );
      const y0 = Math.max( 0, Math.round( cy ) - half );
      const o = { cx, cy, x0, y0, w: Math.min( W, Math.round( cx ) + half ) - x0, h: Math.min( H, Math.round( cy ) + half ) - y0 };
      const Mb = C.MLRRenderLatticeLayer( plan2b, C.MLRNewTile( o.x0, o.y0, o.w, o.h, 1 ), { only: { kind: "disc", item, order: key } } )[0];
      const body = [];
      for ( let j = 0; j < o.h; j += 3 )
         for ( let i = 0; i < o.w; i += 3 )
         {
            const r = Math.hypot( i - (cx - x0), j - (cy - y0) )/R;
            if ( r > 0.8 && r < 0.9 )
               body.push( Mb[j*o.w + i] );
         }
      const height = Median( body );
      const a = Lines( Crop( corr2, W, o ), o, R, L.epsilon, L.edgeWidth, height );
      const b = Lines( Crop( v2.corr, W, o ), o, R, L.epsilon, L.edgeWidth, height );
      for ( const [ zone, kind ] of ZONES[key] )
      {
         const d = b[zone][kind] - a[zone][kind];
         if ( d === d )
            worst = Math.max( worst, d );
         Log( "  (" + key + ") " + zone + " " + kind + ": the marks " + F( a[zone][kind], 1 ) + " %, manual " + F( b[zone][kind], 1 ) + " %" );
      }
   }
   Row( "v6 The correction", "SII", worst <= 2, "the manual lattice's lines at most " + F( worst, 1 ) + " points above the marks'" );
}

if ( m !== null && two !== null && Wanted( "v7" ) && args.old !== "0" )
{
   const dir = CommitCore( "c01f138" );
   const C0 = Load( dir );
   const m0 = Detect( C0, sii, "SII at c01f138, f/7.95", 7.95 );
   const a = Apply( m0, MARKS );
   const same = LatticeKey( a.L ) === two.key;
   Row( "v7 Old entry", "SII", same, same ? "bit for bit with c01f138 (" + FitText( a.L ) + ")" :
                                           "differs: c01f138 " + FitText( a.L ) + "; now " + FitText( two.L ) );
}

if ( m !== null && two !== null && v2 !== null && Wanted( "v8" ) )
{
   // the marks' centre reflection (score-m11m.js's marked row) and its outer line
   Apply( m, MARKS );
   const src2 = m.result.sources.find( q => q.marked === true );
   const g2 = C.MLRCentreGhost( src2 );
   const before2 = (g2 !== null) ? CentreLine( sii.channels[0], W, H, g2 ) : NaN;
   const after2 = (g2 !== null) ? CentreLine( Corrected( m, two.adjust ), W, H, g2 ) : NaN;
   Log( "  the marks' centre reflection: " + ((g2 !== null) ? "R " + F( g2.R0, 1 ) + " at (" + F( g2.centre.x, 1 ) + ", " + F( g2.centre.y, 1 ) +
        "), " + g2.centreReflection + "; outer line " + F( before2, 1 ) + " % -> " + F( after2, 1 ) + " %" : "none") );
   // the ghost drawn at the fitted pattern's middle, 10 % large
   const Lc = v2.L.patternCentre;
   const Rg = 1.10*v2.L.discRadius;
   const ghost = { x: Lc.x, y: Lc.y, R: Rg, hole: 0.44*Rg };
   const a = Apply( m, ManualEntry( SII_STAR, SII_MARKS, R10, 0.44, ghost, true ) );
   const mg = a.L.markedReport.manual.ghost;
   const g = C.MLRCentreGhost( a.src );
   const drawn = (a.src.ghosts || []).find( q => q.drawnGhost === true ) || null;
   const gg = (drawn !== null) ? drawn : g;
   const removed = gg !== null && C.MLRAdjustGhostSelected( gg, a.adjust ) && gg.perChannel[0].amplitude > 0;
   const after = (gg !== null) ? CentreLine( Corrected( m, a.adjust ), W, H, (g2 !== null) ? g2 : gg ) : NaN;
   Log( "  " + FitText( a.L ) + "; " + ManualText( a.L ) + "; status: " + C.MLRCentreStatusText( a.src, a.adjust ) );
   // matched: to a measured ghost edge (D242), or in the ghost fit to the
   // centre reflection the marks measure (the pattern's own zero order:
   // within 2 % in radius and 0.02 radii in place; SII has no ghost edge)
   const dPlace = (gg !== null && g2 !== null) ? Math.hypot( gg.centre.x - g2.centre.x, gg.centre.y - g2.centre.y ) : NaN;
   const same = gg !== null && g2 !== null && gg.drawnGhost === true && gg.ownZero === true && Math.abs( gg.R0/g2.R0 - 1 ) <= 0.02 &&
                dPlace <= 0.02*g2.R0;
   Row( "v8 The ghost, SII", "SII", mg !== null && (mg.matched === true || same) && removed && after <= after2 + 2 && V2Pass( a.L ),
        "drawn R " + F( Rg, 1 ) + ": " + ((mg !== null) ? (mg.matched ? "matched to an edge, R " + F( mg.R0, 1 ) : "no edge matched") : "no ghost") +
        (same ? "; in the ghost fit the marks' own zero order" : "") + ((gg !== null) ? " (" + F( dPlace, 1 ) + " px from the marks')" : "") +
        "; the centre reflection " + ((gg !== null) ? (gg.drawnGhost ? "from the drawn ghost" : "own zero order") + " R " + F( gg.R0, 1 ) +
        ", " + gg.centreReflection + ", removed " + removed : "none") + "; outer line " + F( after, 1 ) + " % against the marks' " +
        F( after2, 1 ) + " %; lattice " + (V2Pass( a.L ) ? "within v2" : "outside v2") + " (" + (a.L.markedReport.centreFrom) + ")" );
}

// ----------------------------------------------------------------------------
// v9: the M42-field OIII master
// ----------------------------------------------------------------------------

/*
 * The star a click near the marks names: MLRMarksStar() on the dialog's
 * pool (score-m11h.js), then MLRPipelineMeasureStar() as the star click.
 */
function DialogStar( mo, marks )
{
   const r = mo.result;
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
   const context = { star: null, s: (lc.s > 0) ? lc.s : 0, pitchUm: lc.pitchUm, sRange: fo.sRange || null, rules: 2,
                     focalRatio: lc.focalRatio, obstruction: lc.obstruction, obstructionUnknown: lc.obstructionUnknown,
                     width: lc.width, height: lc.height, sensorCentre: lc.sensorCentre, tiltBound: lc.tiltBound };
   const pick = C.MLRMarksStar( marks.map( q => ( { x: q[0], y: q[1], ring: 0 } ) ), pool, { clicked: -1, selected: -1, context } );
   if ( pick.star === null )
      return null;
   const st = C.MLRPipelineMeasureStar( mo.s.channels, mo.s.width, mo.s.height, r, [ pick.star.x, pick.star.y ], mo.options );
   return [ st.x, st.y, st.by ];
}

if ( Wanted( "v9" ) )
{
   const s = ReadOIII();
   const mo = Detect( C, s, "OIII, f/7.95", 4850/610 );
   const star = DialogStar( mo, OIII_MARKS );
   Log( "  the star " + ((star !== null) ? "(" + F( star[0], 1 ) + ", " + F( star[1], 1 ) + ") " + star[2] : "none") );
   const Rr = 1.10*OIII_REF.K/(2*4850/610);
   const cases = [ [ "no ghost drawn", null ],
                   [ "the ghost at (1373, 2488) R 402", { x: OIII_REF.ghost[0], y: OIII_REF.ghost[1], R: OIII_REF.ghost[2], hole: 0 } ],
                   [ "the ghost 20 px off", { x: OIII_REF.ghost[0] + 20, y: OIII_REF.ghost[1], R: OIII_REF.ghost[2], hole: 0 } ] ];
   for ( const [ label, ghost ] of cases )
   {
      if ( star === null )
      {
         Row( "v9 The ghost, OIII", "OIII", false, "no star near the marks" );
         break;
      }
      const a = Apply( mo, ManualEntry( star, OIII_MARKS, Rr, 0.44, ghost, true ) );
      if ( a.L === null )
      {
         Row( "v9 The ghost, OIII: " + label, "OIII", (ghost === null || label.indexOf( "off" ) > 0) ? null : false, "no lattice" );
         continue;
      }
      const dK = Dk( a.L, OIII_REF.K );
      const dc = Dc( a.L, OIII_REF.centre );
      const plan = C.MLRPipelineRemovalPlan( mo.result.sources, mo.result.lattices, s.width, s.height, s.channels.length,
                                             Object.assign( {}, mo.options, { adjust: a.adjust } ) );
      const inPlan = (plan.ghosts || []).filter( q => q.sourceId === a.src.id && q.perChannel.some( p => p.amplitude > 0 ) );
      const drawnIn = inPlan.some( q => q.ghost.drawnGhost === true || Math.abs( q.ghost.R0/OIII_REF.ghost[2] - 1 ) <= 0.2 );
      const text = "K " + F( a.L.K, 1 ) + " (" + F( 100*dK, 2 ) + " %), centre (" + F( a.L.patternCentre.x, 1 ) + ", " +
                   F( a.L.patternCentre.y, 1 ) + ") " + F( dc, 1 ) + " px, disc " + F( a.L.discRadius, 1 ) + "; " + ManualText( a.L ) +
                   "; plan ghosts " + JSON.stringify( inPlan.map( q => +q.ghost.R0.toFixed( 1 ) ) ) + "; " + F( a.seconds, 1 ) + " s";
      if ( ghost === null || label.indexOf( "off" ) > 0 )
         Row( "v9 The ghost, OIII: " + label, "OIII", null, text );
      else
         Row( "v9 The ghost, OIII: " + label, "OIII", Math.abs( dK ) <= 0.015 && dc <= 15 && drawnIn, text +
              " [the measured ghost, scaled: -1.1 % of R31's]" );
   }
}

Log( "done in " + F( (Date.now() - T0)/1000, 0 ) + " s" );

// ----------------------------------------------------------------------------
// EOF score-m11r.js - Released 2026-12-05
