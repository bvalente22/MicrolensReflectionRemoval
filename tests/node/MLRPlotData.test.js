// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRPlotData.test.js - Released 2026-12-01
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
 * The series of the plots window (milestone M11b; design 7.23 "Plots", D79;
 * the rows plotScan and plotProfile of design 9.1).
 *
 * The search curve on obstructedVanes through the pipeline (scale 16) and on
 * a curve made by hand; the reflection profile on frames drawn by the
 * renderer with the true lattice (a second source's lattice over the first
 * ring, a halo the result does not know, a sky gradient, noise), on
 * obstructedVanes with its true lattice (scale 2, maps factor 4), and its
 * time on the maps of a 61 MP frame (factor 8).
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const D = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPlotData.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;

// ----------------------------------------------------------------------------
// Fixtures
// ----------------------------------------------------------------------------

/*
 * A deterministic normal deviate generator.
 */
function Normal( seed )
{
   let s = seed;
   const U = () =>
   {
      s = (s*1103515245 + 12345) % 2147483648;
      return (s + 0.5)/2147483648;
   };
   return () => Math.sqrt( -2*Math.log( U() ) )*Math.cos( 2*Math.PI*U() );
}

const FW = 3600;
const FH = 2800;
const F = 4;
const GW = FW/F;
const GH = FH/F;

/*
 * The first lattice: source S1 in the middle, discs of 300 px with a hole of
 * 0.3, first orders only (classes (1,0) and (1,1)), first ring at 810 px.
 */
function Lattice1( extra )
{
   return Object.assign( { id: "L1", sourceId: "S1", K: 5000, s: 0.16, discRadius: 300, epsilon: 0.3, phi: 0.1, maxOrder: 1,
                           gradient: 0, edgeWidth: 4, star: { x: 1800, y: 1400, rCore: 0 }, patternCentre: { x: 1800, y: 1400 },
                           accepted: true, enabled: true,
                           perChannel: [ { channel: 0, amplitudes: Float64Array.from( [ 0.004, 0.003 ] ), accepted: true } ] },
                         extra || {} );
}

/*
 * A second source's lattice whose (0,1) disc lies over the outer part of the
 * first lattice's (1,0) disc.
 */
function Lattice2()
{
   return { id: "L1", sourceId: "S2", K: 3000, s: 0.16, discRadius: 150, epsilon: 0, phi: 0, maxOrder: 1, gradient: 0,
            edgeWidth: 4, star: { x: 2560, y: 1000, rCore: 0 }, patternCentre: { x: 2560, y: 1000 }, accepted: true, enabled: true,
            perChannel: [ { channel: 0, amplitudes: Float64Array.from( [ 0.003, 0 ] ), accepted: true } ] };
}

const SKY = { coefficients: [ 0.01, 0.0018, -0.0006, 0, 0, 0 ], xc: (FW - 1)/2, yc: (FH - 1)/2, scale: Math.max( FW, FH )/2 };

/*
 * Maps (factor 4) of a frame drawn by the renderer: the lattices, the sky of
 * SKY, a halo about S1 that the result does not hold (o.halo, default
 * 0.02 exp( -r/500 )), noise 0.0004 per cell. The result holds the lattices
 * of o.known (default all) and the sky model.
 */
function Scene( o )
{
   const lattices = o.lattices;
   const tile = P.MLRNewTile( 0, 0, GW, GH, F );
   const plan = P.MLRRemovalPlan( lattices, FW, FH, 1, {} );
   const layer = P.MLRRenderLatticeLayer( plan, tile )[0];
   const N = Normal( o.seed || 11 );
   const halo = (o.halo !== undefined) ? o.halo : 0.02;
   const img = new Float32Array( GW*GH );
   for ( let j = 0; j < GH; ++j )
      for ( let i = 0; i < GW; ++i )
      {
         const x = P.MLRTileCentre( 0, i, F );
         const y = P.MLRTileCentre( 0, j, F );
         const q = j*GW + i;
         img[q] = P.MLRSkyModelValue( SKY, x, y ) + halo*Math.exp( -Math.hypot( x - 1800, y - 1400 )/500 ) + layer[q] + 0.0004*N();
         if ( o.fill !== undefined && x < o.fill )
            img[q] = 0;
      }
   const maps = { factor: F, width: GW, height: GH, fullWidth: FW, fullHeight: FH, mean: [ img ], suppressed: [ img ] };
   const known = (o.known !== undefined) ? o.known : lattices;
   const sources = [];
   for ( const L of known )
      if ( !sources.some( s => s.id === L.sourceId ) )
         sources.push( { id: L.sourceId, x: L.star.x, y: L.star.y, rCore: L.star.rCore, lattices: [ L ], ghosts: [], halo: null } );
   return { maps, result: { sources, lattices: known, located: { skyModels: [ SKY ] }, imageFlags: o.flags || null } };
}

