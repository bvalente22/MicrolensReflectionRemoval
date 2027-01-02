// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRFloor.test.js - Released 2026-12-02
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
 * Tests of the background floor (src/core/MLRFloor.js and the floor of
 * MLRComposeCorrection(); milestone M11e, design 7.27, the revision 8.13 rows
 * of design 9.1). The scene is darkRing (MLRStandardScene()): one obstructed
 * disc on flat sky, its truth 0.03 radii smaller than the model, so that the
 * correction leaves a ring about 0.3 sigma under the sky. The fit is the
 * scene's model lattice (no detection), so the tests are fast. "Hard" tests
 * fail when the composition ignores its floor option.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;

// clean sky left and right of the disc (the ramp scene's dark and bright sides)
const AREA_LEFT = [ 16, 200, 144, 584 ];
const AREA_RIGHT = [ 880, 200, 1008, 584 ];

const s_fixtures = {};

/*
 * A darkRing scene (cached by its options) with its sky models.
 */
function Fixture( options )
{
   const key = JSON.stringify( options || {} );
   if ( s_fixtures[key] === undefined )
   {
      const scene = S.MLRStandardScene( "darkRing", options || {} );
      const sky = P.MLRLocateSkyModels( P.MLRBuildMaps( scene.composite, scene.width, scene.height, 2 ) );
      s_fixtures[key] = { scene, sky, W: scene.width, H: scene.height, sigma: scene.truth.sigma, L: scene.truth.lattice };
   }
   return s_fixtures[key];
}

function Plan( F, adjust )
{
   return P.MLRRemovalPlan( [ F.L ], F.W, F.H, F.scene.channelCount, { adjust: P.MLRNewAdjust( adjust || {} ) } );
}

function Apply( F, adjust, extra )
{
   const plan = Plan( F, adjust );
   return P.MLRApplyRemoval( F.scene.composite, F.W, F.H, plan, Object.assign( { skyModels: F.sky, keepModel: true }, extra || {} ) );
}

/*
 * The smooth level of an image on the floor's grid (16 px block means,
 * [ 1 2 1 ]/4 each way), as the floor reads the After.
 */
function Smooth( F, image )
{
   const g = P.MLRFloorNewGrid( F.W, F.H, 16 );
   return P.MLRFloorSmooth( P.MLRDisplayBlockMeans( image, F.W, F.H, 16 ), g.GW, g.GH );
}

/*
 * The cells of the ring (where the model draws at least half the largest
 * excess over the truth) and of the disc's body (both at 0.99 of unit
 * height), on the floor's grid: { ring: [ q ], body: [ q ], GW, GH }.
 */
function Cells( F )
{
   const g = P.MLRFloorNewGrid( F.W, F.H, 16 );
   const plan = Plan( F, {} );
   const model = P.MLRRenderLatticeLayer( plan, g.tile )[0];
   const truth = P.MLRDisplayBlockMeans( F.scene.truth.layer, F.W, F.H, 16 );
   const a = F.scene.truth.amplitude;
   let top = 0;
   for ( let q = 0; q < model.length; ++q )
      top = Math.max( top, model[q]/a - truth[q] );
   const ring = [];
   const body = [];
   for ( let q = 0; q < model.length; ++q )
   {
      if ( model[q]/a - truth[q] >= 0.5*top )
         ring.push( q );
      if ( model[q]/a >= 0.99 && truth[q] >= 0.99 )
         body.push( q );
   }
   return { ring, body, GW: g.GW, GH: g.GH };
}

function Median( list )
{
   return P.MLRMedian( list );
}

function Identical( a, b, what )
{
   assert.equal( a.length, b.length, what + ": length" );
   for ( let q = 0; q < a.length; ++q )
      if ( !Object.is( a[q], b[q] ) )
         assert.fail( what + ": sample " + q + " differs: " + a[q] + " vs " + b[q] );
}

/*
 * The robust sigma of horizontal neighbour differences over sqrt( 2 ), in
 * units of sigma, at the pairs given.
 */
function Grain( image, pairs, sigma )
{
   const d = new Float64Array( pairs.length );
   for ( let k = 0; k < pairs.length; ++k )
      d[k] = image[pairs[k]] - image[pairs[k] - 1];
   return P.MLRMADSigma( d )/Math.SQRT2/sigma;
}

// ----------------------------------------------------------------------------

Test( "floorOff: no floor, the floor off and a floor far below the sky are each bit for bit the output without it; lifted 0; earlier JSON keeps its text", () =>
{
   const F = Fixture();
   const plain = Apply( F, {}, { floor: null } );
   assert.equal( plain.lifted, 0 );
   for ( const adjust of [ {}, { floor: { area: AREA_LEFT, on: 0 } }, { floor: { area: AREA_LEFT, offset: -1, follow: 0 } } ] )
   {
      const r = Apply( F, adjust );
      Identical( r.channels[0], plain.channels[0], JSON.stringify( adjust ) );
      assert.equal( r.lifted, 0, JSON.stringify( adjust ) + ": lifted" );
      assert.equal( r.changed, plain.changed );
      assert.equal( r.clamped, plain.clamped );
   }
   // the JSON of settings without an area: as before revision 8.13
   const before = '{"latticeAmount":1,"ghostAmount":1,"softenEdges":0,"ghostSoftenEdges":0,"discScale":1,"holeScale":1,' +
                  '"ghostScale":1,"distortion":0,"ghostGradient":0,"interior":1,"nudges":{},"ghostEdges":{}}';
   assert.equal( P.MLRAdjustToJSON( P.MLRNewAdjust( {} ) ), before );
   for ( const fields of [ { latticeAmount: 0.5, ownRings: 1, edgeShift: 0.02 }, { forced: [ [ 1, 2 ] ], added: [ [ 3, 4 ] ] },
                           { nudges: { S1: { all: [ 1, 2 ] } }, reflections: { S1: { "1,0": { amount: 0.8 } } } } ] )
   {
      const text = P.MLRAdjustToJSON( P.MLRNewAdjust( fields ) );
      assert.ok( text.indexOf( "floor" ) < 0, text );
      assert.equal( P.MLRAdjustToJSON( P.MLRAdjustFromJSON( text ) ), text );
   }
} );

Test( "floorDarkRing (hard): the ring's smooth level comes to the floor (from about -0.3 sigma); the body, at the sky's level, moves by under 0.005 sigma; Follow on and off", () =>
{
   const F = Fixture();
   const cells = Cells( F );
   const plain = Apply( F, {}, { floor: null } );
   const S0 = Smooth( F, plain.channels[0] );
   const sky = F.scene.truth.sky[0];
   const before = Median( cells.ring.map( q => (S0[q] - sky)/F.sigma ) );
   assert.ok( before < -0.15, "the ring before: " + before );
   const notes = [];
   for ( const follow of [ 1, 0 ] )
   {
      const adjust = { floor: { area: AREA_LEFT, follow } };
      const plan = Plan( F, adjust );
      const prepared = P.MLRFloorPrepare( plan, F.scene.composite, F.W, F.H, plan.adjust.floor, { skyModels: F.sky } );
      const r = Apply( F, adjust );
      assert.ok( r.lifted > 0, "lifted" );
      const S1 = Smooth( F, r.channels[0] );
      const Fq = prepared.map.F[0];
      const after = Median( cells.ring.map( q => (S1[q] - Fq[q])/F.sigma ) );
      assert.ok( Math.abs( after ) <= 0.05, "follow " + follow + ": the ring's smooth level less the floor " + after );
      // the body: every pixel of the body cells
      let moved = 0;
      let n = 0;
      for ( const q of cells.body )
      {
         const i = q % cells.GW;
         const j = (q - i)/cells.GW;
         for ( let y = 16*j; y < 16*j + 16; ++y )
            for ( let x = 16*i; x < 16*i + 16; ++x )
            {
               moved += (r.channels[0][y*F.W + x] - plain.channels[0][y*F.W + x])/F.sigma;
               ++n;
            }
      }
      assert.ok( n > 10000 && moved/n < 0.005, "follow " + follow + ": the body moved by " + (moved/n) + " sigma over " + n + " px" );
      notes.push( "follow " + follow + ": ring " + before.toFixed( 3 ) + " -> " + after.toFixed( 3 ) + " sigma about the floor, body " +
                  (moved/n).toFixed( 4 ) + " sigma" );
   }
   console.log( "      " + notes.join( "; " ) );
} );

