// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness (not shipped)
// ----------------------------------------------------------------------------
// score-m11n.js - Released 2026-12-03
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
 * The rows of design section 9.3 (s) for milestone M11n (revision 8.20,
 * design 7.31: the edge controls per reflection), through the built core in
 * Node. Holds no data and no path: the uncropped SII master is read from
 * the folder named by the environment variable R35_DIR (. tests/local/r37/
 * r37-env.sh sets it). Everything written goes to tests/local/output/
 * (git-ignored).
 *
 *    node tests/local/score-m11n.js [core=<dir>] [png=0]
 *
 * The master is detected as the dialog does (f/7.95 typed) and the owner's
 * marks (rules 2) are applied. Each reflection of the marked pattern that
 * R39 fitted gets R39's values (design 7.31's table: Amount, Moved and the
 * four edge values) through the new fields of adjust.reflections:
 *
 *  1. alone: each reflection drawn again alone through
 *     MLRRenderLatticeLayer()'s "only" with its entry, against R39's own
 *     drawing of the same values (the alignment through the lattice's
 *     interior, the rim as a band of one edge width times the model): the
 *     leftover's lines within 2 points of R39's drawing.
 *  2. together: the five entries at once through MLRApplyRemoval(), as
 *     Apply writes them; before and after per reflection; the same with
 *     the values rounded to the controls' steps (the starting values for
 *     the owner).
 *  3. crops: the original, the default correction and the correction with
 *     the values, at a hard stretch, as PNG files in tests/local/output/
 *     m11n/.
 *
 * The lines (R39's measure): about the reflection's centre, 16 sectors and
 * 2 px rings within 0.12 R of each edge; each sector's median profile less
 * its straight line; over the rings within two edge widths of the edge,
 * "ring" is the rms of the all-round mean and "one-sided" the rms of the
 * first harmonic, in % of the reflection's brightness (the median of its
 * own model over 0.80 to 0.90 R).
 *
 * Writes tests/local/output/scores-m11n.txt and scores-m11n.json.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );

const ROOT = path.resolve( __dirname, "..", ".." );
const OUT = path.join( __dirname, "output" );
const M11N = path.join( OUT, "m11n" );
fs.mkdirSync( M11N, { recursive: true } );

const args = {};
for ( const a of process.argv.slice( 2 ) )
{
   const m = /^([A-Za-z0-9]+)=(.*)$/.exec( a );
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
   fs.writeFileSync( path.join( OUT, "scores-m11n.txt" ), lines.join( "\n" ) + "\n" );
}
const report = { rows: [] };
function Row( row, sample, pass, text )
{
   report.rows.push( { row, sample, pass, text } );
   Log( (pass === null ? "      " : pass ? "PASS  " : "FAIL  ") + row + " | " + sample + " | " + text );
   fs.writeFileSync( path.join( OUT, "scores-m11n.json" ), JSON.stringify( report, null, 1 ) );
}

// ----------------------------------------------------------------------------
// The core: the working tree's (a copy)
// ----------------------------------------------------------------------------

