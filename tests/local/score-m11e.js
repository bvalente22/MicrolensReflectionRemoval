// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness (not shipped)
// ----------------------------------------------------------------------------
// score-m11e.js - Released 2026-12-02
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
 * The rows of design section 9.3 (l) (revision 8.13, milestone M11e: the
 * background floor), on the private samples, with the built core. Holds no
 * data and no path: the samples and their cached M11d fits are read through
 * the local harness (tests/local/r29/, git-ignored, which holds the private
 * paths), and everything written goes to tests/local/output/ (git-ignored).
 *
 *    node tests/local/score-m11e.js [off=0] [r27=0] [pictures=0] [core=<dir>]
 *
 * 1. The core: a copy of the working tree's src/ and tools/ in
 *    tests/local/output/r30/core-m11e/ (core=<dir> uses another copy).
 * 2. The OIII and IC2220 masters, each with its cached M11d fit
 *    ("<sample>-m11d" in tests/local/output/r29/step1/cache/): sigma (the
 *    pixel noise of clean sky, as R30), the kernel row, ordinary sky (every
 *    clean 256 px square of the evenest half as its own area), and the
 *    floor itself from three clean squares (dark, near and bright: the
 *    25th, 50th and 75th percentile of the local background under the
 *    footprint), Follow on and off, the level at -0.10 and at 0: the
 *    footprint's darkest 1 % and 5 % under the local background (R30's
 *    yardstick: the After's median over 64 px, then over 5 x 5 of those),
 *    the light left in (full resolution, and as the read-out reports it),
 *    the grain where lifted and outside the footprint, the bounds.
 * 3. OIII: one disc and a flat floor (each first order and diagonal, areas
 *    at the 25th percentile and the median of the background under it),
 *    strips and the tile, and the time (the full-size removal and a render
 *    of the dialog's model, with and without the floor).
 * 4. off=1: the six samples without a floor against commit 49d23b9 (its
 *    core from git archive), bit for bit.
 * 5. r27=1: IC2220's hole foot through R27's sky-free truth (the r29 copy of
 *    r27-08-truth.js) on scenes whose correction the floor eased.
 * 6. pictures=1: the OIII footprint without the floor, with a flat floor
 *    from the dark, near and bright areas at -0.10, and the near area at 0,
 *    in tests/local/output/r30/pictures/.
 *
 * Writes tests/local/output/scores-m11e.txt and scores-m11e.json.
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
   fs.writeFileSync( path.join( OUT, "scores-m11e.txt" ), lines.join( "\n" ) + "\n" );
}
const report = { samples: {}, off: null, r27: null };

// ----------------------------------------------------------------------------
// 1. The cores
// ----------------------------------------------------------------------------