Test( "floorBounds (hard): amounts 1 and 2 raise pixels, none above its original; nothing inside rCore, outside the footprint, at amount 0 or -1", () =>
{
   const F = Fixture();
   const I = F.scene.composite[0];
   const core = { x: 512 + 230, y: 384, rCore: 30 };
   const Run = ( adjust, extra ) =>
   {
      const plan = Plan( F, adjust );
      plan.cores.push( core );
      return P.MLRApplyRemoval( F.scene.composite, F.W, F.H, plan, Object.assign( { skyModels: F.sky, keepModel: true }, extra || {} ) );
   };
   for ( const a of [ 1, 2, 0, -1 ] )
   {
      const plain = Run( { latticeAmount: a }, { floor: null } );
      const r = Run( { latticeAmount: a, floor: { area: AREA_LEFT } } );
      const C = plain.model[0];
      let raised = 0;
      for ( let q = 0; q < I.length; ++q )
      {
         const o = r.channels[0][q];
         // (a negative amount adds the pattern: above the original by itself)
         if ( o > I[q] && a >= 0 )
            assert.fail( "amount " + a + ": pixel " + q + " above its original" );
         const x = q % F.W;
         const y = (q - x)/F.W;
         if ( (x - core.x)*(x - core.x) + (y - core.y)*(y - core.y) <= core.rCore*core.rCore && !Object.is( o, I[q] ) )
            assert.fail( "amount " + a + ": pixel " + q + " changed inside rCore" );
         if ( C[q] === 0 && !Object.is( o, I[q] ) )
            assert.fail( "amount " + a + ": pixel " + q + " changed outside the footprint" );
         if ( o > plain.channels[0][q] )
            ++raised;
      }
      if ( a === 1 || a === 2 )
         assert.ok( raised > 1000 && r.lifted >= raised, "amount " + a + ": " + raised + " raised, lifted " + r.lifted );
      else
      {
         Identical( r.channels[0], plain.channels[0], "amount " + a );
         assert.equal( r.lifted, 0, "amount " + a + ": lifted" );
      }
   }
} );

Test( "floorGrain (hard): level +0.3 lifts 10^4 pixels or more with their grain kept within 1 %; a per-pixel minimum at the same level is at least 10 % lower", () =>
{
   const F = Fixture();
   const I = F.scene.composite[0];
   const plain = Apply( F, {}, { floor: null } );
   const adjust = { floor: { area: AREA_LEFT, offset: 0.3 } };
   const plan = Plan( F, adjust );
   const prepared = P.MLRFloorPrepare( plan, F.scene.composite, F.W, F.H, plan.adjust.floor, { skyModels: F.sky } );
   const r = Apply( F, adjust );
   assert.ok( r.lifted >= 10000, "lifted " + r.lifted );
   // the floor at a pixel, read as the map is, and the per-pixel minimum
   const map = prepared.map;
   const level = { g: map.g, GW: map.GW, GH: map.GH, D: [ map.F[0] ] };
   const minimum = new Float32Array( I.length );
   const pairs = [];
   for ( let q = 0; q < I.length; ++q )
   {
      const x = q % F.W;
      const y = (q - x)/F.W;
      const f = P.MLRFloorLift( level, 0, x, y );
      minimum[q] = (plain.model[0][q] > 0) ? Math.max( plain.channels[0][q], Math.min( I[q], f ) ) : plain.channels[0][q];
      if ( x > 0 && r.channels[0][q] - plain.channels[0][q] >= 0.05*F.sigma &&
           r.channels[0][q - 1] - plain.channels[0][q - 1] >= 0.05*F.sigma )
         pairs.push( q );
   }
   assert.ok( pairs.length > 5000, pairs.length + " pairs" );
   const g0 = Grain( plain.channels[0], pairs, F.sigma );
   const g1 = Grain( r.channels[0], pairs, F.sigma );
   const gm = Grain( minimum, pairs, F.sigma );
   assert.ok( Math.abs( g1 - g0 ) <= 0.01*g0, "grain " + g0 + " -> " + g1 );
   assert.ok( gm <= 0.9*g0, "a per-pixel minimum: " + gm + " against " + g0 );
   console.log( "      " + pairs.length + " pairs: grain " + g0.toFixed( 3 ) + " / with the floor " + g1.toFixed( 3 ) +
                " / a per-pixel minimum " + gm.toFixed( 3 ) + " sigma" );
} );

Test( "floorSkyDefault (hard): a model that is exact, 40 seeds: at the default the footprint rises by under 0.003 sigma, at level 0 by more than 0.01 sigma", () =>
{
   let atDefault = 0;
   let atZero = 0;
   const seeds = 40;
   for ( let seed = 1; seed <= seeds; ++seed )
   {
      const scene = S.MLRStandardScene( "darkRing", { seed, truthScale: 1 } );
      const W = scene.width;
      const H = scene.height;
      const L = scene.truth.lattice;
      const sigma = scene.truth.sigma;
      const Run = adjust => P.MLRApplyRemoval( scene.composite, W, H, P.MLRRemovalPlan( [ L ], W, H, 1, { adjust: P.MLRNewAdjust( adjust ) } ),
                                               { keepModel: true } );
      const plain = Run( {} );
      for ( const [ offset, add ] of [ [ -0.10, v => atDefault += v ], [ 0, v => atZero += v ] ] )
      {
         const r = Run( { floor: { area: AREA_LEFT, offset } } );
         let s = 0;
         let n = 0;
         for ( let q = 0; q < W*H; ++q )
            if ( plain.model[0][q] > 0 )
            {
               s += (r.channels[0][q] - plain.channels[0][q])/sigma;
               ++n;
            }
         add( s/n/seeds );
      }
   }
   assert.ok( atDefault < 0.003, "at the default: " + atDefault );
   assert.ok( atZero > 0.01, "at level 0: " + atZero );
   console.log( "      the footprint's mean rise: " + atDefault.toFixed( 5 ) + " sigma at -0.10, " + atZero.toFixed( 4 ) + " sigma at 0" );
}, { slow: true } );

Test( "floorStrips (hard): strips of 37, 64 and 128 rows and one strip give one image bit for bit; lifted above 0", () =>
{
   const F = Fixture();
   const adjust = { floor: { area: AREA_LEFT } };
   const one = Apply( F, adjust, { stripRows: F.H } );
   assert.ok( one.lifted > 0, "lifted" );
   for ( const rows of [ 37, 64, 128 ] )
   {
      const r = Apply( F, adjust, { stripRows: rows } );
      Identical( r.channels[0], one.channels[0], rows + "-row strips" );
      assert.equal( r.lifted, one.lifted, rows + "-row strips: lifted" );
   }
} );

