// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness (not shipped)
// ----------------------------------------------------------------------------
// score-m11f.js - Released 2026-12-02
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
 * The rows of design section 9.3 (m) (revision 8.14, milestone M11f: the
 * floor per reflection), on the OIII master only, with the built core.
 * Holds no data and no path: the sample and its cached M11d fit are read
 * through the local harness (tests/local/r29/, git-ignored, which holds the
 * private paths), and everything written goes to tests/local/output/
 * (git-ignored).
 *
 *    node tests/local/score-m11f.js [core=<dir>]
 *
 * The floor of every row is score-m11e.js's default: the "near" area (the
 * clean 256 px square of the evenest half nearest the median of the local
 * background under the footprint), Follow on, level -0.10.
 *
 * 1. Off: no value, against commit d2463f0 (M11e), bit for bit.
 * 2. One reflection: each first-order disc in the frame at +0.20 and
 *    -0.20: the farthest changed pixel from its footprint (its cells on the
 *    floor grid), its darkest 1 % and 5 % under the local background, its
 *    share left in at full resolution beside the info box's.
 * 3. An overlap: the first two discs whose footprints share cells, one at
 *    +0.30: the largest step of the smooth level between neighbouring cells
 *    of the overlap against both at 0, the range of v there; pixels above
 *    their original.
 * 4. Strips and the tile: three values; strips of 37, 64 and 128 rows
 *    against one strip; a 512 px tile through the composition with the map.
 * 5. Time: the full-size removal with and without values; the dialog's
 *    model at the overview after a value change, and the first value of a
 *    reflection.
 *
 * Writes tests/local/output/scores-m11f.txt and scores-m11f.json.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const v8 = require( "node:v8" );
const childProcess = require( "node:child_process" );

const ROOT = path.resolve( __dirname, "..", ".." );
const OUT = path.join( __dirname, "output" );
const R29 = path.join( __dirname, "r29" );
const CACHE = path.join( OUT, "r29", "step1", "cache" );
const R30OUT = path.join( OUT, "r30" );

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
   fs.writeFileSync( path.join( OUT, "scores-m11f.txt" ), lines.join( "\n" ) + "\n" );
}
const report = {};

// ----------------------------------------------------------------------------
// The cores
// ----------------------------------------------------------------------------