function CopyCore()
{
   if ( args.core )
      return path.resolve( args.core );
   const dir = path.join( R30OUT, "core-m11e" );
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
 * A commit's core from git (src, tools, tests/local/node-entry.js), kept.
 */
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

/*
 * The smooth level of a channel on the floor's grid (16 px block means,
 * [ 1 2 1 ]/4 each way).
 */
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
// 2. A master
// ----------------------------------------------------------------------------

function Sample( sample )
{
   const s = S1.ReadSample( sample );
   const fit = LoadFit( sample + "-m11d" );
   const ref = (fit.reference >= 0) ? fit.reference : 0;
   const W = s.width;
   const H = s.height;
   const nc = s.channels.length;
   const v = s.channels[ref];
   const opts = { skyModels: fit.skyModels || null };
   const PlanOf = adjust => C.MLRPipelineRemovalPlan( fit.sources, fit.lattices, W, H, nc,
                                                      Object.assign( {}, fit.pipeline || {}, { adjust: C.MLRNewAdjust( adjust ) } ) );
   const plan0 = PlanOf( {} );
   const tb = Time( () => C.MLRApplyRemoval( s.channels, W, H, plan0, Object.assign( { keepModel: true, floor: null }, opts ) ) );
   const base = tb.r;
   const out0 = base.channels[ref];
   const Cm = base.model[ref];
   Log( sample + ": " + W + " x " + H + " x " + nc + ", fit " + sample + "-m11d; removal without a floor " + tb.seconds.toFixed( 2 ) + " s" );
   // sigma: 1.4826 MAD in 256 px squares, their lower quartile (R30)
   const sig = [];
   const nb = [];
   for ( let y0 = 0; y0 + 256 <= H; y0 += 256 )
      for ( let x0 = 0; x0 + 256 <= W; x0 += 256 )
      {
         const px = [];
         const d = [];
         for ( let y = y0; y < y0 + 256; y += 4 )
            for ( let x = x0; x < x0 + 256; x += 4 )
            {
               px.push( v[y*W + x] );
               d.push( v[y*W + x] - v[y*W + x + 1] );
            }
         const sg = Robust( px ).sigma;
         sig.push( sg );
         nb.push( Robust( d ).sigma/Math.SQRT2/sg );
      }
   const SIG = Quantiles( sig, [ 0.25 ] )[0];
   const P = x => P3( x/SIG );
   // the floor's grid without a floor: B, A, S and the local background
   const grid = C.MLRFloorNewGrid( W, H, 16 );
   C.MLRFloorGridMeans( grid, s.channels );
   C.MLRFloorGridLayers( grid, plan0 );
   C.MLRFloorGridAfter( grid, plan0, opts );
   const Bg = C.MLRFloorGridBackground( grid )[ref];
   const GW = grid.GW;
   const GH = grid.GH;
   const B = grid.B[ref];
   const A = grid.A[ref];
   const S0 = grid.S[ref];
   const foot = new Uint8Array( GW*GH );
   const footCells = [];
   for ( let q = 0; q < GW*GH; ++q )
      if ( B[q] !== A[q] )
      {
         foot[q] = 1;
         footCells.push( q );
      }
   const QS = [ 0.01, 0.05 ];
   const Tails = S => Quantiles( footCells.map( q => S[q] - Bg[q] ), QS );
   const tails0 = Tails( S0 );
   // the kernel row: the noise of S in clean squares (lag 4 cells), R30's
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
         const d = [];
         for ( let j = j0; j < j0 + AW; ++j )
            for ( let i = i0; i < i0 + AW; ++i )
            {
               cells.push( j*GW + i );
               if ( i + 4 < i0 + AW )
                  d.push( S0[j*GW + i] - S0[j*GW + i + 4] );
            }
         const sA = st.channels[0].sigma;
         squares.push( { area, i0, j0, median: st.channels[0].median, sigma: sA, stars: st.stars, cells,
                         even: Robust( cells.map( q => Sv[q] ) ).sigma/sA, noiseS: Robust( d ).sigma/Math.SQRT2 } );
      }
   squares.sort( ( p, q ) => p.even - q.even );
   const noiseS = Quantiles( squares.map( a => a.noiseS ), [ 0.25 ] )[0];
   Log( sample + ": sigma " + SIG.toExponential( 3 ) + " (neighbour differences/sqrt 2: " + C.MLRMedian( nb ).toFixed( 3 ) + "); " + squares.length +
        " clean squares of 256 px; the kernel: noise of S " + P( noiseS ) + " sigma, the footprint's darkest 1 / 5 % under the local background " +
        P( tails0[0] ) + " / " + P( tails0[1] ) + " sigma" );
   const out = { sigma: SIG, squares: squares.length, kernel: { noiseS: noiseS/SIG, tail1: tails0[0]/SIG, tail5: tails0[1]/SIG }, sky: {}, runs: [] };
   // ordinary sky: the evenest half, each square as its own area
   const half = squares.slice( 0, Math.max( 1, squares.length >> 1 ) );
   const BgAll = Bg;
   for ( const follow of [ 1, 0 ] )
      for ( const offset of [ -0.10, 0 ] )
      {
         const below = [];
         const rise = [];
         for ( const a of half )
         {
            const bgA = C.MLRMedian( a.cells.map( q => BgAll[q] ) );
            let n = 0;
            let sm = 0;
            for ( const q of a.cells )
            {
               const F = a.median + offset*a.sigma + (follow ? BgAll[q] - bgA : 0);
               if ( Sv[q] < F )
               {
                  ++n;
                  sm += F - Sv[q];
               }
            }
            below.push( n/a.cells.length );
            rise.push( sm/a.cells.length/SIG );
         }
         const row = { below: C.MLRMedian( below ), rise: C.MLRMedian( rise ) };
         out.sky[(follow ? "follow" : "flat") + offset.toFixed( 2 )] = row;
         Log( sample + ": ordinary sky (" + half.length + " evenest squares as their own areas), " + (follow ? "Follow" : "flat") + " at " +
              offset.toFixed( 2 ) + ": " + Pct( row.below ) + " of the cells under the floor, mean rise " + row.rise.toFixed( 4 ) + " sigma" );
      }
   out.uneven = squares.filter( a => a.even > 0.10 ).length/squares.length;
   Log( sample + ": the \"uneven\" check on " + Pct( out.uneven ) + " of the clean squares (scatter of S over 0.10 of the noise)" );
   // the areas: clean squares (evenest half) nearest the 25th, 50th and 75th
   // percentile of the local background under the footprint
   const levels = Quantiles( footCells.map( q => Bg[q] ), [ 0.25, 0.5, 0.75 ] );
   const Nearest = level => half.reduce( ( b, a ) => (Math.abs( a.median - level ) < Math.abs( b.median - level )) ? a : b, half[0] );
   const areas = { dark: Nearest( levels[0] ), near: Nearest( levels[1] ), bright: Nearest( levels[2] ) };
   // with Follow the floor is the area's median less its local background,
   // carried everywhere: that difference per area
   for ( const k in areas )
      areas[k].own = areas[k].median - C.MLRMedian( areas[k].cells.map( q => Bg[q] ) );
   Log( sample + ": the footprint's background at 25 / 50 / 75 %: " + levels.map( x => P( x - levels[1] ) ).join( " / " ) +
        " sigma about its median; areas: " + Object.keys( areas ).map( k => k + " " + P( areas[k].median - levels[1] ) + " sigma (" +
        areas[k].area.join( "," ) + ", even " + areas[k].even.toFixed( 3 ) + ", its median less its local background " + P( areas[k].own ) +
        ")" ).join( "; " ) );
   out.areas = Object.fromEntries( Object.entries( areas ).map( ( [ k, a ] ) => [ k, { level: (a.median - levels[1])/SIG, even: a.even,
                                                                                    own: a.own/SIG } ] ) );
   // the runs
   const I = v;
   const Measure = ( name, adjust ) =>
   {
      const plan = PlanOf( adjust );
      const t = Time( () => C.MLRApplyRemoval( s.channels, W, H, plan, opts ) );
      const r = t.r;
      const o = r.channels[ref];
      const S1v = SmoothOf( o, W, H );
      const tails = Tails( S1v );
      let back = 0;
      let removed = 0;
      let liftedPx = 0;
      let footPx = 0;
      let above = 0;
      let outside = 0;
      for ( let q = 0; q < o.length; ++q )
      {
         if ( Cm[q] > 0 )
         {
            ++footPx;
            back += o[q] - out0[q];
            removed += I[q] - out0[q];
            if ( o[q] > out0[q] )
               ++liftedPx;
         }
         else if ( !Object.is( o[q], out0[q] ) )
            ++outside;
         if ( o[q] > I[q] && !(out0[q] > I[q]) )
            ++above;
      }
      // grain: horizontal neighbours both lifted by 0.05 sigma or more, and
      // outside the footprint (every third pixel)
      const d0 = [];
      const d1 = [];
      const dOut = [];
      for ( let q = 1; q < o.length; q += 3 )
      {
         if ( (q % W) === 0 )
            continue;
         if ( o[q] - out0[q] >= 0.05*SIG && o[q - 1] - out0[q - 1] >= 0.05*SIG )
         {
            d0.push( out0[q] - out0[q - 1] );
            d1.push( o[q] - o[q - 1] );
         }
         else if ( Cm[q] === 0 && Cm[q - 1] === 0 && dOut.length < 2000000 )
            dOut.push( o[q] - o[q - 1] );
      }
      const G = a => (a.length > 100) ? Robust( a ).sigma/Math.SQRT2/SIG : NaN;
      const row = { name, tail1: tails[0]/SIG, tail5: tails[1]/SIG, leftIn: back/removed, reported: (r.floor !== null) ? r.floor.leftIn : NaN,
                    liftedShare: liftedPx/footPx, grainBefore: G( d0 ), grainAfter: G( d1 ), grainOutside: G( dOut ), pairs: d0.length,
                    above, outside, seconds: t.seconds, warnings: (r.floor !== null) ? r.floor.warnings.map( w => w.code ) : [],
                    lines: (r.floor !== null) ? r.floor.lines : [] };
      Log( sample + ": " + name + ": darkest 1 / 5 % " + P3( row.tail1 ) + " / " + P3( row.tail5 ) + " sigma (from " + P( tails0[0] ) + " / " +
           P( tails0[1] ) + "); left in " + Pct( row.leftIn ) + " (read-out " + Pct( row.reported ) + "); " + Pct( row.liftedShare ) +
           " of the footprint's pixels lifted; grain where lifted " + row.grainBefore.toFixed( 3 ) + " -> " + row.grainAfter.toFixed( 3 ) +
           " (" + row.pairs + " pairs), outside " + row.grainOutside.toFixed( 3 ) + "; above the original " + above + ", changed outside the footprint " +
           outside + "; " + t.seconds.toFixed( 2 ) + " s; warnings [" + row.warnings.join( ", " ) + "]" );
      out.runs.push( row );
      return { r, row, plan };
   };
   let proposed = null;
   for ( const key of [ "near", "dark", "bright" ] )
      for ( const follow of [ 1, 0 ] )
         for ( const offset of [ -0.10, 0 ] )
         {
            const m = Measure( key + " area, " + (follow ? "Follow" : "flat") + ", level " + offset.toFixed( 2 ),
                               { floor: { area: areas[key].area, offset, follow } } );
            const uneven = (m.r.floor !== null) ? m.r.floor.warnings.find( w => w.code === "uneven" ) : undefined;
            if ( key === "near" && follow === 1 && offset === -0.10 && uneven !== undefined )
               proposed = -Math.min( 1, Math.round( 100*2.5*uneven.scatter )/100 );
         }
   // the level the "uneven" warning proposes for the near area
   if ( proposed !== null )
      Measure( "near area, Follow, the level the warning proposes (" + proposed.toFixed( 2 ) + ")",
               { floor: { area: areas.near.area, offset: proposed, follow: 1 } } );
   return { s, fit, ref, W, H, nc, opts, PlanOf, base, out0, Cm, SIG, grid, Bg, foot, footCells, areas, half, squares, out, Measure, Tails, tails0 };
}