Test( "floorTile (hard): a 1:1 tile composed with the map equals Apply there; the overview's After matches the applied image's block means", () =>
{
   const F = Fixture();
   const adjust = { floor: { area: AREA_LEFT } };
   const plan = Plan( F, adjust );
   const prepared = P.MLRFloorPrepare( plan, F.scene.composite, F.W, F.H, plan.adjust.floor, { skyModels: F.sky } );
   const applied = Apply( F, adjust ).channels[0];
   const plainApplied = Apply( F, {}, { floor: null } ).channels[0];
   // a 1:1 tile across the ring's left side
   const x0 = 150;
   const y0 = 300;
   const tw = 160;
   const th = 140;
   const tile = P.MLRNewTile( x0, y0, tw, th, 1 );
   const samples = [ new Float32Array( tw*th ) ];
   for ( let j = 0; j < th; ++j )
      for ( let i = 0; i < tw; ++i )
         samples[0][j*tw + i] = F.scene.composite[0][(y0 + j)*F.W + x0 + i];
   const comp = P.MLRComposeCorrection( plan, samples, P.MLRCorrectionLayers( plan, tile ), tile,
                                        { skyModels: F.sky, floor: prepared.map } );
   let lifted = 0;
   for ( let j = 0; j < th; ++j )
      for ( let i = 0; i < tw; ++i )
      {
         const v = applied[(y0 + j)*F.W + x0 + i];
         if ( !Object.is( comp.out[0][j*tw + i], v ) )
            assert.fail( "the tile differs from Apply at (" + i + ", " + j + ")" );
         if ( v !== plainApplied[(y0 + j)*F.W + x0 + i] )
            ++lifted;
      }
   assert.ok( lifted > 100 && comp.lifted >= lifted, "the tile holds the floor: " + lifted + " samples lifted, " + comp.lifted + " counted" );
   // the overviews at 4 and 16 against the applied image's block means,
   // with and without the floor: the floor adds to the existing floor's
   // difference (the per-pixel clamp of 7.9 acts on each pixel, on a reduced
   // grid on the block) at most 5 % of the removal's peak at worst and 0.5 %
   // on average
   const peak = F.scene.truth.amplitude;
   const report = {};
   for ( const f of [ 4, 16 ] )
   {
      const GW = Math.ceil( F.W/f );
      const GH = Math.ceil( F.H/f );
      const otile = P.MLRNewTile( 0, 0, GW, GH, f );
      const B = [ P.MLRDisplayBlockMeans( F.scene.composite[0], F.W, F.H, f ) ];
      const layers = P.MLRCorrectionLayers( plan, otile );
      const row = {};
      for ( const [ name, map, image ] of [ [ "floor", prepared.map, applied ], [ "none", null, plainApplied ] ] )
      {
         const after = P.MLRComposeCorrection( plan, B, layers, otile, { skyModels: F.sky, floor: map } ).out[0];
         const want = P.MLRDisplayBlockMeans( image, F.W, F.H, f );
         let worst = 0;
         let sum = 0;
         for ( let q = 0; q < want.length; ++q )
         {
            const d = Math.abs( after[q] - want[q] );
            worst = Math.max( worst, d );
            sum += d;
         }
         row[name] = { worst: worst/peak, mean: sum/want.length/peak };
      }
      report[f] = row;
      assert.ok( row.floor.worst <= row.none.worst + 0.05 && row.floor.mean <= row.none.mean + 0.005, "factor " + f + ": " +
                 JSON.stringify( row ) );
   }
   console.log( "      overview against block means, of the removal's peak: " + JSON.stringify( report, ( k, v ) =>
      (typeof v === "number") ? Number( v.toPrecision( 3 ) ) : v ) );
} );

Test( "floorRamp (hard): a flat floor from the dark side lifts the ring there and not on the bright side; from the bright side it puts the dark side's reflection back, as reported and warned; Follow keeps it out", () =>
{
   const F = Fixture( { ramp: true } );
   const I = F.scene.composite[0];
   const cells = Cells( F );
   const cx = F.scene.truth.centre.x;
   const R = F.scene.truth.radius;
   const plain = Apply( F, {}, { floor: null } );
   const S0 = Smooth( F, plain.channels[0] );
   const darkRing = cells.ring.filter( q => 16*((q % cells.GW) + 0.5) < cx - 0.8*R );
   const brightRing = cells.ring.filter( q => 16*((q % cells.GW) + 0.5) > cx + 0.8*R );
   assert.ok( darkRing.length > 10 && brightRing.length > 10, darkRing.length + " / " + brightRing.length + " ring cells" );
   // the dark side's area
   {
      const adjust = { floor: { area: AREA_LEFT, follow: 0 } };
      const plan = Plan( F, adjust );
      const prepared = P.MLRFloorPrepare( plan, F.scene.composite, F.W, F.H, plan.adjust.floor, { skyModels: F.sky } );
      const r = Apply( F, adjust );
      const S1 = Smooth( F, r.channels[0] );
      const Fv = prepared.map.F[0][0];
      const dark = Median( darkRing.map( q => (S1[q] - Fv)/F.sigma ) );
      const darkBefore = Median( darkRing.map( q => (S0[q] - Fv)/F.sigma ) );
      assert.ok( darkBefore < -0.04 && Math.abs( dark ) <= 0.05, "the dark side's ring about the floor: " + darkBefore + " -> " + dark );
      let worst = 0;
      for ( const q of brightRing )
         worst = Math.max( worst, Math.abs( S1[q] - S0[q] )/F.sigma );
      assert.ok( worst <= 0.02, "the bright side's ring moved by " + worst );
   }
   // the bright side's area: the dark side's reflection comes back. Without
   // the per-pixel clamp of 7.9 here: the read-out's share is the grid's,
   // where that clamp acts on block means (on this ramp the quadratic sky
   // model sits high on the dark side and clamps 16 % of the footprint's
   // pixels, which moves the full-resolution share by 1.5 points)
   const noClamp = { skyModels: null };
   const base = Apply( F, {}, { floor: null, skyModels: null } );
   const LeftIn = ( r, side ) =>
   {
      let back = 0;
      let removed = 0;
      for ( let q = 0; q < I.length; ++q )
      {
         const x = q % F.W;
         if ( base.model[0][q] > 0 && side( x ) )
         {
            back += r.channels[0][q] - base.channels[0][q];
            removed += I[q] - base.channels[0][q];
         }
      }
      return back/removed;
   };
   const flat = Apply( F, { floor: { area: AREA_RIGHT, follow: 0 } }, noClamp );
   const darkIn = LeftIn( flat, x => x < cx );
   const whole = LeftIn( flat, x => true );
   assert.ok( darkIn > 0.30, "left in on the dark side: " + darkIn );
   assert.ok( Math.abs( flat.floor.leftIn - whole ) <= 0.01, "reported " + flat.floor.leftIn + " against " + whole );
   assert.ok( flat.floor.warnings.some( w => w.code === "high" ), "the warning: " + JSON.stringify( flat.floor.warnings ) );
   // Follow the background: the same area follows the gradient
   const follow = Apply( F, { floor: { area: AREA_RIGHT } }, noClamp );
   const followIn = LeftIn( follow, x => x < cx );
   assert.ok( followIn < 0.05 && !follow.floor.warnings.some( w => w.code === "high" ), "Follow: left in on the dark side " + followIn );
   console.log( "      bright area, flat: " + (100*darkIn).toFixed( 1 ) + " % left in on the dark side (" + (100*whole).toFixed( 1 ) +
                " % in all, reported " + (100*flat.floor.leftIn).toFixed( 1 ) + " %); Follow: " + (100*followIn).toFixed( 2 ) + " %" );
} );

Test( "floorLevelMap (D127): a level that differs per cell gives each half its own flat floor away from the join; a constant level equals the flat floor bit for bit", () =>
{
   const F = Fixture();
   const adjust = { floor: { area: AREA_LEFT, follow: 0 } };
   const plan = Plan( F, adjust );
   const prepared = P.MLRFloorPrepare( plan, F.scene.composite, F.W, F.H, plan.adjust.floor, { skyModels: F.sky } );
   const grid = prepared.grid;
   const sky = F.scene.truth.sky[0];
   const a = sky - 0.1*F.sigma;
   const b = sky + 0.3*F.sigma;
   const half = new Float64Array( grid.GW*grid.GH );
   for ( let q = 0; q < half.length; ++q )
      half[q] = (16*((q % grid.GW) + 0.5) < F.W/2) ? a : b;
   const Run = map => P.MLRApplyRemoval( F.scene.composite, F.W, F.H, plan, { skyModels: F.sky, floor: map } ).channels[0];
   const both = Run( P.MLRFloorMap( grid, [ half ] ) );
   const onlyA = Run( P.MLRFloorMap( grid, [ a ] ) );
   const onlyB = Run( P.MLRFloorMap( grid, [ b ] ) );
   let differ = 0;
   for ( let q = 0; q < both.length; ++q )
   {
      const x = q % F.W;
      if ( x < F.W/2 - 48 && !Object.is( both[q], onlyA[q] ) )
         assert.fail( "the left half differs from its flat floor at " + q );
      if ( x >= F.W/2 + 48 && !Object.is( both[q], onlyB[q] ) )
         assert.fail( "the right half differs from its flat floor at " + q );
      if ( onlyA[q] !== onlyB[q] )
         ++differ;
   }
   assert.ok( differ > 1000, "the two levels differ in " + differ + " samples" );
   const constant = new Float64Array( grid.GW*grid.GH ).fill( a );
   Identical( Run( P.MLRFloorMap( grid, [ constant ] ) ), onlyA, "a constant level map" );
   Identical( P.MLRFloorMap( grid, [ constant ] ).D[0], P.MLRFloorMap( grid, [ a ] ).D[0], "the maps" );
} );