function CopyCore()
{
   if ( args.core )
      return path.resolve( args.core );
   const dir = path.join( R30OUT, "core-m11f" );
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

function CommitCore( rev )
{
   const dir = path.join( R30OUT, "core-" + rev );
   if ( fs.existsSync( path.join( dir, "tests", "local", "node-entry.js" ) ) )
      return dir;
   fs.mkdirSync( dir, { recursive: true } );
   const tar = path.join( dir, "snapshot.tar" );
   childProcess.execFileSync( "git", [ "-C", ROOT, "archive", "--format=tar", "-o", tar, rev, "src", "tools", "tests/local/node-entry.js",
                                       "tests/local/MLRLatency.js" ] );
   childProcess.execFileSync( "tar", [ "-xf", "snapshot.tar" ], { cwd: dir } );
   fs.rmSync( tar );
   return dir;
}

const LoadCoreAt = dir => require( path.join( dir, "tools", "pjsr-node.js" ) ).Load( path.join( dir, "tests", "local", "node-entry.js" ) ).context;
const core = CopyCore();
Log( "core " + path.relative( ROOT, core ) );
const C = LoadCoreAt( core );
const U = require( path.join( core, "tools", "pjsr-node.js" ) ).Load( path.join( core, "src", "ui", "MLRPreviewModel.js" ) ).context;
const S1 = require( path.join( R29, "r29-step1-common.js" ) );
const LoadFit = name => v8.deserialize( fs.readFileSync( path.join( CACHE, name + ".v8" ) ) );

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

function Quantiles( a, qs )
{
   const t = Float64Array.from( a ).sort();
   return qs.map( q => t[Math.min( t.length - 1, Math.floor( q*t.length ) )] );
}

function Robust( a )
{
   const m = C.MLRMedian( a );
   return { median: m, sigma: 1.4826*C.MLRMAD( a, m ) };
}

function SmoothOf( image, W, H )
{
   const g = C.MLRFloorNewGrid( W, H, 16 );
   return C.MLRFloorSmooth( C.MLRDisplayBlockMeans( image, W, H, 16 ), g.GW, g.GH );
}

function Time( fn )
{
   const t = process.hrtime.bigint();
   const r = fn();
   return { r, seconds: Number( process.hrtime.bigint() - t )/1e9 };
}

const P3 = x => (x >= 0 ? "+" : "") + x.toFixed( 3 );
const Pct = x => (100*x).toFixed( (Math.abs( 100*x ) < 10) ? 1 : 0 ) + " %";

// ----------------------------------------------------------------------------
// The sample, sigma and the "near" area (as score-m11e.js)
// ----------------------------------------------------------------------------

function Setup()
{
   const s = S1.ReadSample( "oiii" );
   const fit = LoadFit( "oiii-m11d" );
   const ref = (fit.reference >= 0) ? fit.reference : 0;
   const W = s.width;
   const H = s.height;
   const nc = s.channels.length;
   const v = s.channels[ref];
   const opts = { skyModels: fit.skyModels || null };
   const PlanOf = ( adjust, K ) => (K || C).MLRPipelineRemovalPlan( fit.sources, fit.lattices, W, H, nc,
                                    Object.assign( {}, fit.pipeline || {}, { adjust: (K || C).MLRNewAdjust( adjust ) } ) );
   const plan0 = PlanOf( {} );
   const base = C.MLRApplyRemoval( s.channels, W, H, plan0, Object.assign( { floor: null }, opts ) );
   const out0 = base.channels[ref];
   const sig = [];
   for ( let y0 = 0; y0 + 256 <= H; y0 += 256 )
      for ( let x0 = 0; x0 + 256 <= W; x0 += 256 )
      {
         const px = [];
         for ( let y = y0; y < y0 + 256; y += 4 )
            for ( let x = x0; x < x0 + 256; x += 4 )
               px.push( v[y*W + x] );
         sig.push( Robust( px ).sigma );
      }
   const SIG = Quantiles( sig, [ 0.25 ] )[0];
   const grid = C.MLRFloorNewGrid( W, H, 16 );
   C.MLRFloorGridMeans( grid, s.channels );
   C.MLRFloorGridLayers( grid, plan0 );
   C.MLRFloorGridAfter( grid, plan0, opts );
   const Bg = C.MLRFloorGridBackground( grid )[ref];
   const GW = grid.GW;
   const GH = grid.GH;
   const B = grid.B[ref];
   const A = grid.A[ref];
   const foot = new Uint8Array( GW*GH );
   const footCells = [];
   for ( let q = 0; q < GW*GH; ++q )
      if ( B[q] !== A[q] )
      {
         foot[q] = 1;
         footCells.push( q );
      }
   const AW = 16;
   const squares = [];
   const Sv = C.MLRFloorSmooth( B, GW, GH );
   for ( let j0 = 0; j0 + AW <= GH; j0 += AW )
      for ( let i0 = 0; i0 + AW <= GW; i0 += AW )
      {
         let ok = true;
         for ( let j = j0; j < j0 + AW && ok; ++j )
            for ( let i = i0; i < i0 + AW; ++i )
               if ( foot[j*GW + i] )
               {
                  ok = false;
                  break;
               }
         if ( !ok )
            continue;
         const area = [ 16*i0, 16*j0, 16*(i0 + AW), 16*(j0 + AW) ];
         const st = C.MLRFloorAreaStats( [ v ], W, H, area );
         const cells = [];
         for ( let j = j0; j < j0 + AW; ++j )
            for ( let i = i0; i < i0 + AW; ++i )
               cells.push( j*GW + i );
         const sA = st.channels[0].sigma;
         squares.push( { area, median: st.channels[0].median, even: Robust( cells.map( q => Sv[q] ) ).sigma/sA } );
      }
   squares.sort( ( p, q ) => p.even - q.even );
   const half = squares.slice( 0, Math.max( 1, squares.length >> 1 ) );
   const level = Quantiles( footCells.map( q => Bg[q] ), [ 0.5 ] )[0];
   const near = half.reduce( ( b, a ) => (Math.abs( a.median - level ) < Math.abs( b.median - level )) ? a : b, half[0] );
   Log( "oiii: " + W + " x " + H + " x " + nc + ", fit oiii-m11d; sigma " + SIG.toExponential( 3 ) + "; the near area " + near.area.join( "," ) +
        " (even " + near.even.toFixed( 3 ) + ")" );
   return { s, fit, ref, W, H, nc, opts, PlanOf, out0, SIG, Bg, GW, GH, foot, floor: { area: near.area } };
}

const X = Setup();
const Apply = ( plan, extra ) => C.MLRApplyRemoval( X.s.channels, X.W, X.H, plan, Object.assign( {}, X.opts, extra || {} ) );
const With = values =>
{
   const reflections = {};
   for ( const [ id, key, v ] of values )
   {
      reflections[id] = reflections[id] || {};
      reflections[id][key] = { floor: v };
   }
   return { floor: X.floor, reflections };
};

// ----------------------------------------------------------------------------
// 1. Off
// ----------------------------------------------------------------------------

{
   const O = LoadCoreAt( CommitCore( "d2463f0" ) );
   const a = Apply( X.PlanOf( { floor: X.floor } ) ).channels[X.ref];
   const b = O.MLRApplyRemoval( X.s.channels, X.W, X.H, X.PlanOf( { floor: X.floor }, O ), X.opts ).channels[X.ref];
   let differ = 0;
   for ( let q = 0; q < a.length; ++q )
      if ( !Object.is( a[q], b[q] ) )
         ++differ;
   report.off = differ;
   Log( "off: the default floor without a value: " + ((differ === 0) ? "bit for bit as d2463f0" : differ + " samples DIFFER from d2463f0") );
}

// ----------------------------------------------------------------------------
// 2. One reflection
// ----------------------------------------------------------------------------

const plan00 = X.PlanOf( { floor: X.floor } );
const item0 = plan00.items[0];
const sourceId = item0.lattice.sourceId;
const prefix = (item0.lattice.surface === 2) ? "2:" : "";
const prepared0 = C.MLRFloorPrepare( plan00, X.s.channels, X.W, X.H, plan00.adjust.floor, X.opts );
const grid0 = prepared0.grid;
const outF0 = Apply( plan00 ).channels[X.ref];
const S00 = SmoothOf( outF0, X.W, X.H );

/*
 * A disc's cells on the floor grid (its own term above 0) and its share
 * there, s = w/W as MLRFloorReflectionShare() takes it.
 */
function Cells( order )
{
   const r = C.MLRFloorFindReflection( plan00, sourceId, prefix + order );
   if ( r === null )
      return null;
   const own = C.MLRFloorOwn( plan00, grid0, r );
   if ( own.i1 < own.i0 )
      return null;
   const bw = own.i1 - own.i0 + 1;
   const L = grid0.layers.lattice[X.ref];
   const G = (grid0.layers.ghost !== null) ? grid0.layers.ghost[X.ref] : null;
   const aL = Math.max( 0, plan00.latticeAmount );
   const aG = Math.max( 0, plan00.ghostAmount );
   const share = new Map();
   for ( let j = own.j0; j <= own.j1; ++j )
      for ( let i = own.i0; i <= own.i1; ++i )
      {
         const w = own.w[X.ref][(j - own.j0)*bw + i - own.i0];
         if ( !(w > 0) )
            continue;
         const q = j*X.GW + i;
         const total = aL*L[q] + ((G !== null) ? aG*G[q] : 0);
         share.set( q, (total > 0) ? Math.min( 1, aL*w/total ) : 0 );
      }
   return { r, own, share };
}

/*
 * The cell distance (Chebyshev) of every cell to a set of cells.
 */
function CellDistance( cells )
{
   const n = X.GW*X.GH;
   const d = new Int32Array( n ).fill( 1 << 20 );
   let front = [];
   for ( const q of cells )
   {
      d[q] = 0;
      front.push( q );
   }
   for ( let k = 1; front.length > 0 && k < 64; ++k )
   {
      const next = [];
      for ( const q of front )
      {
         const i = q % X.GW;
         const j = (q - i)/X.GW;
         for ( let dj = -1; dj <= 1; ++dj )
            for ( let di = -1; di <= 1; ++di )
            {
               const ii = i + di;
               const jj = j + dj;
               if ( ii < 0 || jj < 0 || ii >= X.GW || jj >= X.GH )
                  continue;
               const p = jj*X.GW + ii;
               if ( d[p] > k )
               {
                  d[p] = k;
                  next.push( p );
               }
            }
      }
      front = next;
   }
   return d;
}

/*
 * The distance in px of a pixel to the nearest cell box of a set, searched
 * within 6 cells.
 */
function PixelDistance( x, y, set )
{
   const i = Math.floor( x/16 );
   const j = Math.floor( y/16 );
   let best = Infinity;
   for ( let jj = j - 6; jj <= j + 6; ++jj )
      for ( let ii = i - 6; ii <= i + 6; ++ii )
      {
         if ( ii < 0 || jj < 0 || ii >= X.GW || jj >= X.GH || !set.has( jj*X.GW + ii ) )
            continue;
         const dx = Math.max( 16*ii - x, 0, x - (16*ii + 15) );
         const dy = Math.max( 16*jj - y, 0, y - (16*jj + 15) );
         best = Math.min( best, Math.hypot( dx, dy ) );
      }
   return best;
}

const QS = [ 0.01, 0.05 ];
report.one = [];
const firsts = [ [ 1, 0 ], [ -1, 0 ], [ 0, 1 ], [ 0, -1 ] ];
for ( const [ m, n ] of firsts )
{
   const order = m + "," + n;
   const c = C.MLRInteriorDiscCentre( item0.star, item0.geometry, m, n );
   if ( !(c.x > 0 && c.x < X.W && c.y > 0 && c.y < X.H) )
      continue;
   const cl = Cells( order );
   if ( cl === null )
   {
      Log( "one reflection (" + order + "): not drawn" );
      continue;
   }
   const cells = [ ...cl.share.keys() ].filter( q => X.foot[q] );
   const set = new Set( cl.share.keys() );
   const dist = CellDistance( set );
   const tails0 = Quantiles( cells.map( q => S00[q] - X.Bg[q] ), QS );
   for ( const value of [ 0.2, -0.2 ] )
   {
      const plan = X.PlanOf( With( [ [ sourceId, prefix + order, value ] ] ) );
      const prep = C.MLRFloorPrepare( plan, X.s.channels, X.W, X.H, plan.adjust.floor, X.opts );
      const r = C.MLRFloorFindReflection( plan, sourceId, prefix + order );
      const infoShare = C.MLRFloorReflectionShare( prep.grid, prep.map, plan, r, C.MLRFloorOwn( plan, prep.grid, r ) );
      const o = Apply( plan ).channels[X.ref];
      let far = 0;
      let farthest = 0;
      let back = 0;
      let removed = 0;
      let back0 = 0;
      const I = X.s.channels[X.ref];
      for ( let q = 0; q < o.length; ++q )
      {
         const x = q % X.W;
         const y = (q - x)/X.W;
         const cq = Math.floor( y/16 )*X.GW + Math.floor( x/16 );
         const s = cl.share.get( cq );
         if ( s !== undefined && s > 0 )
         {
            back += (o[q] - X.out0[q])*s;
            back0 += (outF0[q] - X.out0[q])*s;
            removed += (I[q] - X.out0[q])*s;
         }
         if ( Object.is( o[q], outF0[q] ) || dist[cq] < 2 )
            continue;
         const d = PixelDistance( x, y, set );
         farthest = Math.max( farthest, d );
         if ( d > 32 )
            ++far;
      }
      const S1v = SmoothOf( o, X.W, X.H );
      const tails = Quantiles( cells.map( q => S1v[q] - X.Bg[q] ), QS );
      const row = { order, value, far, farthest, tail1: [ tails0[0]/X.SIG, tails[0]/X.SIG ], tail5: [ tails0[1]/X.SIG, tails[1]/X.SIG ],
                    leftIn: [ back0/removed, back/removed ], info: infoShare };
      report.one.push( row );
      Log( "one reflection (" + order + ") at " + P3( value ) + ": " + ((far === 0) ? "nothing changed beyond 32 px" : far + " pixels CHANGED beyond 32 px") +
           " (farthest " + (isFinite( farthest ) ? farthest.toFixed( 0 ) : "-") + " px from its cells); darkest 1 / 5 % " + P3( row.tail1[0] ) + " / " +
           P3( row.tail5[0] ) + " -> " + P3( row.tail1[1] ) + " / " + P3( row.tail5[1] ) + " sigma; its share left in " + Pct( row.leftIn[0] ) +
           " -> " + Pct( row.leftIn[1] ) + " (info box " + Pct( infoShare ) + ")" );
   }
}

// ----------------------------------------------------------------------------
// 3. An overlap
// ----------------------------------------------------------------------------

{
   const orders = [];
   for ( const cl of item0.classes )
      for ( const [ m, n ] of cl.orders )
         orders.push( m + "," + n );
   const all = orders.map( o => [ o, Cells( o ) ] ).filter( p => p[1] !== null );
   let pair = null;
   for ( let a = 0; a < all.length && pair === null; ++a )
      for ( let b = a + 1; b < all.length && pair === null; ++b )
      {
         const common = [ ...all[a][1].share.keys() ].filter( q => all[b][1].share.has( q ) && X.foot[q] &&
                                                                  all[a][1].share.get( q ) > 0.2 && all[b][1].share.get( q ) > 0.2 );
         if ( common.length >= 20 )
            pair = { a: all[a][0], b: all[b][0], common };
      }
   if ( pair === null )
   {
      report.overlap = null;
      Log( "overlap: no two discs of this fit share 20 cells with a share over 20 % each" );
   }
   else
   {
      const plan = X.PlanOf( With( [ [ sourceId, prefix + pair.a, 0.3 ] ] ) );
      const prep = C.MLRFloorPrepare( plan, X.s.channels, X.W, X.H, plan.adjust.floor, X.opts );
      const list = C.MLRFloorReflections( plan );
      const offs = C.MLRFloorOffsets( prep.grid, plan, list, list.map( r => C.MLRFloorOwn( plan, prep.grid, r ) ) )[X.ref];
      const o = Apply( plan ).channels[X.ref];
      const S1v = SmoothOf( o, X.W, X.H );
      const set = new Set( pair.common );
      const Step = S =>
      {
         let worst = 0;
         for ( const q of pair.common )
            for ( const p of [ q + 1, q + X.GW ] )
               if ( set.has( p ) )
                  worst = Math.max( worst, Math.abs( S[p] - S[q] ) );
         return worst/X.SIG;
      };
      let lo = Infinity;
      let hi = -Infinity;
      for ( const q of pair.common )
      {
         lo = Math.min( lo, offs[q] );
         hi = Math.max( hi, offs[q] );
      }
      let above = 0;
      const I = X.s.channels[X.ref];
      for ( let q = 0; q < o.length; ++q )
         if ( o[q] > I[q] && !(outF0[q] > I[q]) )
            ++above;
      report.overlap = { a: pair.a, b: pair.b, cells: pair.common.length, step: Step( S1v ), step0: Step( S00 ), vMin: lo, vMax: hi, above };
      Log( "overlap: (" + pair.a + ") at +0.30 and (" + pair.b + ") at 0, " + pair.common.length + " cells: the largest step of the smooth level " +
           P3( report.overlap.step ) + " sigma (both at 0: " + P3( report.overlap.step0 ) + "); v there " + lo.toFixed( 3 ) + " to " + hi.toFixed( 3 ) +
           "; " + above + " pixels above their original" );
   }
}

// ----------------------------------------------------------------------------
// 4. Strips and the tile, with three values
// ----------------------------------------------------------------------------

const three = With( [ [ sourceId, prefix + "1,0", 0.3 ], [ sourceId, prefix + "-1,0", -0.2 ], [ sourceId, prefix + "0,1", 0.1 ] ] );
{
   const plan = X.PlanOf( three );
   const one = Apply( plan, { stripRows: 4096 } ).channels[X.ref];
   let same = true;
   for ( const rows of [ 37, 64, 128 ] )
   {
      const r = Apply( plan, { stripRows: rows } ).channels[X.ref];
      for ( let q = 0; q < r.length && same; ++q )
         if ( !Object.is( r[q], one[q] ) )
            same = false;
   }
   const prepared = C.MLRFloorPrepare( plan, X.s.channels, X.W, X.H, plan.adjust.floor, X.opts );
   const c = C.MLRInteriorDiscCentre( item0.star, item0.geometry, 1, 0 );
   const tw = 512;
   const th = 512;
   const x0 = Math.max( 0, Math.min( X.W - tw, Math.round( c.x + 0.8*item0.geometry.R0 ) - 256 ) );
   const y0 = Math.max( 0, Math.min( X.H - th, Math.round( c.y ) - 256 ) );
   const tile = C.MLRNewTile( x0, y0, tw, th, 1 );
   const samples = X.s.channels.map( ch =>
   {
      const a = new Float32Array( tw*th );
      for ( let j = 0; j < th; ++j )
         a.set( ch.subarray( (y0 + j)*X.W + x0, (y0 + j)*X.W + x0 + tw ), j*tw );
      return a;
   } );
   const comp = C.MLRComposeCorrection( plan, samples, C.MLRCorrectionLayers( plan, tile ), tile, Object.assign( { floor: prepared.map }, X.opts ) );
   let tileSame = true;
   for ( let j = 0; j < th && tileSame; ++j )
      for ( let i = 0; i < tw; ++i )
         if ( !Object.is( comp.out[X.ref][j*tw + i], one[(y0 + j)*X.W + x0 + i] ) )
         {
            tileSame = false;
            break;
         }
   report.stripsTile = { strips: same, tile: tileSame, lines: prepared.report.lines };
   Log( "three values: strips of 37, 64, 128 rows and one strip: " + (same ? "bit for bit" : "DIFFER") + "; a 512 x 512 tile at 1:1: " +
        (tileSame ? "equal to Apply" : "DIFFERS from Apply") + "; the read-out: " + prepared.report.lines.join( " | " ) );
}

// ----------------------------------------------------------------------------
// 5. Time
// ----------------------------------------------------------------------------

{
   const best = fn => Math.min( Time( fn ).seconds, Time( fn ).seconds );
   const planF = X.PlanOf( { floor: X.floor } );
   const planV = X.PlanOf( three );
   const t0 = best( () => Apply( planF ) );
   const t1 = best( () => Apply( planV ) );
   const source = { channels: X.s.channels, width: X.W, height: X.H,
                    result: { sources: X.fit.sources, lattices: X.fit.lattices, located: { skyModels: X.fit.skyModels || null } },
                    pipeline: X.fit.pipeline || {} };
   const model = new U.MLRPreviewModel( source );
   const Render = adjust => Time( () =>
   {
      model.setAdjust( adjust );
      model.planes( model.overview, "After" );
   } ).seconds;
   Render( { floor: X.floor } );
   const rL = Math.min( Render( { floor: Object.assign( {}, X.floor, { offset: 0.1 } ) } ), Render( { floor: Object.assign( {}, X.floor, { offset: 0.2 } ) } ) );
   const rFirst = Render( With( [ [ sourceId, prefix + "1,0", 0.2 ] ] ) );
   const rV = Math.min( Render( With( [ [ sourceId, prefix + "1,0", 0.3 ] ] ) ), Render( With( [ [ sourceId, prefix + "1,0", 0.4 ] ] ) ) );
   report.time = { apply: t0, applyValues: t1, renderLevel: rL, renderFirst: rFirst, renderValue: rV, bO: model.bO };
   Log( "time (Node): full-size removal with the floor " + t0.toFixed( 2 ) + " s, with three values " + t1.toFixed( 2 ) + " s (+" + (t1 - t0).toFixed( 2 ) +
        " s); the dialog's settled render (overview 1:" + model.bO + ") after a level change " + rL.toFixed( 3 ) + " s, after a value change " +
        rV.toFixed( 3 ) + " s, the first value of a reflection " + rFirst.toFixed( 3 ) + " s" );
}

fs.writeFileSync( path.join( OUT, "scores-m11f.json" ), JSON.stringify( report, null, 1 ) );
Log( "done" );

// ----------------------------------------------------------------------------
// EOF score-m11f.js - Released 2026-12-02