let s_scene = null;

function TwoSources()
{
   if ( s_scene === null )
   {
      const L1 = Lattice1();
      const L2 = Lattice2();
      s_scene = Object.assign( Scene( { lattices: [ L1, L2 ] } ), { L1, L2 } );
   }
   return s_scene;
}

/*
 * The bins of a profile from lo to hi radii holding at least min cells.
 */
function Bins( p, lo, hi, min )
{
   const out = [];
   for ( let b = 0; b < p.rho.length; ++b )
      if ( p.rho[b] >= lo && p.rho[b] <= hi && p.count[b] >= (min || 1) )
         out.push( b );
   return out;
}

function Worst( p, series, bins )
{
   return bins.reduce( ( m, b ) => Math.max( m, Math.abs( p[series][b]/p.unit ) ), 0 );
}

function Mean( p, series, bins )
{
   return bins.reduce( ( s, b ) => s + p[series][b]/p.unit, 0 )/bins.length;
}

const s_runs = {};

/*
 * obstructedVanes at scale 16 through the pipeline (as MLRHeartbeat.test.js
 * runs it): an accepted lattice found by the search.
 */
function Obstructed()
{
   if ( s_runs.obstructed === undefined )
   {
      const scene = S.MLRSyntheticScene( S.MLRSyntheticSceneSpec( "obstructedVanes", { scale: 16 } ) );
      const f = scene.scale;
      const options = { lengthScale: f, factor: 2, pitchUm: 3.76, focalRatio: scene.truth.instrument.focalRatio,
                        obstruction: scene.truth.instrument.obstruction, sImgUm: 7.52*f, s: 0.65628/3.76,
                        vanes: { anglesDeg: [ 40.0, 129.5 ] }, outputs: { corrected: false, mask: null, grid: false } };
      s_runs.obstructed = { scene, result: P.MLRRunPipeline( scene.composite, scene.width, scene.height, options ) };
   }
   return s_runs.obstructed;
}

// ----------------------------------------------------------------------------
// Words and axes
// ----------------------------------------------------------------------------

Test( "class labels in plain words with their ids; the choices of a lattice, those not removed marked; seed names", () =>
{
   assert.equal( D.MLRPlotClassLabel( "1,0" ), "First ring (1,0)" );
   assert.equal( D.MLRPlotClassLabel( "1,1" ), "Diagonals (1,1)" );
   assert.equal( D.MLRPlotClassLabel( "2,0" ), "Second ring (2,0)" );
   assert.equal( D.MLRPlotClassLabel( "2,1" ), "Second ring, off the axes (2,1)" );
   assert.equal( D.MLRPlotClassLabel( "2,2" ), "Second diagonals (2,2)" );
   assert.equal( D.MLRPlotClassLabel( "3,2" ), "Third ring, off the axes (3,2)" );
   const L = Lattice1( { maxOrder: 2, perChannel: [ { channel: 0, amplitudes: Float64Array.from( [ 1, 1, 0, 1, 1 ] ), accepted: true } ] } );
   const cs = D.MLRPlotClassChoices( L, 0 );
   assert.deepEqual( Array.from( cs, c => c.key ), [ "1,0", "1,1", "2,0", "2,1", "2,2" ] );
   assert.deepEqual( Array.from( cs, c => c.removed ), [ true, true, false, true, true ] );
   assert.equal( cs[2].label, "Second ring (2,0), not removed" );
   assert.ok( D.MLRPlotClassChoices( Object.assign( {}, L, { accepted: false } ), 0 ).every( c => !c.removed ), "a lattice not accepted" );
   assert.deepEqual( Array.from( D.MLRPlotClassChoices( null, 0 ) ), [] );
   assert.equal( D.MLRPlotSeedName( "ghostEdge 338.0" ), "ghost edge 338 px" );
   assert.equal( D.MLRPlotSeedName( "zeroOrder 400.4" ), "ghost disc 400 px" );
   assert.equal( D.MLRPlotSeedName( "firstPass" ), "first pass" );
   assert.equal( D.MLRPlotSeedName( "marks" ), "your marks" );
   assert.equal( D.MLRPlotSeedName( "something new" ), "something new" );
} );