// ----------------------------------------------------------------------------
// 3. OIII: one disc and a flat floor; strips and the tile; time; pictures
// ----------------------------------------------------------------------------

function OneDisc( X )
{
   const item = X.base === null ? null : C.MLRPipelineRemovalPlan( X.fit.sources, X.fit.lattices, X.W, X.H, X.nc,
                                                                   Object.assign( {}, X.fit.pipeline || {}, { adjust: C.MLRNewAdjust( {} ) } ) ).items[0];
   const g = item.geometry;
   const GW = X.grid.GW;
   const GH = X.grid.GH;
   const Bout0 = C.MLRDisplayBlockMeans( X.out0, X.W, X.H, 16 );
   const BI = X.grid.B[X.ref];
   const rows = [];
   for ( const [ m, n ] of [ [ 1, 0 ], [ -1, 0 ], [ 0, 1 ], [ 0, -1 ], [ 1, 1 ], [ -1, -1 ], [ 1, -1 ], [ -1, 1 ] ] )
   {
      const c = C.MLRInteriorDiscCentre( item.star, g, m, n );
      if ( !(c.x > 0.3*g.R0 && c.x < X.W - 0.3*g.R0 && c.y > 0.3*g.R0 && c.y < X.H - 0.3*g.R0) )
         continue;
      const own = [];
      for ( let j = 0; j < GH; ++j )
         for ( let i = 0; i < GW; ++i )
         {
            const rr = Math.hypot( (i + 0.5)*16 - c.x, (j + 0.5)*16 - c.y );
            if ( rr > g.epsilon*g.R0 - 80 && rr < g.R0 + 80 && X.foot[j*GW + i] )
               own.push( j*GW + i );
         }
      if ( own.length < 200 )
         continue;
      const qb = Quantiles( own.map( q => X.Bg[q] ), [ 0.25, 0.5 ] );
      const before = Quantiles( own.map( q => X.grid.S[X.ref][q] - X.Bg[q] ), [ 0.05 ] )[0];
      const row = { disc: m + "," + n, before5: before/X.SIG, areas: [] };
      for ( const [ name, level ] of [ [ "25 %", qb[0] ], [ "50 %", qb[1] ] ] )
      {
         const a = X.half.reduce( ( b, s ) => (Math.abs( s.median - level ) < Math.abs( b.median - level )) ? s : b, X.half[0] );
         const plan = X.PlanOf( { floor: { area: a.area, offset: -0.10, follow: 0 } } );
         const r = C.MLRApplyRemoval( X.s.channels, X.W, X.H, plan, X.opts );
         const o = r.channels[X.ref];
         const Bo = C.MLRDisplayBlockMeans( o, X.W, X.H, 16 );
         const S1v = C.MLRFloorSmooth( Bo, GW, GH );
         const after = Quantiles( own.map( q => S1v[q] - X.Bg[q] ), [ 0.05 ] )[0];
         let backD = 0;
         let remD = 0;
         for ( const q of own )
         {
            backD += Bo[q] - Bout0[q];
            remD += BI[q] - Bout0[q];
         }
         let back = 0;
         let removed = 0;
         for ( let q = 0; q < o.length; ++q )
            if ( X.Cm[q] > 0 )
            {
               back += o[q] - X.out0[q];
               removed += X.s.channels[X.ref][q] - X.out0[q];
            }
         row.areas.push( { name, areaLevel: (a.median - level)/X.SIG, after5: after/X.SIG, leftInDisc: backD/remD, leftInPattern: back/removed,
                           reported: r.floor.leftIn, warned: r.floor.warnings.some( w => w.code === "high" ) } );
      }
      rows.push( row );
      Log( "oiii one disc (" + row.disc + "), flat at -0.10: darkest 5 % " + P3( row.before5 ) + " -> " +
           row.areas.map( a => a.name + " area " + P3( a.after5 ) + " sigma, left in " + Pct( a.leftInDisc ) + " of the disc, " + Pct( a.leftInPattern ) +
                          " of the pattern (read-out " + Pct( a.reported ) + (a.warned ? ", warned" : "") + ")" ).join( "; " ) );
   }
   return rows;
}