Test( "floorArea: median and noise of clean areas; each warning raised by its case only (reflection, stars, uneven, small); under 2,304 px refused; an area partly outside the image clipped", () =>
{
   const F = Fixture();
   const FR = Fixture( { ramp: true } );
   // a planted star in clean sky
   const starred = Float32Array.from( F.scene.composite[0] );
   for ( let y = 80; y < 121; ++y )
      for ( let x = 60; x < 101; ++x )
         starred[y*F.W + x] += 2000*F.sigma*Math.exp( -((x - 80)*(x - 80) + (y - 100)*(y - 100))/18 );
   const Check = ( fx, channels, area ) =>
   {
      const plan = Plan( fx, { floor: { area } } );
      return P.MLRFloorPrepare( plan, channels, fx.W, fx.H, plan.adjust.floor, { skyModels: fx.sky } );
   };
   // (an area on a disc also leaves the light in: "high", tested in floorRamp)
   const Codes = r => r.report.warnings.filter( w => w.code !== "high" ).map( w => w.code ).sort().join( "," );
   const sky = F.scene.truth.sky[0];
   const cases = [
      [ "clean", F, F.scene.composite, [ 16, 200, 144, 328 ], "" ],
      [ "on the disc", F, F.scene.composite, [ 672, 320, 800, 448 ], "reflection" ],
      [ "a star", F, [ starred ], [ 16, 36, 144, 164 ], "stars" ],
      [ "a ramp", FR, FR.scene.composite, [ 256, 0, 768, 40 ], "uneven" ],
      [ "100 x 100", F, F.scene.composite, [ 20, 400, 120, 500 ], "small" ]
   ];
   const notes = [];
   for ( const [ name, fx, channels, area, want ] of cases )
   {
      const r = Check( fx, channels, area );
      assert.ok( r.map !== null, name + ": no map" );
      assert.equal( Codes( r ), want, name + ": warnings " + JSON.stringify( r.report.warnings ) );
      if ( name === "clean" || name === "100 x 100" )
      {
         const s = r.stats.channels[0];
         assert.ok( Math.abs( s.median - sky ) <= 0.05*F.sigma, name + ": median " + s.median );
         assert.ok( Math.abs( s.sigma - F.sigma ) <= 0.02*F.sigma, name + ": noise " + s.sigma/F.sigma );
         notes.push( name + ": median " + ((s.median - sky)/F.sigma).toFixed( 3 ) + " sigma off, noise " + (s.sigma/F.sigma).toFixed( 3 ) );
      }
   }
   // refused under 2,304 px
   const small = Check( F, F.scene.composite, [ 20, 400, 60, 440 ] );
   assert.ok( small.map === null && small.report.refused === "small" && /too small/.test( small.report.lines[0] ), JSON.stringify( small.report ) );
   const outside = Check( F, F.scene.composite, [ 2000, 10, 2100, 110 ] );
   assert.ok( outside.map === null && outside.report.refused === "outside", JSON.stringify( outside.report ) );
   // partly outside: the clipped area's statistics
   const part = Check( F, F.scene.composite, [ -50, 300, 100, 500 ] );
   const inside = P.MLRFloorAreaStats( F.scene.composite, F.W, F.H, [ 0, 300, 100, 500 ] );
   assert.equal( JSON.stringify( Array.from( part.stats.area ) ), "[0,300,100,500]" );
   assert.equal( part.stats.pixels, 20000 );
   assert.equal( part.stats.channels[0].median, inside.channels[0].median );
   assert.equal( part.stats.channels[0].sigma, inside.channels[0].sigma );
   // a large area is read from at most 65,536 pixels
   assert.ok( P.MLRFloorAreaStats( F.scene.composite, F.W, F.H, [ 0, 0, 1024, 768 ] ).samples <= 65536 );
   console.log( "      " + notes.join( "; " ) );
} );

Test( "floorChannels: an RGGB-like scene with a red-only lattice: a floor per channel; green and blue bit for bit as without the floor", () =>
{
   const F = Fixture( { colour: true } );
   const plain = Apply( F, {}, { floor: null } );
   const r = Apply( F, { floor: { area: AREA_LEFT } } );
   assert.equal( r.floor.channels.length, 3 );
   for ( let c = 0; c < 3; ++c )
      assert.ok( Math.abs( r.floor.channels[c].median - F.scene.truth.sky[c] ) <= 0.05*F.sigma, "channel " + c + " median" );
   assert.ok( r.lifted > 0 );
   let red = 0;
   for ( let q = 0; q < plain.channels[0].length; ++q )
      if ( r.channels[0][q] !== plain.channels[0][q] )
         ++red;
   assert.ok( red > 1000, "red lifted: " + red );
   Identical( r.channels[1], plain.channels[1], "green" );
   Identical( r.channels[2], plain.channels[2], "blue" );
   assert.equal( r.floor.lines[0].split( " / " ).length, 7, r.floor.lines[0] );
} );

Test( "floorFollow: the local background is the After's median over 320 px; a shadow wider than about 160 px is taken for background and stays, a flat floor lifts it", () =>
{
   const F = Fixture();
   // a dark band 400 px wide across the disc, 0.4 sigma deep
   const shaded = Float32Array.from( F.scene.composite[0] );
   for ( let y = 0; y < F.H; ++y )
      for ( let x = 450; x < 850; ++x )
         shaded[y*F.W + x] -= 0.4*F.sigma;
   const Run = adjust => P.MLRApplyRemoval( [ shaded ], F.W, F.H, Plan( F, adjust ), { skyModels: F.sky } );
   const plain = P.MLRApplyRemoval( [ shaded ], F.W, F.H, Plan( F, {} ), { skyModels: F.sky, floor: null } );
   const Band = r =>
   {
      let s = 0;
      let n = 0;
      for ( let y = 340; y < 430; ++y )
         for ( let x = 680; x < 780; ++x )
         {
            s += r.channels[0][y*F.W + x] - plain.channels[0][y*F.W + x];
            ++n;
         }
      return s/n/F.sigma;
   };
   const follow = Band( Run( { floor: { area: AREA_LEFT } } ) );
   const flat = Band( Run( { floor: { area: AREA_LEFT, follow: 0 } } ) );
   assert.ok( follow < 0.03, "Follow lifted the wide shadow by " + follow );
   assert.ok( flat > 0.2, "the flat floor lifted it by " + flat );
   console.log( "      the band under the disc's body: Follow " + follow.toFixed( 3 ) + ", flat " + flat.toFixed( 3 ) + " sigma" );
} );

Test( "MLRFloorLift equals the lift the composition gives, at full resolution and at a block centre", () =>
{
   const F = Fixture();
   const plan = Plan( F, { floor: { area: AREA_LEFT, offset: 0.3 } } );
   const prepared = P.MLRFloorPrepare( plan, F.scene.composite, F.W, F.H, plan.adjust.floor, { skyModels: F.sky } );
   const plain = P.MLRApplyRemoval( F.scene.composite, F.W, F.H, plan, { skyModels: F.sky, floor: null } ).channels[0];
   const with_ = P.MLRApplyRemoval( F.scene.composite, F.W, F.H, plan, { skyModels: F.sky, floor: prepared.map } ).channels[0];
   const I = F.scene.composite[0];
   let checked = 0;
   for ( let q = 0; q < I.length; q += 97 )
   {
      if ( with_[q] === plain[q] )
         continue;
      const x = q % F.W;
      const y = (q - x)/F.W;
      const want = Math.fround( Math.min( I[q], plain[q] + P.MLRFloorLift( prepared.map, 0, x, y ) ) );
      // the composition lifts the unrounded value: within one ulp
      assert.ok( Math.abs( with_[q] - want ) <= Math.pow( 2, -22 )*Math.abs( want ), "pixel " + q + ": " + with_[q] + " vs " + want );
      ++checked;
   }
   assert.ok( checked > 100, checked + " pixels" );
   // held beyond the outermost cell centres
   const m = prepared.map;
   assert.equal( P.MLRFloorLift( m, 0, -100, -100 ), m.D[0][0] );
   assert.equal( P.MLRFloorLift( m, 0, 1e6, 1e6 ), m.D[0][m.GW*m.GH - 1] );
} );