Test( "MLRPlotTicks: round steps (1, 2, 2.5, 5 x 10^n) inside the range, decimals that show the step", () =>
{
   const t = D.MLRPlotTicks( 0, 1.6, 8 );
   assert.equal( t.step, 0.2 );
   assert.equal( t.decimals, 1 );
   assert.equal( t.values.length, 9 );
   Near( t.values[8], 1.6, 1e-12 );
   const u = D.MLRPlotTicks( 49.9, 828.6, 7 );
   assert.equal( u.step, 200 );
   assert.deepEqual( Array.from( u.values ), [ 200, 400, 600, 800 ] );
   const v = D.MLRPlotTicks( -5.7, 7.7, 6 );
   assert.equal( v.step, 2.5 );
   assert.equal( v.decimals, 1 );
   assert.ok( v.values.includes( 0 ), "0 is a tick" );
   assert.equal( D.MLRPlotTickText( 0.30000000000000004, 1 ), "0.3" );
   assert.equal( D.MLRPlotTicks( 1, 1, 5 ).values.length, 1, "an empty range" );
} );

// ----------------------------------------------------------------------------
// The search curve
// ----------------------------------------------------------------------------

/*
 * A lattice with a search curve made by hand: K from 100 px in 1 % steps,
 * a wiggle and a sharp peak at index 100.
 */
function HandScan( extra )
{
   const kValues = [];
   const curve = [];
   for ( let a = 0; a <= 200; ++a )
   {
      kValues.push( 100*Math.pow( 1.01, a ) );
      curve.push( 0.01*Math.sin( a/7 ) + 0.002*Math.cos( a/2.3 ) + 0.2*Math.exp( -((a - 100)/1.5)*((a - 100)/1.5) ) );
   }
   return Object.assign( { id: "L1", sourceId: "S1", K: kValues[100]*1.002, s: 0.16, z: NaN, accepted: true,
                           scan: { kValues: Float64Array.from( kValues ), curve: Float64Array.from( curve ), median: NaN, scatter: NaN,
                                   peak: null, z: NaN } }, extra || {} );
}