function StripsAndTile( X )
{
   const adjust = { floor: { area: X.areas.near.area } };
   const plan = X.PlanOf( adjust );
   const one = C.MLRApplyRemoval( X.s.channels, X.W, X.H, plan, Object.assign( { stripRows: 4096 }, X.opts ) ).channels[X.ref];
   let same = true;
   for ( const rows of [ 37, 64, 128 ] )
   {
      const r = C.MLRApplyRemoval( X.s.channels, X.W, X.H, plan, Object.assign( { stripRows: rows }, X.opts ) ).channels[X.ref];
      for ( let q = 0; q < r.length && same; ++q )
         if ( !Object.is( r[q], one[q] ) )
            same = false;
   }
   // a 1:1 tile through the composition with the map, at the first order
   const prepared = C.MLRFloorPrepare( plan, X.s.channels, X.W, X.H, plan.adjust.floor, X.opts );
   const item = plan.items[0];
   const c = C.MLRInteriorDiscCentre( item.star, item.geometry, 1, 0 );
   const tw = 512;
   const th = 512;
   const x0 = Math.max( 0, Math.min( X.W - tw, Math.round( c.x + 0.8*item.geometry.R0 ) - 256 ) );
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
   Log( "oiii strips of 37, 64, 128 rows and one strip: " + (same ? "bit for bit" : "DIFFER") + "; a 512 x 512 tile at 1:1 (" + comp.lifted +
        " samples lifted): " + (tileSame ? "equal to Apply" : "DIFFERS from Apply") );
   return { strips: same, tile: tileSame, tileLifted: comp.lifted };
}