// M11g (design 7.28, D142): every level is older than M11g, so each also
// sets the three switches of revision 8.15 off, below the caller's own; M11h
// (design 7.29, D152): and markedDiscSky; M11j (design 7.30, D154): and
// markedVaneFew; M11k (design 7.7, D170): and needSource; M11i (design
// 7.29, D152): and discSkyRetry; M11l (design 7.30, D181): and the
// analysis's vaneAmount (M11L() adds it, in place where the options hold an
// analysis, else last); M11m (design 7.31, D193): and the three switches of
// the centre reflection, after it; M11o (design 7.32, D204): and the
// analysis's edgeSuggestions, first in the analysis; M11p (design 7.33,
// D212): and its fineEdges, before it
const M11G_OFF = { nebulaRetry: false, flatTopStar: false, discSizeRetry: false, markedDiscSky: false, markedVaneFew: false,
                   needSource: false, discSkyRetry: false };
const M11M_OFF = { centreForced: false, forcedGhostFit: false, centreFallback: false };
// (M11r, D240: and manualSizes, manualGhost and profileVanes false; M11s,
// D253: and costModel "frame"; M11t, D257: and fitOptions' nullOwnWeights
// and needChannel false, last)
const M11R_OFF = { manualSizes: false, manualGhost: false, profileVanes: false, costModel: "frame",
                   fitOptions: { fitTurn: false, reflectionEvidence: false, vanesFromProfile: false, vanesBeside: false, nullOwnWeights: false, needChannel: false }, sizeTries: false, brightScan: false, edgeSearch: false, jointFollows: false, sameSurfaces: false, ghostLevel: false, ghostPair: false, markedEvidence: false };
const M11L = o => Object.assign( o, { analysis: Object.assign( { fineEdges: false, edgeSuggestions: false, vaneAmount: false }, o.analysis || {} ) }, M11M_OFF, M11R_OFF );

Test( "regressionM11d: MLRRegressionOptions( \"m11d\" ) switches nothing of M11e (commit 49d23b9), only M11g's three; the pipeline's removal reports no floor without one", () =>
{
   const o = { factor: 2, interiorReach: "auto", analysis: { pairRule: true } };
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11d", o ) ), JSON.stringify( M11L( Object.assign( {}, o, M11G_OFF ) ) ) );
   assert.ok( P.MLRRegressionOptions( "m11d", o ) !== o, "a copy" );
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11d" ) ), JSON.stringify( M11L( Object.assign( {}, M11G_OFF ) ) ) );
   // m11c still switches the revision 8.12 paths off
   assert.equal( P.MLRRegressionOptions( "m11c", {} ).interiorReach, 0 );
} );

// ----------------------------------------------------------------------------
// M11f: a floor per reflection (design 7.27, "A floor per reflection"; the
// revision 8.14 rows of design 9.1). The pair scene: orders (2,0) and (3,0)
// of one lattice, overlapping over about 220 px, the sky under the second
// 0.3 sigma brighter. "Hard" tests fail when the values are ignored.
// ----------------------------------------------------------------------------

// clean sky left of the pair's first disc
const AREA_PAIR = [ 16, 200, 176, 584 ];

/*
 * An adjust with the floor (area, level, Follow) and the values given per
 * order key ({ "2,0": 0.3 }).
 */
function WithValues( floor, values, extra )
{
   const entries = {};
   for ( const key in values || {} )
      entries[key] = { floor: values[key] };
   const out = { reflections: (Object.keys( entries ).length > 0) ? { S1: entries } : {} };
   if ( floor !== undefined )
      out.floor = floor;
   return Object.assign( out, extra || {} );
}

/*
 * The offsets v( q, c ) of a plan's floor (MLRFloorOffsets() on the grid of
 * MLRFloorPrepare()), with the prepared floor and the reflections.
 */
function Offsets( F, adjust )
{
   const plan = Plan( F, adjust );
   const prepared = P.MLRFloorPrepare( plan, F.scene.composite, F.W, F.H, plan.adjust.floor, { skyModels: F.sky } );
   const list = P.MLRFloorReflections( plan );
   const owns = list.map( r => P.MLRFloorOwn( plan, prepared.grid, r ) );
   return { plan, prepared, list, owns, v: P.MLRFloorOffsets( prepared.grid, plan, list, owns ) };
}

/*
 * One order alone at full resolution (the layer function with only).
 */
function Own( F, plan, order )
{
   return P.MLRRenderLatticeLayer( plan, P.MLRNewTile( 0, 0, F.W, F.H, 1 ), { only: { kind: "disc", item: 0, order } } )[0];
}

/*
 * The pixels within d px (Chebyshev) of where a is not 0.
 */
function Dilated( F, a, d )
{
   const rows = new Uint8Array( F.W*F.H );
   for ( let y = 0; y < F.H; ++y )
   {
      let last = -1e9;
      for ( let x = 0; x < F.W; ++x )
      {
         if ( a[y*F.W + x] !== 0 )
            last = x;
         if ( x - last <= d )
            rows[y*F.W + x] = 1;
      }
      last = 1e9;
      for ( let x = F.W - 1; x >= 0; --x )
      {
         if ( a[y*F.W + x] !== 0 )
            last = x;
         if ( last - x <= d )
            rows[y*F.W + x] = 1;
      }
   }
   const near = new Uint8Array( F.W*F.H );
   for ( let y = 0; y < F.H; ++y )
      for ( let x = 0; x < F.W; ++x )
         if ( rows[y*F.W + x] )
            for ( let yy = Math.max( 0, y - d ); yy <= Math.min( F.H - 1, y + d ); ++yy )
               near[yy*F.W + x] = 1;
   return near;
}

Test( "reflFloorOff (M11f): a value of 0, values with the floor off or without an area: as without them, bit for bit; an entry that holds only floor draws the layers and the outline bit for bit", () =>
{
   const F = Fixture( { pair: true } );
   const floor = { area: AREA_PAIR, follow: 0 };
   const plain = Apply( F, { floor } );
   // values of 0 are not stored: nothing of M11f runs
   const zero = Plan( F, WithValues( floor, { "2,0": 0, "3,0": 0 } ) );
   assert.equal( P.MLRFloorReflections( zero ).length, 0 );
   assert.equal( P.MLRFloorOffsets( null, zero, [], [] ), null );
   Identical( Apply( F, WithValues( floor, { "2,0": 0 } ) ).channels[0], plain.channels[0], "a value of 0" );
   // the floor off, or no area: the values change nothing
   const none = Apply( F, {}, { floor: null } );
   for ( const adjust of [ WithValues( Object.assign( {}, floor, { on: 0 } ), { "3,0": 0.3 } ), WithValues( undefined, { "3,0": 0.3 } ) ] )
   {
      const r = Apply( F, adjust );
      Identical( r.channels[0], none.channels[0], JSON.stringify( adjust ) );
      assert.equal( r.lifted, 0 );
   }
   // an entry that holds only floor: the layers and the outline as without it
   const tile = P.MLRNewTile( 0, 0, F.W, F.H, 1 );
   const a = P.MLRCorrectionLayers( Plan( F, {} ), tile );
   const b = P.MLRCorrectionLayers( Plan( F, WithValues( floor, { "2,0": 0.3, "3,0": -0.5 } ) ), tile );
   Identical( b.lattice[0], a.lattice[0], "the lattice layer" );
   assert.ok( a.ghost === null && b.ghost === null );
   const small = P.MLRNewTile( 0, 0, F.W/4, F.H/4, 4 );
   Identical( P.MLROutlineMap( Plan( F, WithValues( floor, { "2,0": 0.3 } ) ), small ).edges, P.MLROutlineMap( Plan( F, {} ), small ).edges,
              "the outline" );
} );