Test( "plotScan (by hand): the peak where the curve peaks, the levels 6 and 4.5, half and double, the drawn K dashed, each seed named; the ring axis", () =>
{
   const L = HandScan();
   const ranking = [ { source: "scan", K: L.K, s: 0.16, excess: 0.2, z: 9 },
                     { source: "ghostEdge 338.0", K: 250, s: 0.16, excess: 0.01, z: 2.46 },
                     { source: "profile", K: 330, s: 0.16, excess: 0.02 } ];
   const d = D.MLRPlotScan( L, ranking, 1.1*L.K );
   assert.equal( d.none, undefined, d.none );
   assert.equal( d.kind, "scan" );
   Near( d.kPeak, L.scan.kValues[100], 1e-9, "peak K" );
   assert.ok( d.zPeak > 6, "a strong peak: " + d.zPeak );
   assert.ok( d.scatter > 0 && d.median === d.median, "the scatter from the curve when the scan kept none" );
   assert.deepEqual( Array.from( d.levels, l => l.z ), [ 6, 4.5 ] );
   const kinds = Array.from( d.marks, m => m.kind );
   assert.deepEqual( kinds, [ "fitted", "drawn", "seed", "seed", "half", "double" ] );
   const mark = kind => d.marks.find( m => m.kind === kind );
   Near( mark( "fitted" ).K, L.K, 1e-9 );
   assert.equal( mark( "fitted" ).dashed, false );
   assert.ok( mark( "drawn" ).dashed && Math.abs( mark( "drawn" ).K - 1.1*L.K ) < 1e-9 );
   Near( mark( "half" ).K, L.K/2, 1e-9 );
   Near( mark( "double" ).K, 2*L.K, 1e-9 );
   const seeds = d.marks.filter( m => m.kind === "seed" );
   assert.equal( seeds[0].label, "ghost edge 338 px (z 2.5)" );
   assert.equal( seeds[1].label, "telescope profile" );
   assert.ok( !d.marks.some( m => m.K === ranking[0].K && m.kind === "seed" ), "the search itself is not a seed" );
   assert.ok( d.xRange[0] <= L.K/2 && d.xRange[1] >= 2*L.K, "the axis holds half and double: " + d.xRange );
   assert.ok( d.yRange[0] <= 0 && d.yRange[1] >= 6, "the axis holds 0 and 6" );
   Near( d.ringPerK, 0.16/Math.sqrt( 1 - 0.16*0.16 ), 1e-12 );
   Near( d.ring[50], d.K[50]*d.ringPerK, 1e-9 );
   // the drawn K at the fitted one is not marked twice
   assert.ok( !D.MLRPlotScan( L, ranking, L.K ).marks.some( m => m.kind === "drawn" ) );
   assert.ok( !D.MLRPlotScan( L, [], undefined ).marks.some( m => m.kind === "seed" ), "a source of the blind search: no seed" );
   // the values as text: two header lines, the column titles and one row per K
   const lines = D.MLRPlotValueLines( d );
   assert.equal( lines.length, 3 + d.K.length );
   assert.ok( /K px\s+ring px\s+score/.test( lines[2] ), lines[2] );
} );

Test( "plotScan: a pattern fitted from marks has no search curve; nor one refined from a start; nor none", () =>
{
   assert.equal( D.MLRPlotScan( HandScan( { marked: true } ), [], undefined ).none,
                 "This pattern was fitted from your marks: there is no search curve." );
   const start = HandScan( { scan: { kValues: new Float64Array( 0 ), curve: new Float64Array( 0 ), median: NaN, scatter: NaN, z: 7 } } );
   assert.ok( /no search curve/.test( D.MLRPlotScan( start, [], undefined ).none ), "refined from a start" );
   assert.ok( /no search curve/.test( D.MLRPlotScan( HandScan( { scan: undefined } ), [], undefined ).none ), "no scan kept" );
   assert.equal( D.MLRPlotScan( null, [], undefined ).none, "There is no pattern to plot." );
   assert.deepEqual( Array.from( D.MLRPlotValueLines( D.MLRPlotScan( null ) ) ), [ "There is no pattern to plot." ] );
} );

Test( "plotScan (design 9.1) on obstructedVanes: the curve's maximum within one scan step of the fitted K, at the scan's z >= 6; the high pass is the scan's own", () =>
{
   const { result } = Obstructed();
   const L = result.lattices[0];
   assert.ok( L.accepted && L.seed === "scan", "an accepted lattice of the search" );
   const d = D.MLRPlotScan( L, result.sources[0].seedRanking, undefined );
   assert.equal( d.none, undefined, d.none );
   const step = d.K[1]/d.K[0];
   assert.ok( Math.abs( Math.log( d.kPeak/L.K ) ) <= Math.log( step ) + 1e-9, "peak " + d.kPeak + " against K " + L.K );
   assert.ok( d.zPeak >= 6, "z " + d.zPeak );
   // the high pass is MLRLatticeScan()'s: the kept peak's prominence and z
   const a = Array.from( d.K ).indexOf( L.scan.peak.K );
   assert.ok( a >= 0, "the scan's peak is on the curve" );
   Near( d.z[a]*L.scan.scatter + L.scan.median, L.scan.peak.prominence, 1e-12, "prominence at the peak" );
   Near( d.zPeak, L.scan.z, 1e-9, "the scan's z" );
   assert.deepEqual( Array.from( d.marks, m => m.kind ), [ "fitted", "half", "double" ], "a source of the blind search: the fitted K, half, double" );
   assert.equal( d.notes.length, 0, JSON.stringify( d.notes ) );
}, { slow: true } );

// ----------------------------------------------------------------------------
// The reflection profile
// ----------------------------------------------------------------------------