function CopyCore()
{
   if ( args.core )
      return path.resolve( args.core );
   const dir = path.join( M11N, "core-m11n" );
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
const MARKS = { marks: [ [ 3170, 2594, 0 ], [ 1452, 876, 0 ] ], star: [ 1530.5, 2565.5 ], starBy: "click", fit: null, rules: 2 };

/*
 * R39's values (design 7.31's table; R39's fit, its "CHOSEN" line): A the
 * amount less 1, X and Y Moved (px), RIM the rim, DS the outer edge (disc
 * radii), W the soft edge's variance (disc radii squared: soft = sqrt( W )),
 * HX and HY Hole moved (px). The cut discs (-1,0) and (2,0) got the lines
 * R39 named.
 */
const V = {
   "1,0": { A: 0.160, X: 8.99, Y: 3.05, RIM: 0.329, DS: 0.0114, W: 0.000365, HX: -1.22, HY: -6.73 },
   "0,-1": { A: 0.316, X: -2.43, Y: -6.54, RIM: -0.0187, DS: 0.00624, W: 0.00129, HX: 0.248, HY: -9.50 },
   "1,-1": { A: -0.431, X: 2.06, Y: 1.45, RIM: 0.0753, DS: 0.00268, W: 0.000404, HX: 2.70, HY: -18.5 },
   "-1,0": { A: -0.0757, X: -6.55, Y: 0.675, RIM: 0, DS: 0, W: 0.00179, HX: 0, HY: 0 },
   "2,0": { A: -0.845, X: -5.67, Y: -3.06, RIM: -0.0844, DS: 0, W: 0, HX: 0, HY: 0 }
};
// R39's leftovers (design 7.31): as corrected, and with all its values
const R39 = {
   "1,0": [ [ "outer", "ring", 26.4, 15.5 ], [ "hole", "one-sided", 37.4, 25.8 ] ],
   "0,-1": [ [ "outer", "one-sided", 56.2, 45.4 ], [ "hole", "one-sided", 67.3, 47.4 ] ],
   "1,-1": [ [ "hole", "one-sided", 118.7, 109.9 ] ],
   "-1,0": [ [ "outer", "ring", 23.7, 13.7 ] ],
   "2,0": [ [ "outer", "ring", 9.8, 6.1 ] ]
};

/*
 * An entry of adjust.reflections from R39's values; round: to the
 * controls' smallest steps (amount 0.01, moved 0.1 px, rim 0.05, outer
 * edge 0.1 %, soft 0.005, hole 0.5 px).
 */
function Entry( v, round )
{
   const Q = ( x, step ) => round ? Math.round( x/step )*step : x;
   const Held = ( x, lo, hi ) => Math.max( lo, Math.min( hi, x ) );
   const e = {
      amount: Held( +Q( 1 + v.A, 0.01 ).toFixed( 6 ), 0, 3 ),
      nudge: [ +Q( v.X, 0.1 ).toFixed( 6 ), +Q( v.Y, 0.1 ).toFixed( 6 ) ],
      rim: Held( +Q( v.RIM, 0.05 ).toFixed( 6 ), -1, 1 ),
      edge: Held( +Q( v.DS, 0.001 ).toFixed( 6 ), -0.05, 0.05 ),
      soft: Held( +Q( Math.sqrt( v.W ), 0.005 ).toFixed( 6 ), 0, 0.1 ),
      hole: [ +Q( v.HX, 0.5 ).toFixed( 6 ), +Q( v.HY, 0.5 ).toFixed( 6 ) ]
   };
   return e;
}

function EntryText( e )
{
   return "amount " + F( e.amount, 2 ) + ", moved (" + F( e.nudge[0], 1 ) + ", " + F( e.nudge[1], 1 ) + "), rim " + F( e.rim, 2 ) +
          ", outer edge " + F( 100*e.edge, 1 ) + " %, soft " + F( e.soft, 3 ) + ", hole moved (" + F( e.hole[0], 1 ) + ", " +
          F( e.hole[1], 1 ) + ")";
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

function PlanOf( s, focalRatio )
{
   const props = (s.image.properties || []).filter( p => typeof p.value === "string" || typeof p.value === "number" ||
                                                          typeof p.value === "boolean" );
   const history = [];
   for ( const p of props )
      if ( p.id === "PixInsight:ProcessingHistory" )
         for ( const id of C.MLRHistoryIdsFromXML( p.value ) )
            history.push( id );
   const plan = C.MLRPlanRun( {
      width: s.width, height: s.height, channelCount: s.channels.length, colour: s.channels.length > 1,
      keywords: s.image.keywords.map( k => ( { name: k.name, value: k.value, comment: k.comment } ) ),
      properties: props.map( p => ( { id: p.id, value: p.value } ) ), history }, {} );
   plan.pipeline.focalRatio = focalRatio;
   return plan;
}

function Median( a )
{
   if ( a.length === 0 )
      return NaN;
   const b = Float64Array.from( a ).sort();
   return (b.length & 1) ? b[b.length >> 1] : 0.5*(b[(b.length >> 1) - 1] + b[b.length >> 1]);
}

function Crop( data, W, o )
{
   const out = new Float32Array( o.w*o.h );
   for ( let j = 0; j < o.h; ++j )
      out.set( data.subarray( (o.y0 + j)*W + o.x0, (o.y0 + j)*W + o.x0 + o.w ), j*o.w );
   return out;
}

/*
 * R39's lines of the corrected crop corr about reflection o (centre cx, cy
 * in the crop's frame), R its radius, eps its hole, w0 the edge width,
 * height its brightness: { outer: { ring, oneSided }, hole: { ... } } in %.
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

/*
 * A hard stretch of a crop to 8 bits (lo and hi from the default
 * correction: its median less 3 sigma to its median plus 8 sigma), binned
 * by 2, as PNG.
 */
function WritePNG( file, data, w, h, lo, hi )
{
   const b = 2;
   const bw = Math.floor( w/b );
   const bh = Math.floor( h/b );
   const px = Buffer.alloc( 3*bw*bh );
   for ( let j = 0; j < bh; ++j )
      for ( let i = 0; i < bw; ++i )
      {
         let sum = 0;
         for ( let jj = 0; jj < b; ++jj )
            for ( let ii = 0; ii < b; ++ii )
               sum += data[(j*b + jj)*w + i*b + ii];
         let v = (sum/(b*b) - lo)/(hi - lo);
         v = Math.max( 0, Math.min( 1, (v === v) ? v : 0 ) );
         px[3*(j*bw + i)] = px[3*(j*bw + i) + 1] = px[3*(j*bw + i) + 2] = Math.round( 255*v );
      }
   PNG.WritePNG( file, bw, bh, 3, px );
}

// ----------------------------------------------------------------------------
// The master, detected and marked
// ----------------------------------------------------------------------------

/*
 * The 2027-01-01 battery: since D339 the detection finds the SII pattern by
 * itself, and the marks, whose star is given 8.6 px beside the one found,
 * would be fitted where it is taken out already. These rows are about the
 * marks: the later searches are off.
 */
const AS_MARKED = { edgeSearch: false, sizeTries: false };

const s = ReadSII();
const W = s.width;
const H = s.height;
const plan = PlanOf( s, 7.95 );
const maps = C.MLRBuildMaps( s.channels, W, H, plan.pipeline.factor );
const options = Object.assign( {}, plan.pipeline, AS_MARKED, { maps, outputs: NONE } );
let t = Date.now();
const result = C.MLRRunPipeline( s.channels, W, H, options );
C.MLRPipelineKeepBase( result );
Log( "SII " + W + " x " + H + ": detection " + F( (Date.now() - t)/1000, 0 ) + " s, " + result.lattices.length + " lattice(s) accepted" );
t = Date.now();
C.MLRPipelineApplyMarked( s.channels, W, H, result, C.MLRNewAdjust( { marked: [ MARKS ] } ), options );
const src = result.sources.find( q => q.marked === true );
const L = src.lattices[0];
const R = L.discRadius;
const sid = src.id;
Log( "marked " + F( (Date.now() - t)/1000, 0 ) + " s: source " + sid + ", K " + F( L.K, 1 ) + ", R " + F( R, 1 ) + ", eps " +
     F( L.epsilon, 4 ) + ", edge width " + F( L.edgeWidth, 2 ) + " px, interior " + ((L.interior !== undefined && L.interior !== null) ?
     Object.keys( L.interior ).join( "/" ) : "none") + ", hole edge width " + L.holeEdgeWidth );

function RemovalPlan( fields )
{
   return C.MLRPipelineRemovalPlan( result.sources, result.lattices, W, H, s.channels.length,
                                    Object.assign( {}, options, { adjust: C.MLRNewAdjust( fields ) } ) );
}

function Corrected( fields )
{
   return C.MLRApplyRemoval( s.channels, W, H, RemovalPlan( fields ), { skyModels: result.located.skyModels } ).channels[0];
}

// the reflections in view, their crops (1.25 R about each)
const g0 = C.MLRLatticeGeometry( L );
const st = C.MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
const orders = [];
for ( const key of Object.keys( V ) )
{
   const [ mm, nn ] = key.split( "," ).map( Number );
   const p = C.MLROrderPosition( mm, nn, g0, st.a0, st.b0 );
   const cx = L.star.x + p.x;
   const cy = L.star.y + p.y;
   const half = Math.round( 1.25*R );
   const x0 = Math.max( 0, Math.round( cx ) - half );
   const y0 = Math.max( 0, Math.round( cy ) - half );
   const x1 = Math.min( W, Math.round( cx ) + half );
   const y1 = Math.min( H, Math.round( cy ) + half );
   orders.push( { key, m: mm, n: nn, cx, cy, x0, y0, w: x1 - x0, h: y1 - y0 } );
}
const plan0 = RemovalPlan( {} );
const item = Math.max( 0, plan0.items.findIndex( it => it.lattice !== undefined && it.lattice.sourceId === sid ) );
function Only( p, o )
{
   return C.MLRRenderLatticeLayer( p, C.MLRNewTile( o.x0, o.y0, o.w, o.h, 1 ), { only: { kind: "disc", item, order: o.key } } )[0];
}

/*
 * R39's drawing of one reflection with values v (its r39-true.js, in the
 * same terms): the alignment through the lattice's interior with no
 * templates, the soft edge on the lattice's edge width, the rim a band of
 * one drawn edge width on the moved edge times the model.
 */
function R39Drawing( o, v )
{
   const wNew = Math.sqrt( L.edgeWidth*L.edgeWidth + v.W*R*R );
   const Lc = Object.assign( {}, L, { edgeWidth: wNew } );
   if ( v.DS !== 0 || v.HX !== 0 || v.HY !== 0 )
      Lc.interior = { align: { [o.key]: { tx: 0, ty: 0, outer: [ v.DS, 0, 0, 0, 0 ], hole: [ 0, v.HX/R, v.HY/R, 0, 0 ] } } };
   const entry = { amount: Math.max( 0, 1 + v.A ), nudge: [ v.X, v.Y ] };
   const adjust = C.MLRNewAdjust( { reflections: { [sid]: { [o.key]: entry } } } );
   const p = C.MLRRemovalPlan( [ Lc ], W, H, 1, { adjust, sources: [] } );
   const M = C.MLRRenderLatticeLayer( p, C.MLRNewTile( o.x0, o.y0, o.w, o.h, 1 ), { only: { kind: "disc", item: 0, order: o.key } } )[0];
   if ( v.RIM !== 0 )
   {
      const cx = o.cx + v.X - o.x0;
      const cy = o.cy + v.Y - o.y0;
      const Re = R*(1 + v.DS);
      for ( let j = 0; j < o.h; ++j )
         for ( let i = 0; i < o.w; ++i )
         {
            const u = (Math.hypot( i - cx, j - cy ) - Re)/wNew;
            if ( Math.abs( u ) < 4 )
               M[j*o.w + i] *= Math.max( 0, 1 + v.RIM*Math.exp( -0.5*u*u ) );
         }
   }
   return M;
}

// ----------------------------------------------------------------------------
// 1. Each reflection alone: the built render against R39's drawing
// ----------------------------------------------------------------------------

t = Date.now();
const corr0 = Corrected( {} );
Log( "the default correction " + F( (Date.now() - t)/1000, 1 ) + " s" );
const plan0Bare = C.MLRRemovalPlan( [ L ], W, H, 1, { adjust: C.MLRNewAdjust( {} ), sources: [] } );
const exact = {};
const rounded = {};
for ( const o of orders )
{
   exact[o.key] = Entry( V[o.key], false );
   rounded[o.key] = Entry( V[o.key], true );
}
const data = {};
for ( const o of orders )
{
   const c0 = Crop( corr0, W, o );
   const Mb = Only( plan0, o );
   // the reflection's brightness: its own model over 0.80 to 0.90 R
   const body = [];
   for ( let j = 0; j < o.h; j += 3 )
      for ( let i = 0; i < o.w; i += 3 )
      {
         const r = Math.hypot( i - (o.cx - o.x0), j - (o.cy - o.y0) )/R;
         if ( r > 0.8 && r < 0.9 )
            body.push( Mb[j*o.w + i] );
      }
   const height = Median( body );
   // R39's drawing (as its saved model: the bare lattice) and the built render alone
   const MbBare = C.MLRRenderLatticeLayer( plan0Bare, C.MLRNewTile( o.x0, o.y0, o.w, o.h, 1 ),
                                           { only: { kind: "disc", item: 0, order: o.key } } )[0];
   const Mr = R39Drawing( o, V[o.key] );
   const Mn = Only( RemovalPlan( { reflections: { [sid]: { [o.key]: exact[o.key] } } } ), o );
   let same = 0;
   for ( let q = 0; q < Mb.length; ++q )
      same = Math.max( same, Math.abs( Mb[q] - MbBare[q] ) );
   const corrR = c0.map( ( c, q ) => c - (Mr[q] - MbBare[q]) );
   const corrN = c0.map( ( c, q ) => c - (Mn[q] - Mb[q]) );
   const Lw = ( corr ) => Lines( corr, o, R, L.epsilon, L.edgeWidth, height );
   data[o.key] = { o, c0, height, before: Lw( c0 ), r39: Lw( corrR ), built: Lw( corrN ) };
   const d = data[o.key];
   Log( "(" + o.key + "): brightness " + height.toExponential( 3 ) + "; the pipeline's model and the bare lattice's differ by " +
        same.toExponential( 2 ) + "; values " + EntryText( exact[o.key] ) );
   for ( const [ zone, kind, was, wanted ] of R39[o.key] )
   {
      const b = d.before[zone][kind];
      const r = d.r39[zone][kind];
      const n = d.built[zone][kind];
      Row( "alone: (" + o.key + ") " + zone + " " + kind, "SII", Math.abs( n - r ) <= 2,
           "as corrected " + F( b, 1 ) + " %, R39's drawing " + F( r, 1 ) + " %, built " + F( n, 1 ) + " % (R39 measured " + F( was, 1 ) +
           " -> " + F( wanted, 1 ) + ")" );
   }
}

// ----------------------------------------------------------------------------
// 2. Together through Apply, exact and rounded to the controls' steps
// ----------------------------------------------------------------------------

t = Date.now();
const corrE = Corrected( { reflections: { [sid]: exact } } );
const corrQ = Corrected( { reflections: { [sid]: rounded } } );
Log( "two corrections with the values " + F( (Date.now() - t)/1000, 1 ) + " s" );
for ( const o of orders )
{
   const d = data[o.key];
   const e = Lines( Crop( corrE, W, o ), o, R, L.epsilon, L.edgeWidth, d.height );
   const q = Lines( Crop( corrQ, W, o ), o, R, L.epsilon, L.edgeWidth, d.height );
   // design 9.3 (s), row 5: on (1,0) the outer ring at most 18 %, the hole's one-sided part at most 30 %
   const most = { "1,0": { "outer ring": 18, "hole one-sided": 30 } };
   for ( const [ zone, kind ] of R39[o.key] )
   {
      const cap = (most[o.key] !== undefined) ? most[o.key][zone + " " + kind] : undefined;
      Row( "together: (" + o.key + ") " + zone + " " + kind, "SII",
           (cap !== undefined) ? e[zone][kind] <= cap : e[zone][kind] < d.before[zone][kind],
           F( d.before[zone][kind], 1 ) + " % -> " + F( e[zone][kind], 1 ) + " % (rounded values: " + F( q[zone][kind], 1 ) + " %)" +
           ((cap !== undefined) ? ", at most " + cap + " %" : "") );
   }
   Log( "(" + o.key + ") every line, as corrected -> with the values: outer ring " + F( d.before.outer.ring, 1 ) + " -> " +
        F( e.outer.ring, 1 ) + ", outer one-sided " + F( d.before.outer["one-sided"], 1 ) + " -> " + F( e.outer["one-sided"], 1 ) +
        ", hole ring " + F( d.before.hole.ring, 1 ) + " -> " + F( e.hole.ring, 1 ) + ", hole one-sided " +
        F( d.before.hole["one-sided"], 1 ) + " -> " + F( e.hole["one-sided"], 1 ) );
   Log( "(" + o.key + ") starting values for the dialog: " + EntryText( rounded[o.key] ) );
   // 3. the crops
   if ( args.png !== "0" )
   {
      const c0 = d.c0;
      const sample = [];
      for ( let k = 0; k < c0.length; k += 7 )
         sample.push( c0[k] );
      const med = Median( sample );
      const mad = 1.4826*Median( sample.map( v => Math.abs( v - med ) ) );
      const lo = med - 3*mad;
      const hi = med + 8*mad;
      const name = o.key.replace( ",", "_" );
      WritePNG( path.join( M11N, name + "-original.png" ), Crop( s.channels[0], W, o ), o.w, o.h, lo, hi );
      WritePNG( path.join( M11N, name + "-before.png" ), c0, o.w, o.h, lo, hi );
      WritePNG( path.join( M11N, name + "-after.png" ), Crop( corrE, W, o ), o.w, o.h, lo, hi );
      WritePNG( path.join( M11N, name + "-after-rounded.png" ), Crop( corrQ, W, o ), o.w, o.h, lo, hi );
   }
}

// the star's area (the centre reflection, 1.35 R about the pattern's middle): the image and the correction with the values
if ( args.png !== "0" )
{
   const half = Math.round( 1.35*R );
   const cx = L.patternCentre.x;
   const cy = L.patternCentre.y;
   const x0 = Math.max( 0, Math.round( cx ) - half );
   const y0 = Math.max( 0, Math.round( cy ) - half );
   const o = { x0, y0, w: Math.min( W, Math.round( cx ) + half ) - x0, h: Math.min( H, Math.round( cy ) + half ) - y0 };
   const c0 = Crop( corr0, W, o );
   const sample = [];
   for ( let k = 0; k < c0.length; k += 7 )
      sample.push( c0[k] );
   const med = Median( sample );
   const mad = 1.4826*Median( sample.map( v => Math.abs( v - med ) ) );
   WritePNG( path.join( M11N, "star-original.png" ), Crop( s.channels[0], W, o ), o.w, o.h, med - 3*mad, med + 8*mad );
   WritePNG( path.join( M11N, "star-after.png" ), Crop( corrE, W, o ), o.w, o.h, med - 3*mad, med + 8*mad );
   Log( "crops written to tests/local/output/m11n/ (each reflection: original, before, after, after-rounded; the star's area)" );
}

Log( "done in " + F( (Date.now() - T0)/1000, 0 ) + " s" );

// ----------------------------------------------------------------------------
// EOF score-m11n.js - Released 2026-12-03