function Timing( X )
{
   const plan0 = X.PlanOf( {} );
   const planF = X.PlanOf( { floor: { area: X.areas.near.area } } );
   const best = fn => Math.min( Time( fn ).seconds, Time( fn ).seconds );
   const t0 = best( () => C.MLRApplyRemoval( X.s.channels, X.W, X.H, plan0, Object.assign( { floor: null }, X.opts ) ) );
   const t1 = best( () => C.MLRApplyRemoval( X.s.channels, X.W, X.H, planF, X.opts ) );
   const tm = best( () => C.MLRFloorPrepare( planF, X.s.channels, X.W, X.H, planF.adjust.floor, X.opts ) );
   // the dialog's model: a settled render (the overview's After) after an
   // amount change, without and with the floor, and after a level change
   const source = { channels: X.s.channels, width: X.W, height: X.H,
                    result: { sources: X.fit.sources, lattices: X.fit.lattices, located: { skyModels: X.fit.skyModels || null } },
                    pipeline: X.fit.pipeline || {} };
   const model = new U.MLRPreviewModel( source );
   const Render = adjust => Time( () =>
   {
      model.setAdjust( adjust );
      model.planes( model.overview, "After" );
   } ).seconds;
   Render( { latticeAmount: 0.9 } );
   const rA0 = Math.min( Render( { latticeAmount: 0.8 } ), Render( { latticeAmount: 0.9 } ) );
   const area = X.areas.near.area;
   const rFirst = Render( { latticeAmount: 0.9, floor: { area } } );
   const rA1 = Math.min( Render( { latticeAmount: 0.8, floor: { area } } ), Render( { latticeAmount: 0.9, floor: { area } } ) );
   const rL = Math.min( Render( { latticeAmount: 0.9, floor: { area, offset: 0.1 } } ), Render( { latticeAmount: 0.9, floor: { area, offset: 0.2 } } ) );
   Log( "oiii time (Node): full-size removal " + t0.toFixed( 2 ) + " s, with the floor " + t1.toFixed( 2 ) + " s (+" + (t1 - t0).toFixed( 2 ) +
        " s; the map alone " + tm.toFixed( 3 ) + " s); the dialog's settled render (overview 1:" + model.bO + ") after an amount change " +
        rA0.toFixed( 3 ) + " s, with the floor " + rA1.toFixed( 3 ) + " s (+" + (rA1 - rA0).toFixed( 3 ) + " s), after a level change " + rL.toFixed( 3 ) +
        " s; the first render with the floor (its grid made) " + rFirst.toFixed( 3 ) + " s" );
   return { apply: t0, applyFloor: t1, map: tm, render: rA0, renderFloor: rA1, renderLevel: rL, renderFirst: rFirst, bO: model.bO };
}