Test( "plotProfile (true lattice): left near zero across the disc and outside it, model and before step at 1, the hole edge and 1 marked", () =>
{
   const sc = TwoSources();
   const p = D.MLRPlotClassProfile( sc.maps, sc.result, P.MLRNewAdjust( {} ), sc.L1, "1,0", 0 );
   assert.equal( p.none, undefined, p.none );
   assert.equal( p.discs, 4 );
   Near( p.amplitude, 0.004, 1e-15 );
   assert.equal( p.background, "rings" );
   assert.ok( p.rings.measured > 20, "rings measured " + p.rings.measured );
   const disc = Bins( p, 0.35, 0.95, 50 );
   const out = Bins( p, 1.06, 1.6, 50 );
   assert.ok( disc.length > 25 && out.length > 20 );
   assert.ok( Worst( p, "left", disc ) < 0.05, "left inside " + Worst( p, "left", disc ) );
   assert.ok( Worst( p, "left", out ) < 0.05, "left outside " + Worst( p, "left", out ) );
   Near( Mean( p, "model", disc ), 1, 0.02, "model inside" );
   assert.ok( Worst( p, "model", out ) < 0.01, "model outside" );
   Near( Mean( p, "before", disc ), 1, 0.05, "before inside" );
   // the step at 1 (edges of 4 px on cells of 4 px: about 0.02 radii)
   const At = rho => Math.floor( rho/p.bin );
   assert.ok( p.model[At( 0.97 )]/p.unit > 0.9 && p.model[At( 1.03 )]/p.unit < 0.1,
              "model " + p.model[At( 0.97 )]/p.unit + " -> " + p.model[At( 1.03 )]/p.unit );
   assert.ok( p.before[At( 0.97 )]/p.unit > 0.85 && Math.abs( p.before[At( 1.03 )]/p.unit ) < 0.15, "before steps too" );
   // the hole: no model, and nothing left
   assert.ok( Worst( p, "model", Bins( p, 0, 0.27, 20 ) ) < 0.01, "the hole has no model" );
   assert.deepEqual( Array.from( p.marks, m => m.label ), [ "hole edge", "disc edge" ] );
   Near( p.marks[0].rho, 0.3, 1e-12 );
   assert.equal( p.marks[1].rho, 1 );
   assert.deepEqual( Array.from( p.xRange ), [ 0, 1.6 ] );
   assert.ok( p.yRange[0] < 0 && p.yRange[1] > 1, "the value axis holds 0 and the disc: " + p.yRange );
   assert.equal( p.rho.length, 80 );
   Near( p.rho[0], 0.01, 1e-12 );
   // the diagonals too
   const p11 = D.MLRPlotClassProfile( sc.maps, sc.result, P.MLRNewAdjust( {} ), sc.L1, "1,1", 0 );
   assert.ok( Worst( p11, "left", Bins( p11, 0.35, 0.95, 50 ) ) < 0.06, "diagonals: left " + Worst( p11, "left", Bins( p11, 0.35, 0.95, 50 ) ) );
} );

Test( "plotProfile: every other lattice is taken out of before; the rings take a halo the result does not hold, the smooth model alone does not", () =>
{
   const sc = TwoSources();
   // without the second source in the result its disc stays in before and left
   const alone = Object.assign( {}, sc.result, { lattices: [ sc.L1 ], sources: [ sc.result.sources[0] ] } );
   const with2 = D.MLRPlotClassProfile( sc.maps, sc.result, P.MLRNewAdjust( {} ), sc.L1, "1,0", 0 );
   const without = D.MLRPlotClassProfile( sc.maps, alone, P.MLRNewAdjust( {} ), sc.L1, "1,0", 0 );
   // its (0,1) disc (150 px) lies on the middle of the first ring's (1,0)
   // disc: one disc of four out to half a radius
   const bins = Bins( with2, 0.05, 0.45, 50 );
   assert.ok( Worst( with2, "left", bins ) < 0.05, "with it: " + Worst( with2, "left", bins ) );
   assert.ok( Mean( without, "before", bins ) > 0.12, "without it the other disc shows: " + Mean( without, "before", bins ) );
   // the halo: 0.02 exp( -r/500 ) is 1 to 2 amplitudes over the first ring
   const smooth = D.MLRPlotClassProfile( sc.maps, sc.result, P.MLRNewAdjust( {} ), sc.L1, "1,0", 0, { background: "smooth" } );
   assert.equal( smooth.background, "smooth" );
   assert.ok( Mean( smooth, "left", Bins( smooth, 1.06, 1.6, 50 ) ) > 0.5, "the smooth model alone leaves the halo" );
} );