Test( "reflFloorAlone (M11f, hard): darkRing's disc at +0.30, level -0.10, equals level +0.20 with no value within 1e-5 sigma wherever the correction is above 1 % of the disc", () =>
{
   const F = Fixture();
   const a = F.scene.truth.amplitude;
   const plain = Apply( F, {}, { floor: null } );
   for ( const follow of [ 1, 0 ] )
   {
      const withValue = Apply( F, WithValues( { area: AREA_LEFT, offset: -0.1, follow }, { "1,0": 0.3 } ) );
      const level = Apply( F, { floor: { area: AREA_LEFT, offset: 0.2, follow } } );
      assert.ok( level.lifted > 1000, "lifted " + level.lifted );
      let worst = 0;
      let n = 0;
      for ( let q = 0; q < F.W*F.H; ++q )
         if ( plain.model[0][q] > 0.01*a )
         {
            worst = Math.max( worst, Math.abs( withValue.channels[0][q] - level.channels[0][q] )/F.sigma );
            ++n;
         }
      assert.ok( n > 100000 && worst <= 1e-5, "follow " + follow + ": " + n + " px, worst " + worst + " sigma" );
   }
} );

Test( "reflFloorPair (M11f, hard): a flat floor from the first disc's sky; the second disc at 0 is not lifted, at +0.30 its ring comes to its floor; nothing changes more than 32 px from it", () =>
{
   const F = Fixture( { pair: true } );
   const floor = { area: AREA_PAIR, follow: 0 };
   // each disc's ring cells, at half of that disc's own largest excess (the
   // outer disc is stretched more, so its excess is larger)
   const g16 = P.MLRFloorNewGrid( F.W, F.H, 16 );
   const model = P.MLRRenderLatticeLayer( Plan( F, {} ), g16.tile )[0];
   const truth = P.MLRDisplayBlockMeans( F.scene.truth.layer, F.W, F.H, 16 );
   const amp = F.scene.truth.amplitude;
   const RingOf = side =>
   {
      const sel = [];
      for ( let q = 0; q < model.length; ++q )
         if ( side( 16*((q % g16.GW) + 0.5) ) )
            sel.push( q );
      let top = 0;
      for ( const q of sel )
         top = Math.max( top, model[q]/amp - truth[q] );
      return sel.filter( q => model[q]/amp - truth[q] >= 0.5*top );
   };
   const cells = { GW: g16.GW };
   const second = RingOf( x => x > F.scene.truth.overlap[1] + 32 );
   const first = RingOf( x => x < F.scene.truth.overlap[0] - 32 );
   assert.ok( second.length > 20 && first.length > 20, second.length + " / " + first.length + " ring cells" );
   const plain = Apply( F, {}, { floor: null } );
   const S0 = Smooth( F, plain.channels[0] );
   const at0 = Apply( F, WithValues( floor, {} ) );
   const S1 = Smooth( F, at0.channels[0] );
   const o = Offsets( F, WithValues( floor, { "3,0": 0.3 } ) );
   const up = Apply( F, WithValues( floor, { "3,0": 0.3 } ) );
   const S2 = Smooth( F, up.channels[0] );
   const Fq = o.prepared.map.F[0];
   // at 0: the first ring comes to the floor; the second lies above it and stays
   const firstAt0 = Median( first.map( q => (S1[q] - Fq[q])/F.sigma ) );
   const secondBefore = Median( second.map( q => (S0[q] - Fq[q])/F.sigma ) );
   const secondRise0 = Median( second.map( q => (S1[q] - S0[q])/F.sigma ) );
   assert.ok( Math.abs( firstAt0 ) <= 0.05, "the first ring about the floor: " + firstAt0 );
   assert.ok( secondRise0 <= 0.01, "the second ring at 0 rose by " + secondRise0 );
   // at +0.30: the second ring comes to its own floor
   const secondUp = Median( second.map( q => (S2[q] - Fq[q])/F.sigma ) );
   assert.ok( secondBefore < -0.04 && Math.abs( secondUp ) <= 0.05, "the second ring about its floor: " + secondBefore + " -> " + secondUp );
   // its level is the area's + 0.20, the first disc's the area's - 0.10
   const area = o.prepared.stats.channels[0];
   assert.ok( Math.abs( (Fq[second[0]] - area.median)/area.sigma - 0.2 ) < 1e-9, "the level under the second disc" );
   assert.ok( Math.abs( (Fq[first[0]] - area.median)/area.sigma + 0.1 ) < 1e-9, "the level under the first disc" );
   // nothing more than 32 px from the second disc's footprint changes
   const near = Dilated( F, Own( F, o.plan, "3,0" ), 32 );
   let changed = 0;
   for ( let q = 0; q < F.W*F.H; ++q )
      if ( !Object.is( up.channels[0][q], at0.channels[0][q] ) )
      {
         if ( !near[q] )
            assert.fail( "pixel (" + (q % F.W) + ", " + Math.floor( q/F.W ) + ") changed more than 32 px from the second disc" );
         ++changed;
      }
   assert.ok( changed > 1000, changed + " px changed" );
   // the read-out and the report line
   assert.ok( o.prepared.report.lines.includes( "1 reflection has its own floor value (+0.30)." ), o.prepared.report.lines.join( " | " ) );
   const line = P.MLRFloorReportLines( o.prepared.report )[0];
   assert.ok( line.endsWith( "; 1 reflection with its own floor value (+0.30)" ), line );
   console.log( "      the second ring about its floor: " + secondBefore.toFixed( 3 ) + " (at 0, risen " + secondRise0.toFixed( 4 ) +
                ") -> " + secondUp.toFixed( 3 ) + " sigma at +0.30; the first " + firstAt0.toFixed( 3 ) + "; " + changed + " px changed" );
} );

Test( "reflFloorSeam (M11f, hard): values +0.30 and -0.30 mix across the overlap without a step; both at +0.30 the overlap is as one level at +0.20", () =>
{
   const F = Fixture( { pair: true } );
   const o = Offsets( F, WithValues( { area: AREA_PAIR, follow: 0 }, { "2,0": 0.3, "3,0": -0.3 } ) );
   const v = o.v[0];
   const GW = o.prepared.grid.GW;
   const At = ( own, q ) =>
   {
      const i = q % GW;
      const j = (q - i)/GW;
      if ( i < own.i0 || i > own.i1 || j < own.j0 || j > own.j1 )
         return 0;
      return own.w[0][(j - own.j0)*(own.i1 - own.i0 + 1) + i - own.i0];
   };
   const a = F.scene.truth.amplitude;
   const Both = q => At( o.owns[0], q ) > 0.05*a && At( o.owns[1], q ) > 0.05*a;
   let overlap = 0;
   let step = 0;
   let lo = Infinity;
   let hi = -Infinity;
   for ( let q = 0; q < v.length; ++q )
   {
      assert.ok( v[q] >= -0.3 && v[q] <= 0.3, "v within the values at " + q + ": " + v[q] );
      if ( Both( q ) )
      {
         ++overlap;
         lo = Math.min( lo, v[q] );
         hi = Math.max( hi, v[q] );
         if ( (q % GW) + 1 < GW && Both( q + 1 ) )
            step = Math.max( step, Math.abs( v[q + 1] - v[q] ) );
      }
   }
   assert.ok( overlap > 50, overlap + " overlap cells" );
   assert.ok( lo > -0.3 && hi < 0.3 && hi - lo > 0.2, "the overlap mixes the values: " + lo + " ... " + hi );
   assert.ok( step <= 0.3, "the largest step between neighbouring overlap cells " + step + " (half the difference: 0.3)" );
   // both +0.30: as one level +0.20 with no value, the overlap included
   const both = Apply( F, WithValues( { area: AREA_PAIR, offset: -0.1, follow: 0 }, { "2,0": 0.3, "3,0": 0.3 } ) );
   const level = Apply( F, { floor: { area: AREA_PAIR, offset: 0.2, follow: 0 } } );
   const plain = Apply( F, {}, { floor: null } );
   let worst = 0;
   for ( let q = 0; q < F.W*F.H; ++q )
      if ( plain.model[0][q] > 0.01*a )
         worst = Math.max( worst, Math.abs( both.channels[0][q] - level.channels[0][q] )/F.sigma );
   assert.ok( worst <= 1e-5, "both at +0.30 against level +0.20: " + worst + " sigma" );
   console.log( "      " + overlap + " overlap cells: v " + lo.toFixed( 3 ) + " ... " + hi.toFixed( 3 ) + ", largest step " + step.toFixed( 3 ) );
} );