/*
 * The footprint pictures: a crop about the (1,0) disc of each output, 8 px
 * blocks, flattened (less the local background of the After without a
 * floor, read bilinearly) and shown from 0.5 sigma below to 0.5 sigma above
 * it, the same for all, so that the dark rings show as dark arcs.
 */
function Pictures( X, list )
{
   const PNG = require( path.join( ROOT, "tools", "png-node.js" ) );
   const dir = path.join( R30OUT, "pictures" );
   fs.mkdirSync( dir, { recursive: true } );
   const item = X.PlanOf( {} ).items[0];
   const c = C.MLRInteriorDiscCentre( item.star, item.geometry, 1, 0 );
   const R0 = item.geometry.R0;
   const half = Math.round( 1.25*R0 );
   const x0 = Math.max( 0, Math.round( c.x ) - half );
   const y0 = Math.max( 0, Math.round( c.y ) - half );
   const x1 = Math.min( X.W, Math.round( c.x ) + half );
   const y1 = Math.min( X.H, Math.round( c.y ) + half );
   const f = 8;
   const w = Math.floor( (x1 - x0)/f );
   const h = Math.floor( (y1 - y0)/f );
   const bgMap = { g: 16, GW: X.grid.GW, GH: X.grid.GH, D: [ X.Bg ] };
   const files = [];
   for ( const [ name, image ] of list )
   {
      const px = new Uint8Array( w*h );
      for ( let j = 0; j < h; ++j )
         for ( let i = 0; i < w; ++i )
         {
            let sm = 0;
            for ( let y = y0 + j*f; y < y0 + (j + 1)*f; ++y )
               for ( let x = x0 + i*f; x < x0 + (i + 1)*f; ++x )
                  sm += image[y*X.W + x];
            const bg = C.MLRFloorLift( bgMap, 0, x0 + (i + 0.5)*f - 0.5, y0 + (j + 0.5)*f - 0.5 );
            const t = 0.5 + (sm/(f*f) - bg)/X.SIG;
            px[j*w + i] = Math.max( 0, Math.min( 255, Math.round( 255*t ) ) );
         }
      const file = path.join( dir, "m11e_oiii_" + name + ".png" );
      PNG.WritePNG( file, w, h, 1, px );
      files.push( path.basename( file ) );
   }
   Log( "pictures (tests/local/output/r30/pictures/): " + files.join( ", " ) );
}