Test( "plotProfile: the amount scales what is left; a disc drawn 5 % too large leaves a step of at least 0.3 between 0.95 and 1.05 (design 9.1, hard)", () =>
{
   const sc = TwoSources();
   const half = D.MLRPlotClassProfile( sc.maps, sc.result, P.MLRNewAdjust( { latticeAmount: 0.5 } ), sc.L1, "1,0", 0 );
   assert.equal( half.amount, 0.5 );
   const disc = Bins( half, 0.35, 0.95, 50 );
   Near( Mean( half, "left", disc ), 0.5, 0.05, "half removed" );
   Near( Mean( half, "model", disc ), 1, 0.02, "the model is at amount 1" );
   const key = P.MLRAdjustLadderKey( sc.L1, "S1" );
   const big = D.MLRPlotClassProfile( sc.maps, sc.result, P.MLRNewAdjust( { ladder: { [key]: { r: 1.05 } } } ), sc.L1, "1,0", 0 );
   const At = rho => Math.floor( rho/big.bin );
   const inside = big.left[At( 0.91 )]/big.unit;
   const edge = Math.min( big.left[At( 0.97 )], big.left[At( 0.99 )] )/big.unit;
   assert.ok( inside - edge >= 0.3, "step " + inside.toFixed( 2 ) + " -> " + edge.toFixed( 2 ) );
   assert.ok( Math.abs( big.discRadius - 315 ) < 1e-9, "the radius as drawn: " + big.discRadius );
} );

Test( "plotProfile leaves out the spike strips, a registered image's border and fill edge, and the star's core", () =>
{
   const L = Lattice1( { vanes: { anglesDeg: [ 40, 130 ], width: 0.025 } } );
   const sc = Scene( { lattices: [ L ], seed: 5 } );
   const p = D.MLRPlotClassProfile( sc.maps, sc.result, P.MLRNewAdjust( {} ), L, "1,0", 0 );
   assert.ok( p.leftOut.spike > 0 && p.leftOut.border === 0 && p.leftOut.core === 0, JSON.stringify( p.leftOut ) );
   assert.ok( p.notes.some( n => /spikes/.test( n ) ), JSON.stringify( p.notes ) );
   assert.ok( Worst( p, "left", Bins( p, 0.35, 0.95, 50 ) ) < 0.06, "with vane shadows: " + Worst( p, "left", Bins( p, 0.35, 0.95, 50 ) ) );
   // a registered image whose fill covers x < 1000 px: the (-1,0) disc's cells near it are left out
   const L1 = Lattice1();
   const reg = Scene( { lattices: [ L1 ], seed: 6, fill: 1000, flags: { registered: true, warped: false } } );
   const r = D.MLRPlotClassProfile( reg.maps, reg.result, P.MLRNewAdjust( {} ), L1, "1,0", 0 );
   assert.ok( r.leftOut.border > 0, JSON.stringify( r.leftOut ) );
   const plain = D.MLRPlotClassProfile( reg.maps, Object.assign( {}, reg.result, { imageFlags: null } ), P.MLRNewAdjust( {} ), L1, "1,0", 0 );
   assert.ok( plain.leftOut.border === 0 && plain.cells < p.cells, "unregistered, only the fill itself is out" );
   assert.ok( r.cells < plain.cells, r.cells + " < " + plain.cells );
   // the core: rCore 800 px reaches into the first ring
   const L3 = Lattice1( { star: { x: 1800, y: 1400, rCore: 800 } } );
   const core = Scene( { lattices: [ L3 ], seed: 7 } );
   const c = D.MLRPlotClassProfile( core.maps, core.result, P.MLRNewAdjust( {} ), L3, "1,0", 0 );
   assert.ok( c.leftOut.core > 0, JSON.stringify( c.leftOut ) );
} );