Test( "reflFloorStrips (M11f, hard): with values, strips of 37, 64 and 128 rows and one strip are bit for bit equal, flat and with Follow; a 1:1 tile equals Apply; the levels differ by v sigmaA", () =>
{
   const F = Fixture( { pair: true } );
   for ( const follow of [ 0, 1 ] )
   {
      const adjust = WithValues( { area: AREA_PAIR, follow }, { "2,0": -0.2, "3,0": 0.4 } );
      const one = Apply( F, adjust, { stripRows: F.H } );
      assert.ok( one.lifted > 0 );
      for ( const rows of [ 37, 64, 128 ] )
      {
         const r = Apply( F, adjust, { stripRows: rows } );
         Identical( r.channels[0], one.channels[0], "follow " + follow + ", " + rows + "-row strips" );
         assert.equal( r.lifted, one.lifted );
      }
      // the levels: those without values plus v sigmaA
      const o = Offsets( F, adjust );
      const plain = P.MLRFloorLevels( o.prepared.grid, o.prepared.stats, -0.1, follow === 1 );
      const sigma = o.prepared.stats.channels[0].sigma;
      let worst = 0;
      for ( let q = 0; q < o.v[0].length; ++q )
         worst = Math.max( worst, Math.abs( o.prepared.map.F[0][q] - plain.F[0][q] - o.v[0][q]*sigma )/sigma );
      assert.ok( worst < 1e-9, "follow " + follow + ": levels off by " + worst );
      // a 1:1 tile across the overlap equals Apply
      const x0 = 700;
      const y0 = 250;
      const tw = 300;
      const th = 120;
      const tile = P.MLRNewTile( x0, y0, tw, th, 1 );
      const samples = [ new Float32Array( tw*th ) ];
      for ( let j = 0; j < th; ++j )
         for ( let i = 0; i < tw; ++i )
            samples[0][j*tw + i] = F.scene.composite[0][(y0 + j)*F.W + x0 + i];
      const comp = P.MLRComposeCorrection( o.plan, samples, P.MLRCorrectionLayers( o.plan, tile ), tile,
                                           { skyModels: F.sky, floor: o.prepared.map } );
      for ( let j = 0; j < th; ++j )
         for ( let i = 0; i < tw; ++i )
            if ( !Object.is( comp.out[0][j*tw + i], one.channels[0][(y0 + j)*F.W + x0 + i] ) )
               assert.fail( "follow " + follow + ": the tile differs from Apply at (" + i + ", " + j + ")" );
      assert.ok( comp.lifted > 100, "the tile lifts " + comp.lifted );
   }
}, { slow: true } );

Test( "reflFloorKinds (M11f): a ghost's value mixes with a disc's; copies share it; a red-only lattice leaves green and blue; a negative ghost amount and an own amount of 0 give no weight", () =>
{
   const F = Fixture();
   // a ghost over the disc's right side (drawn by the model only)
   const ghost = { id: "S1G1", sourceId: "S1", R0: 200, centre: { x: 760, y: 384 }, epsilon: 0, vanes: null, gradient: 0,
                   perChannel: [ { channel: 0, radius: 200, edgeWidth: 20, amplitude: F.scene.truth.amplitude, accepted: true } ],
                   selected: true, accepted: true, forced: false, enabled: true };
   const source = { id: "S1", x: 760, y: 384, rCore: 0, ghosts: [ ghost ], halo: null };
   const GOffsets = adjust =>
   {
      const plan = P.MLRRemovalPlan( [ F.L ], F.W, F.H, 1, { sources: [ source ], adjust: P.MLRNewAdjust( adjust ) } );
      const prepared = P.MLRFloorPrepare( plan, F.scene.composite, F.W, F.H, plan.adjust.floor, { skyModels: F.sky } );
      const list = P.MLRFloorReflections( plan );
      const owns = list.map( r => P.MLRFloorOwn( plan, prepared.grid, r ) );
      return { plan, prepared, list, owns, v: P.MLRFloorOffsets( prepared.grid, plan, list, owns ) };
   };
   const floor = { area: AREA_LEFT, follow: 0 };
   const g = GOffsets( { floor, reflections: { S1: { G200: { floor: 0.3 } } } } );
   assert.equal( g.list.length, 1 );
   assert.ok( g.list[0].kind === "ghost" && g.list[0].key === "G200" && g.list[0].v === 0.3, JSON.stringify( g.list ) );
   const found = P.MLRFloorFindReflection( g.plan, "S1", "G201" );
   assert.ok( found !== null && found.kind === "ghost" && found.v === 0.3, "found within 2 px" );
   assert.equal( P.MLRFloorFindReflection( g.plan, "S1", "1,0" ).v, 0 );
   assert.equal( P.MLRFloorFindReflection( g.plan, "S2", "1,0" ), null );
   // where both draw, v lies strictly between 0 and +0.30; the ghost alone, +0.30
   const grid = g.prepared.grid;
   const L = grid.layers.lattice[0];
   const G = grid.layers.ghost[0];
   const amp = F.scene.truth.amplitude;
   let mixed = 0;
   let alone = 0;
   for ( let q = 0; q < L.length; ++q )
   {
      if ( L[q] > 0.2*amp && G[q] > 0.2*amp )
      {
         assert.ok( g.v[0][q] > 0 && g.v[0][q] < 0.3, "mixed at " + q + ": " + g.v[0][q] );
         ++mixed;
      }
      // alone: no disc in the cell's 3 x 3 neighbourhood (the kernel's reach)
      let disc = false;
      const i = q % grid.GW;
      const j = (q - i)/grid.GW;
      for ( let jj = Math.max( 0, j - 1 ); jj <= Math.min( grid.GH - 1, j + 1 ) && !disc; ++jj )
         for ( let ii = Math.max( 0, i - 1 ); ii <= Math.min( grid.GW - 1, i + 1 ) && !disc; ++ii )
            disc = L[jj*grid.GW + ii] !== 0;
      if ( !disc && G[q] > 0.2*amp )
      {
         assert.ok( Math.abs( g.v[0][q] - 0.3 ) < 1e-6, "the ghost alone at " + q + ": " + g.v[0][q] );
         ++alone;
      }
   }
   assert.ok( mixed > 20, mixed + " mixed cells, " + alone + " alone" );
   // a negative ghost amount: no weight
   const neg = GOffsets( { ghostAmount: -1, floor, reflections: { S1: { G200: { floor: 0.3 } } } } );
   assert.ok( neg.v[0].every( x => x === 0 ), "ghost amount -1" );
   // an own amount of 0: nothing drawn, no weight
   const z = Offsets( F, { floor, reflections: { S1: { "1,0": { floor: 0.3, amount: 0 } } } } );
   assert.ok( z.owns[0].i1 < z.owns[0].i0 && z.v[0].every( x => x === 0 ), "own amount 0" );
   // copies: the value acts under both
   const LC = Object.assign( {}, F.L, { copies: [ { dx: 60, dy: 0, weight: 0.4 } ] } );
   const cPlan = P.MLRRemovalPlan( [ LC ], F.W, F.H, 1, { adjust: P.MLRNewAdjust( WithValues( floor, { "1,0": 0.3 } ) ) } );
   const cPrep = P.MLRFloorPrepare( cPlan, F.scene.composite, F.W, F.H, cPlan.adjust.floor, { skyModels: F.sky } );
   const cList = P.MLRFloorReflections( cPlan );
   const cv = P.MLRFloorOffsets( cPrep.grid, cPlan, cList, cList.map( r => P.MLRFloorOwn( cPlan, cPrep.grid, r ) ) )[0];
   const cL = cPrep.grid.layers.lattice[0];
   let edge = 0;
   for ( let q = 0; q < cL.length; ++q )
      if ( cL[q] > 0 )
      {
         assert.ok( Math.abs( cv[q] - 0.3 ) < 1e-6, "copies at " + q + ": " + cv[q] );
         if ( 16*((q % cPrep.grid.GW) + 0.5) > 512 + 340 )
            ++edge;
      }
   assert.ok( edge > 10, edge + " cells of the second copy's edge" );
   // a red-only lattice: green and blue bit for bit as without the value
   const FC = Fixture( { colour: true } );
   const cWith = Apply( FC, WithValues( { area: AREA_LEFT }, { "1,0": 0.3 } ) );
   const cWithout = Apply( FC, { floor: { area: AREA_LEFT } } );
   Identical( cWith.channels[1], cWithout.channels[1], "green" );
   Identical( cWith.channels[2], cWithout.channels[2], "blue" );
   let red = 0;
   for ( let q = 0; q < cWith.channels[0].length; ++q )
      if ( cWith.channels[0][q] !== cWithout.channels[0][q] )
         ++red;
   assert.ok( red > 1000, "red changed in " + red + " px" );
} );