// ----------------------------------------------------------------------------
// 4. Off: the six samples against commit 49d23b9
// ----------------------------------------------------------------------------

function Off()
{
   const O = LoadCoreAt( CommitCore( "49d23b9" ) );
   const rows = [];
   for ( const sample of [ "oiii", "ha", "ic2220", "sirius", "haSub", "oiiiSub" ] )
   {
      if ( !fs.existsSync( path.join( CACHE, sample + "-m11d.v8" ) ) )
      {
         Log( "off: " + sample + ": no cached M11d fit" );
         continue;
      }
      const s = S1.ReadSample( sample );
      const fit = LoadFit( sample + "-m11d" );
      const W = s.width;
      const H = s.height;
      const nc = s.channels.length;
      const Run = K => K.MLRApplyRemoval( s.channels, W, H, K.MLRPipelineRemovalPlan( fit.sources, fit.lattices, W, H, nc,
                                          Object.assign( {}, fit.pipeline || {}, { adjust: K.MLRNewAdjust( {} ) } ) ), { skyModels: fit.skyModels || null } );
      const a = Run( C );
      const b = Run( O );
      let differ = 0;
      for ( let c = 0; c < nc; ++c )
         for ( let q = 0; q < a.channels[c].length; ++q )
            if ( !Object.is( a.channels[c][q], b.channels[c][q] ) )
               ++differ;
      rows.push( { sample, differ, changed: a.changed } );
      Log( "off: " + sample + " (" + W + " x " + H + " x " + nc + "): " + ((differ === 0) ? "bit for bit as 49d23b9" : differ + " samples DIFFER") +
           " (" + a.changed + " changed)" );
   }
   return rows;
}