Test( "plotProfile: a pattern not removed, a class it does not have, a class not removed in the channel", () =>
{
   const sc = TwoSources();
   const off = Object.assign( {}, sc.L1, { accepted: false } );
   const r = Object.assign( {}, sc.result, { lattices: [ off, sc.L2 ] } );
   assert.ok( /not removed/.test( D.MLRPlotClassProfile( sc.maps, r, null, off, "1,0", 0 ).none ) );
   assert.ok( /no reflections of that kind/.test( D.MLRPlotClassProfile( sc.maps, sc.result, null, sc.L1, "2,0", 0 ).none ) );
   const p = D.MLRPlotClassProfile( sc.maps, sc.result, null, sc.L2, "1,1", 0 );
   assert.equal( p.amplitude, 0 );
   assert.equal( p.unit, 1 );
   assert.ok( p.notes.some( n => /not removed in this channel/.test( n ) ), JSON.stringify( p.notes ) );
   assert.equal( p.yLabel, "Brightness (image units)" );
   assert.equal( D.MLRPlotClassProfile( null, sc.result, null, sc.L1, "1,0", 0 ).none, "There is no pattern to plot." );
} );

Test( "MLRPlotWindowData: the scan, the choices and a profile per class that is the same each time; the controls copied; the values as text", () =>
{
   const sc = TwoSources();
   const adjust = P.MLRNewAdjust( { latticeAmount: 0.8 } );
   const d = D.MLRPlotWindowData( sc.maps, sc.result, adjust, sc.L1, sc.result.sources[0], 0 );
   assert.equal( d.title, "Plots of S1" );
   assert.equal( d.channel, 0 );
   assert.ok( /no search curve/.test( d.scan.none ), "the hand-made lattice has no scan" );
   assert.deepEqual( Array.from( d.classes, c => c.key ), [ "1,0", "1,1" ] );
   const a = d.profile( "1,0" );
   const b = d.profile( "1,0" );
   assert.ok( Array.from( a.left ).every( ( v, k ) => Object.is( v, b.left[k] ) ), "the same values" );
   assert.equal( a.amount, 0.8 );
   adjust.latticeAmount = 0.2;
   assert.equal( d.profile( "1,0" ).amount, 0.8, "the controls as they stood when the window was opened" );
   const lines = D.MLRPlotValueLines( a );
   const rows = Array.from( a.count ).filter( v => v > 0 ).length;
   assert.equal( lines.length, 3 + rows );
   assert.ok( /radius\s+cells\s+before\s+model\s+left/.test( lines[2] ), lines[2] );
} );

Test( "plotProfile (design 9.1) on obstructedVanes with its true lattice (scale 2, maps factor 4): the first ring's disc bins within 0.25 of its brightness; r 1.05 leaves a step of at least 0.3", () =>
{
   const scene = S.MLRSyntheticScene( S.MLRSyntheticSceneSpec( "obstructedVanes", { scale: 2 } ) );
   const c = scene.truth.components.find( q => q.part === "lattice" );
   const L = { id: "L1", K: c.K, s: c.s, discRadius: c.discRadius, epsilon: c.epsilon, vanes: c.vanes, gradient: c.gradient,
               band: c.band, bandShape: c.bandShape, phi: c.phi, maxOrder: c.maxOrder, edgeWidth: 3/scene.scale,
               patternCentre: { x: c.patternCentre.x, y: c.patternCentre.y },
               star: { x: scene.truth.star.x, y: scene.truth.star.y, rCore: scene.truth.star.rCore },
               accepted: true, enabled: true, sourceId: "S1",
               perChannel: [ { channel: 0, amplitudes: Float64Array.from( c.amplitudes[0] ), accepted: true } ] };
   const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, 4 );
   const result = { sources: [ { id: "S1", x: L.star.x, y: L.star.y, rCore: L.star.rCore, lattices: [ L ], ghosts: [], halo: null } ],
                    lattices: [ L ], located: { skyModels: P.MLRLocateSkyModels( maps ) }, imageFlags: null };
   const p = D.MLRPlotClassProfile( maps, result, P.MLRNewAdjust( {} ), L, "1,0", 0 );
   // the disc and outside it; the hole holds a patch of the scene's nebula
   // (6.5 times the lattice), up to 1 amplitude in the bins of fewest cells
   const disc = Bins( p, p.epsilon + 0.05, 0.95, 50 );
   const out = Bins( p, 1.05, 1.4, 50 );
   assert.ok( Worst( p, "left", disc ) < 0.25, "disc " + Worst( p, "left", disc ) );
   assert.ok( Worst( p, "left", out ) < 0.25, "outside " + Worst( p, "left", out ) );
   const key = P.MLRAdjustLadderKey( L, "S1" );
   const big = D.MLRPlotClassProfile( maps, result, P.MLRNewAdjust( { ladder: { [key]: { r: 1.05 } } } ), L, "1,0", 0 );
   const At = rho => Math.floor( rho/big.bin );
   const inside = big.left[At( 0.93 )]/big.unit;
   const edge = Math.min( big.left[At( 0.97 )], big.left[At( 0.99 )] )/big.unit;
   assert.ok( inside - edge >= 0.3, "step " + inside.toFixed( 2 ) + " -> " + edge.toFixed( 2 ) );
}, { slow: true } );