Test( "regressionM11e: MLRRegressionOptions( \"m11e\" ) switches nothing of M11f (commit d2463f0), only M11g's three", () =>
{
   const o = { factor: 2, interiorReach: "auto", analysis: { pairRule: true } };
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11e", o ) ), JSON.stringify( M11L( Object.assign( {}, o, M11G_OFF ) ) ) );
   assert.ok( P.MLRRegressionOptions( "m11e", o ) !== o, "a copy" );
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11e" ) ), JSON.stringify( M11L( Object.assign( {}, M11G_OFF ) ) ) );
} );

Test( "regressionM11f: MLRRegressionOptions( \"m11f\" ) (commit 6df7c24) sets nebulaRetry, flatTopStar and discSizeRetry false below the caller's own, as every older level does", () =>
{
   const o = { factor: 2, nebulaRetry: true };
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11f" ) ), JSON.stringify( M11L( Object.assign( {}, M11G_OFF ) ) ) );
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11f", o ) ), JSON.stringify( M11L( { factor: 2, nebulaRetry: true, flatTopStar: false,
                                                                                               discSizeRetry: false, markedDiscSky: false,
                                                                                               markedVaneFew: false, needSource: false,
                                                                                               discSkyRetry: false } ) ) );
   assert.ok( P.MLRRegressionOptions( "m11f", o ) !== o, "a copy" );
   for ( const level of [ "m11c", "m11b", "m10e", "m9b", "m9", "m8" ] )
   {
      const r = P.MLRRegressionOptions( level, { flatTopStar: true } );
      assert.ok( r.nebulaRetry === false && r.discSizeRetry === false && r.flatTopStar === true && r.markedDiscSky === false &&
                 r.markedVaneFew === false && r.needSource === false && r.discSkyRetry === false && r.analysis.vaneAmount === false,
                 level );
   }
} );

Test( "regressionM11g: MLRRegressionOptions( \"m11g\" ) (commit e020c26) sets markedDiscSky false below the caller's own and keeps M11g's three", () =>
{
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11g" ) ), JSON.stringify( M11L( { markedDiscSky: false, markedVaneFew: false,
                                                                                          needSource: false, discSkyRetry: false } ) ) );
   const o = { factor: 2, nebulaRetry: true };
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11g", o ) ), JSON.stringify( M11L( { factor: 2, nebulaRetry: true, markedDiscSky: false,
                                                                                               markedVaneFew: false, needSource: false,
                                                                                               discSkyRetry: false } ) ) );
   assert.ok( P.MLRRegressionOptions( "m11g", o ) !== o, "a copy" );
   assert.equal( P.MLRRegressionOptions( "m11g", { markedDiscSky: true } ).markedDiscSky, true );
} );

Test( "regressionM11h: MLRRegressionOptions( \"m11h\" ) (commit 0066e74) sets markedVaneFew false below the caller's own and keeps M11h's paths", () =>
{
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11h" ) ), JSON.stringify( M11L( { markedVaneFew: false, needSource: false,
                                                                                          discSkyRetry: false } ) ) );
   const o = { factor: 2, nebulaRetry: true, markedDiscSky: true };
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11h", o ) ),
                 JSON.stringify( M11L( { factor: 2, nebulaRetry: true, markedDiscSky: true, markedVaneFew: false, needSource: false,
                                         discSkyRetry: false } ) ) );
   assert.ok( P.MLRRegressionOptions( "m11h", o ) !== o, "a copy" );
   assert.equal( P.MLRRegressionOptions( "m11h", { markedVaneFew: true } ).markedVaneFew, true );
} );

Test( "regressionM11j: MLRRegressionOptions( \"m11j\" ) (commit 666d53b) sets needSource false below the caller's own and keeps M11j's paths", () =>
{
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11j" ) ), JSON.stringify( M11L( { needSource: false, discSkyRetry: false } ) ) );
   const o = { factor: 2, nebulaRetry: true, markedDiscSky: true, markedVaneFew: true };
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11j", o ) ),
                 JSON.stringify( M11L( { factor: 2, nebulaRetry: true, markedDiscSky: true, markedVaneFew: true, needSource: false,
                                         discSkyRetry: false } ) ) );
   assert.ok( P.MLRRegressionOptions( "m11j", o ) !== o, "a copy" );
   assert.equal( P.MLRRegressionOptions( "m11j", { needSource: true } ).needSource, true );
} );

Test( "regressionM11k: MLRRegressionOptions( \"m11k\" ) (commit 5eeb1ac) sets discSkyRetry false below the caller's own and keeps M11k's paths", () =>
{
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11k" ) ), JSON.stringify( M11L( { discSkyRetry: false } ) ) );
   const o = { factor: 2, nebulaRetry: true, markedDiscSky: true, markedVaneFew: true, needSource: true };
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11k", o ) ),
                 JSON.stringify( M11L( { factor: 2, nebulaRetry: true, markedDiscSky: true, markedVaneFew: true, needSource: true,
                                         discSkyRetry: false } ) ) );
   assert.ok( P.MLRRegressionOptions( "m11k", o ) !== o, "a copy" );
   assert.equal( P.MLRRegressionOptions( "m11k", { discSkyRetry: true } ).discSkyRetry, true );
} );

Test( "regressionM11i: MLRRegressionOptions( \"m11i\" ) (commit 67e5638) sets the analysis's vaneAmount false and the retry's third step by itself (discSkyRetry true) below the caller's own and keeps M11i's paths", () =>
{
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11i" ) ), JSON.stringify( M11L( { discSkyRetry: true } ) ) );
   assert.equal( P.MLRRegressionOptions( "m11i", { discSkyRetry: "harder" } ).discSkyRetry, "harder" );
   const o = { factor: 2, discSkyRetry: true, analysis: { pairRule: true } };
   const r = P.MLRRegressionOptions( "m11i", o );
   assert.equal( JSON.stringify( r ), JSON.stringify( M11L( { factor: 2, discSkyRetry: true, analysis: { vaneAmount: false, pairRule: true } } ) ) );
   assert.ok( r !== o && r.analysis !== o.analysis && o.analysis.vaneAmount === undefined, "a copy" );
   assert.equal( P.MLRRegressionOptions( "m11i", { analysis: { vaneAmount: true } } ).analysis.vaneAmount, true );
} );

// ----------------------------------------------------------------------------
// EOF MLRFloor.test.js - Released 2026-12-02