// ----------------------------------------------------------------------------
// 5. IC2220: R27's sky-free truth on the eased corrections
// ----------------------------------------------------------------------------

function R27( X )
{
   const base = v8.deserialize( fs.readFileSync( path.join( CACHE, "ic2220-m11c-scene-f8.v8" ) ) );
   const F = base.F;
   const tags = [];
   for ( const [ key, follow, offset ] of [ [ "near", 1, -0.10 ], [ "near", 0, -0.10 ], [ "near", 1, 0 ], [ "bright", 0, -0.10 ] ] )
   {
      const plan = X.PlanOf( { floor: { area: X.areas[key].area, offset, follow } } );
      const o = C.MLRApplyRemoval( X.s.channels, X.W, X.H, plan, X.opts ).channels[X.ref];
      const lift = new Float32Array( o.length );
      for ( let q = 0; q < o.length; ++q )
         lift[q] = o[q] - X.out0[q];
      const L8 = C.MLRDisplayBlockMeans( lift, X.W, X.H, F );
      const Cx = new Float32Array( base.C.length );
      for ( let q = 0; q < Cx.length; ++q )
         Cx[q] = base.C[q] - L8[q];
      const tag = "ic2220-m11e-" + key + (follow ? "-follow" : "-flat") + (offset === 0 ? "-0" : "");
      fs.writeFileSync( path.join( CACHE, tag + "-scene-f" + F + ".v8" ), v8.serialize( Object.assign( {}, base, { tag, C: Cx } ) ) );
      tags.push( tag );
   }
   const text = childProcess.execFileSync( process.execPath, [ path.join( R29, "r29-step1-truth.js" ), "ic2220-m11c" ].concat( tags, [ "save=m11e" ] ),
                                           { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 } );
   const keep = text.split( /\r?\n/ ).filter( l => /left by|radial profile|^\[\d+ s\]\s+(134|154|462|483|503) \(/.test( l ) );
   for ( const l of keep )
      Log( "r27: " + l.replace( /^\[\d+ s\]\s*/, "" ) );
   return keep;
}

// ----------------------------------------------------------------------------

const oiii = Sample( "oiii" );
report.samples.oiii = oiii.out;
report.samples.oiii.oneDisc = OneDisc( oiii );
report.samples.oiii.stripsTile = StripsAndTile( oiii );
report.samples.oiii.time = Timing( oiii );
if ( args.pictures === "1" )
{
   const list = [ [ "none", oiii.out0 ] ];
   for ( const key of [ "dark", "near", "bright" ] )
      list.push( [ key + "-flat", C.MLRApplyRemoval( oiii.s.channels, oiii.W, oiii.H, oiii.PlanOf( { floor: { area: oiii.areas[key].area, follow: 0 } } ),
                                                    oiii.opts ).channels[oiii.ref] ] );
   list.push( [ "near-flat-0", C.MLRApplyRemoval( oiii.s.channels, oiii.W, oiii.H, oiii.PlanOf( { floor: { area: oiii.areas.near.area, follow: 0, offset: 0 } } ),
                                                  oiii.opts ).channels[oiii.ref] ] );
   list.push( [ "near-follow", C.MLRApplyRemoval( oiii.s.channels, oiii.W, oiii.H, oiii.PlanOf( { floor: { area: oiii.areas.near.area } } ),
                                                  oiii.opts ).channels[oiii.ref] ] );
   Pictures( oiii, list );
}
const ic = Sample( "ic2220" );
report.samples.ic2220 = ic.out;
if ( args.r27 === "1" )
   report.r27 = R27( ic );
if ( args.off === "1" )
   report.off = Off();
fs.writeFileSync( path.join( OUT, "scores-m11e.json" ), JSON.stringify( report, null, 1 ) );
Log( "done" );

// ----------------------------------------------------------------------------
// EOF score-m11e.js - Released 2026-12-02