Test( "plotProfile time (design 7.23): under 0.5 s for every class on the maps of a 61 MP frame (9576 x 6388, factor 8; broadband, three channels, orders to 4)", () =>
{
   const W = 9576;
   const H = 6388;
   const f = 8;
   const gw = Math.ceil( W/f );
   const gh = Math.ceil( H/f );
   const amps = [ 5.5e-5, 4.5e-5, 6.0e-5, 5.5e-5, 7.0e-5, 8.5e-5, 6.0e-5, 4.5e-5, 3.0e-5, 2.5e-5, 2.0e-5, 1.5e-5, 1.0e-5, 1.0e-5 ];
   const L = { id: "L1", sourceId: "S1", K: 5569, s: 0.1604, discRadius: 408, band: 0.046, bandShape: "gaussian", maxOrder: 4,
               epsilon: 0, phi: 0.01, edgeWidth: 4, star: { x: 5000, y: 3100, rCore: 0 }, patternCentre: { x: 5034, y: 3094 },
               accepted: true, enabled: true,
               perChannel: [ 0, 1, 2 ].map( c => ( { channel: c, amplitudes: Float64Array.from( amps.map( v => (c === 0) ? v : 0 ) ),
                                                     accepted: c === 0 } ) ) };
   const tile = P.MLRNewTile( 0, 0, gw, gh, f );
   const layer = P.MLRRenderLatticeLayer( P.MLRRemovalPlan( [ L ], W, H, 3, {} ), tile );
   const N = Normal( 3 );
   const mean = [];
   for ( let c = 0; c < 3; ++c )
      mean.push( Float32Array.from( layer[c], v => 0.004 + v + 2e-6*N() ) );
   const sky = { coefficients: [ 0.004, 0, 0, 0, 0, 0 ], xc: (W - 1)/2, yc: (H - 1)/2, scale: W/2 };
   const maps = { factor: f, width: gw, height: gh, fullWidth: W, fullHeight: H, mean, suppressed: mean };
   const result = { sources: [ { id: "S1", x: 5000, y: 3100, rCore: 0, lattices: [ L ], ghosts: [], halo: null } ], lattices: [ L ],
                    located: { skyModels: [ sky, sky, sky ] }, imageFlags: null };
   const times = {};
   for ( const choice of D.MLRPlotClassChoices( L, 0 ) )
   {
      let best = Infinity;
      for ( let k = 0; k < 2; ++k )
      {
         const t0 = Date.now();
         D.MLRPlotClassProfile( maps, result, null, L, choice.key, 0 );
         best = Math.min( best, Date.now() - t0 );
      }
      times[choice.key] = best;
   }
   const slowest = Math.max( ...Object.values( times ) );
   assert.ok( slowest < 500, "ms per class: " + JSON.stringify( times ) );
   const p = D.MLRPlotClassProfile( maps, result, null, L, "1,0", 0 );
   assert.ok( Worst( p, "left", Bins( p, 0.05, 0.95, 50 ) ) < 0.03, "the true lattice leaves nothing: " +
              Worst( p, "left", Bins( p, 0.05, 0.95, 50 ) ) );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRPlotData.test.js - Released 2026-12-01
// ----------------------------------------------------------------------------
