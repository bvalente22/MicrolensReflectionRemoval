// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRPreviewModel.test.js - Released 2026-11-30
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
 * Tests of the dialog's preview model (src/ui/MLRPreviewModel.js, milestone
 * M10; design 7.15 and 7.19). It is plain JavaScript over the core, so it
 * runs in Node: a detail tile at 1:1 equals what Apply writes there; amount
 * 0 leaves After equal to Before; a stretch change renders no layer and
 * composes nothing; one mapping for Before, After and Leftover (byte-equal
 * bitmaps at amount 0 and at w = 1); Removed ignores the Stretch row. The fit
 * is the scene's truth (no detection), so the tests are fast.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const U = PJSRNode.Load( path.join( ROOT, "src", "ui", "MLRPreviewModel.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;

let s_fixture = null;

/*
 * obstructedVanes with its true lattice as the accepted fit of source S1
 * and the sky models of its maps: the model source of a detected session.
 */
function Fixture()
{
   if ( s_fixture !== null )
      return s_fixture;
   const scene = S.MLRStandardScene( "obstructedVanes", { keepLayers: false } );
   const c = scene.truth.components.find( q => q.part === "lattice" );
   const star = scene.truth.star;
   const lattice = {
      id: "L1", K: c.K, s: c.s, discRadius: c.discRadius, epsilon: c.epsilon, vanes: c.vanes, gradient: c.gradient,
      band: c.band, bandShape: c.bandShape, phi: c.phi, maxOrder: c.maxOrder, edgeWidth: 3/scene.scale,
      patternCentre: { x: c.patternCentre.x, y: c.patternCentre.y },
      star: { x: star.x, y: star.y, rCore: star.rCore },
      accepted: true, enabled: true, sourceId: "S1",
      perChannel: [ { channel: 0, amplitudes: Float64Array.from( c.amplitudes[0] ), accepted: true } ]
   };
   const maps = U.MLRBuildMaps( scene.composite, scene.width, scene.height, 2 );
   const skyModels = U.MLRLocateSkyModels( maps );
   const result = {
      sources: [ { id: "S1", x: star.x, y: star.y, rCore: star.rCore, ghosts: [], halo: null } ],
      lattices: [ lattice ], located: { skyModels }
   };
   const source = { channels: scene.composite, width: scene.width, height: scene.height, result, pipeline: {} };
   s_fixture = { scene, source, result, skyModels };
   return s_fixture;
}

function SameArray( a, b, what )
{
   assert.equal( a.length, b.length, what + " length" );
   for ( let i = 0; i < a.length; ++i )
      if ( a[i] !== b[i] )
         throw new assert.AssertionError( { message: what + ": sample " + i + ": " + a[i] + " vs " + b[i] } );
}

Test( "MLRPreviewModel: a 1:1 detail tile equals what Apply writes there, at default and adjusted controls", () =>
{
   const F = Fixture();
   const W = F.scene.width;
   const H = F.scene.height;
   for ( const adjust of [ {}, { latticeAmount: 0.7, discScale: 1.03, softenEdges: 0.05, distortion: 0.1,
                                 nudges: { S1: { lattice: [ 1.25, -0.5 ] } } } ] )
   {
      const model = new U.MLRPreviewModel( F.source );
      model.setAdjust( adjust );
      const plan = U.MLRPipelineRemovalPlan( F.result.sources, F.result.lattices, W, H, 1, { adjust } );
      const applied = U.MLRApplyRemoval( F.scene.composite, W, H, plan, { skyModels: F.skyModels } ).channels[0];
      // a rectangle across the first-order discs
      const x0 = Math.round( F.result.sources[0].x ) - 150;
      const y0 = Math.round( F.result.sources[0].y ) - 120;
      const tw = 300;
      const th = 200;
      const grid = model.tile( x0, y0, tw, th, 1 );
      model.planes( grid, "After" );
      const want = new Float32Array( tw*th );
      for ( let j = 0; j < th; ++j )
         for ( let i = 0; i < tw; ++i )
            want[j*tw + i] = applied[(y0 + j)*W + x0 + i];
      SameArray( grid.after[0], want, "tile vs Apply (" + JSON.stringify( adjust ) + ")" );
      let changed = 0;
      for ( let q = 0; q < want.length; ++q )
         if ( want[q] !== grid.B[0][q] )
            ++changed;
      assert.ok( changed > 100, "the tile holds a correction: " + changed + " samples changed" );
   }
} );

Test( "MLRPreviewModel (M10f): with vane lines on the lattice (a Fresnel profile, arms moved) a 1:1 tile equals Apply, also under the three vane controls and Soften edges", () =>
{
   const F = Fixture();
   const W = F.scene.width;
   const H = F.scene.height;
   const L0 = F.result.lattices[0];
   const offsets = {};
   const placed = {};
   let k = 0;
   for ( const c of U.MLROrderClasses( L0.maxOrder ) )
      for ( const [ m, n ] of c.orders )
      {
         offsets[m + "," + n] = [ 0.02, -0.015, 0.01*((k%3) - 1), 0 ].map( v => v*((k%2) ? -1 : 1) );
         placed[m + "," + n] = [ true, true, true, false ];
         ++k;
      }
   const lattice = Object.assign( {}, L0, { vaneLines: { profile: { kind: "fresnel", u0: 0.3, wF: 0.05, blur: 0.01, wFSeed: 0.054 },
                                                         offsets, placed, blurUnplaced: 0.012, report: null } } );
   const result = Object.assign( {}, F.result, { lattices: [ lattice ] } );
   const source = Object.assign( {}, F.source, { result } );
   for ( const adjust of [ {}, { vaneStrength: 1.4, vaneWidth: 1.3, vaneAngle: 1.5, softenEdges: 0.04 } ] )
   {
      const model = new U.MLRPreviewModel( source );
      model.setAdjust( adjust );
      const plan = U.MLRPipelineRemovalPlan( result.sources, result.lattices, W, H, 1, { adjust } );
      const applied = U.MLRApplyRemoval( F.scene.composite, W, H, plan, { skyModels: F.skyModels } ).channels[0];
      const x0 = Math.round( result.sources[0].x ) - 150;
      const y0 = Math.round( result.sources[0].y ) - 120;
      const tw = 300;
      const th = 200;
      const grid = model.tile( x0, y0, tw, th, 1 );
      model.planes( grid, "After" );
      const want = new Float32Array( tw*th );
      for ( let j = 0; j < th; ++j )
         for ( let i = 0; i < tw; ++i )
            want[j*tw + i] = applied[(y0 + j)*W + x0 + i];
      SameArray( grid.after[0], want, "tile vs Apply with vane lines (" + JSON.stringify( adjust ) + ")" );
   }
   // the lines change the correction (the shadows are drawn on the second branch)
   const planA = U.MLRPipelineRemovalPlan( result.sources, result.lattices, W, H, 1, { adjust: {} } );
   const planB = U.MLRPipelineRemovalPlan( F.result.sources, F.result.lattices, W, H, 1, { adjust: {} } );
   const a = U.MLRApplyRemoval( F.scene.composite, W, H, planA, { skyModels: F.skyModels } ).channels[0];
   const b = U.MLRApplyRemoval( F.scene.composite, W, H, planB, { skyModels: F.skyModels } ).channels[0];
   let differ = 0;
   for ( let q = 0; q < a.length; ++q )
      if ( a[q] !== b[q] )
         ++differ;
   assert.ok( differ > 1000, differ + " samples differ" );
} );

Test( "MLRPreviewModel (D452): an image that was not searched: every view but Removed shows it as it is, Removed is empty, a tile and the contrast can be drawn", () =>
{
   const W = 180, H = 120;
   const channels = [ 0, 1, 2 ].map( c => Float32Array.from( { length: W*H }, ( _, q ) => 0.01*(c + 1) + 0.001*Math.sin( q*(c + 2) ) ) );
   const model = new U.MLRPreviewModel( U.MLRPreviewModelImage( channels, W, H ) );
   const tile = model.tile( 20, 10, 40, 30, 1 );
   const Shown = name => model.planes( tile, name ).planes;
   for ( const name of [ "Before", "After", "Leftover" ] )
      Shown( name ).forEach( ( P, c ) =>
      {
         for ( let j = 0; j < 30; ++j )
            for ( let i = 0; i < 40; ++i )
               assert.equal( P[j*40 + i], channels[c][(10 + j)*W + 20 + i], name );
      } );
   assert.ok( Shown( "Removed" ).every( P => P.every( v => !(v > 0) ) ), "Removed" );
   for ( const contrast of [ null, 50 ] )
   {
      const out = new Uint32Array( 40*30 );
      model.renderARGB( tile, "After", out, { slider: 25, custom: null, linked: false, channel: -1, starless: false, nebula: false, contrast } );
      assert.ok( out.every( v => (v >>> 24) === 255 ) && new Set( out ).size > 10, "contrast " + contrast );
   }
} );

Test( "MLRPreviewModel: both amounts 0 give After = Before, and byte-identical Before and After bitmaps", () =>
{
   const F = Fixture();
   const model = new U.MLRPreviewModel( F.source );
   model.setAdjust( { latticeAmount: 0, ghostAmount: 0 } );
   const g = model.overview;
   const n = g.tile.width*g.tile.height;
   model.planes( g, "After" );
   SameArray( g.after[0], g.B[0], "After at amount 0" );
   for ( const display of [ { slider: 25, linked: false }, { slider: 100, linked: false }, { slider: 60, linked: true } ] )
   {
      const a = new Uint32Array( n );
      const b = new Uint32Array( n );
      model.renderARGB( g, "Before", a, display );
      model.renderARGB( g, "After", b, display );
      SameArray( a, b, "bitmaps at slider " + display.slider );
   }
} );

Test( "MLRPreviewModel: a stretch change renders no layer and composes nothing; at w = 1 After and Leftover are one picture", () =>
{
   const F = Fixture();
   const model = new U.MLRPreviewModel( F.source );
   const g = model.overview;
   const n = g.tile.width*g.tile.height;
   const out = new Uint32Array( n );
   model.renderARGB( g, "After", out, { slider: 25 } );
   const before = Object.assign( {}, model.counters );
   const pictures = {};
   for ( const display of [ { slider: 0 }, { slider: 25 }, { slider: 50 }, { slider: 75 }, { slider: 100 },
                            { slider: 100, linked: true }, { custom: { c: -1.5, B: 0.5, w: 0.3 } } ] )
      for ( const view of [ "Before", "After", "Leftover", "Removed" ] )
      {
         const a = new Uint32Array( n );
         model.renderARGB( g, view, a, display );
         pictures[view + JSON.stringify( display )] = a;
      }
   assert.equal( model.counters.layers, before.layers, "layer renders" );
   assert.equal( model.counters.compose, before.compose, "compositions" );
   // at w = 1 (Strong, Extreme) After and Leftover are the same picture
   SameArray( pictures["After" + JSON.stringify( { slider: 75 } )], pictures["Leftover" + JSON.stringify( { slider: 75 } )], "w = 1" );
   // Removed does not change with the Stretch row
   SameArray( pictures["Removed" + JSON.stringify( { slider: 0 } )], pictures["Removed" + JSON.stringify( { slider: 100 } )], "Removed" );
   // an amount change composes again but renders no layer; a geometry change does both
   assert.equal( model.setAdjust( { latticeAmount: 0.5 } ), "amounts" );
   model.renderARGB( g, "After", out, { slider: 25 } );
   assert.equal( model.counters.layers, before.layers, "amount: no layer render" );
   assert.equal( model.counters.compose, before.compose + 1, "amount: one composition" );
   assert.equal( model.setAdjust( { latticeAmount: 0.5, discScale: 1.1 } ), "geometry" );
   model.renderARGB( g, "After", out, { slider: 25 } );
   assert.equal( model.counters.layers, before.layers + 1, "geometry: one layer render" );
} );

Test( "MLRPreviewModel: the display never touches the adjust, the plan or the fit", () =>
{
   const F = Fixture();
   const model = new U.MLRPreviewModel( F.source );
   model.setAdjust( { latticeAmount: 0.8 } );
   const json = U.MLRAdjustToJSON( model.adjust );
   const g = model.overview;
   const out = new Uint32Array( g.tile.width*g.tile.height );
   for ( const s of [ 0, 25, 100 ] )
      model.renderARGB( g, "After", out, { slider: s, linked: s === 100 } );
   assert.equal( U.MLRAdjustToJSON( model.adjust ), json );
   assert.ok( json.indexOf( "slider" ) < 0 && json.indexOf( "stretch" ) < 0 && json.indexOf( "linked" ) < 0, json );
} );

Test( "MLRPreviewModel: the pattern overlay is computed once per geometry; an amount change keeps it, a size change redraws it", () =>
{
   const F = Fixture();
   const model = new U.MLRPreviewModel( F.source );
   const g = model.overview;
   const n = g.tile.width*g.tile.height;
   const a = model.renderOutlineARGB( g, new Uint32Array( n ) );
   let drawn = 0;
   for ( let q = 0; q < n; ++q )
      if ( a[q] !== 0 )
      {
         ++drawn;
         assert.equal( a[q] >>> 24, 255, "an outline pixel is opaque" );
      }
   assert.ok( drawn > 50, "outline pixels " + drawn );
   assert.ok( model.outline( g ).centres.length > 0, "order centres" );
   model.outline( g );
   assert.equal( model.counters.outline, 1, "computed once" );
   model.setAdjust( { latticeAmount: 4.5 } );
   model.renderOutlineARGB( g, new Uint32Array( n ) );
   assert.equal( model.counters.outline, 1, "an amount change keeps the outline" );
   model.setAdjust( { latticeAmount: 4.5, discScale: 1.1 } );
   const b = model.renderOutlineARGB( g, new Uint32Array( n ) );
   assert.equal( model.counters.outline, 2, "a size change redraws it" );
   let differ = 0;
   for ( let q = 0; q < n; ++q )
      if ( (a[q] !== 0) !== (b[q] !== 0) )
         ++differ;
   assert.ok( differ > 20, "larger discs move the outline: " + differ + " pixels" );
} );

// ----------------------------------------------------------------------------
// M11e (design 7.27, D122, D123): the background floor in the preview
// ----------------------------------------------------------------------------

let s_ring = null;

/*
 * The darkRing scene with its model lattice as the fit of source S1.
 */
function RingFixture()
{
   if ( s_ring !== null )
      return s_ring;
   const scene = S.MLRStandardScene( "darkRing", {} );
   const L = scene.truth.lattice;
   const skyModels = U.MLRLocateSkyModels( U.MLRBuildMaps( scene.composite, scene.width, scene.height, 2 ) );
   const result = { sources: [ { id: "S1", x: L.star.x, y: L.star.y, rCore: 0, ghosts: [], halo: null } ], lattices: [ L ],
                    located: { skyModels } };
   s_ring = { scene, result, skyModels, source: { channels: scene.composite, width: scene.width, height: scene.height, result, pipeline: {} } };
   return s_ring;
}

Test( "floorPreview: a 1:1 tile with the floor on equals Apply; a level change renders no layer and makes one map and one composition; the geometry key ignores the floor; Leftover stays the model's", () =>
{
   const F = RingFixture();
   const W = F.scene.width;
   const H = F.scene.height;
   const floor = { area: [ 16, 200, 144, 584 ] };
   const model = new U.MLRPreviewModel( F.source );
   const keyBefore = model.m_GeometryKey( model.adjust );
   assert.equal( model.m_GeometryKey( U.MLRNewAdjust( { floor } ) ), keyBefore, "the geometry key with and without the floor" );
   assert.equal( model.setAdjust( { floor } ), "floor" );
   const plan = U.MLRPipelineRemovalPlan( F.result.sources, F.result.lattices, W, H, 1, { adjust: { floor } } );
   const applied = U.MLRApplyRemoval( F.scene.composite, W, H, plan, { skyModels: F.skyModels } );
   assert.ok( applied.lifted > 0 && applied.floor.used, "Apply lifts" );
   const x0 = 150;
   const y0 = 300;
   const tw = 200;
   const th = 160;
   const grid = model.tile( x0, y0, tw, th, 1 );
   model.planes( grid, "After" );
   const plain = U.MLRApplyRemoval( F.scene.composite, W, H, U.MLRPipelineRemovalPlan( F.result.sources, F.result.lattices, W, H, 1, {} ),
                                    { skyModels: F.skyModels } ).channels[0];
   let lifted = 0;
   for ( let j = 0; j < th; ++j )
      for ( let i = 0; i < tw; ++i )
      {
         const v = applied.channels[0][(y0 + j)*W + x0 + i];
         if ( grid.after[0][j*tw + i] !== v )
            assert.fail( "the tile differs from Apply at (" + i + ", " + j + ")" );
         if ( v !== plain[(y0 + j)*W + x0 + i] )
            ++lifted;
      }
   assert.ok( lifted > 100, "the tile shows the floor: " + lifted );
   // the read-out equals Apply's report
   const report = model.floorReport();
   assert.equal( JSON.stringify( report.lines ), JSON.stringify( applied.floor.lines ) );
   // a level change: no layer, one map, one composition of the overview
   model.planes( model.overview, "After" );
   const before = Object.assign( {}, model.counters );
   assert.equal( model.setAdjust( { floor: Object.assign( {}, floor, { offset: 0.2 } ) } ), "floor" );
   model.planes( model.overview, "After" );
   assert.equal( model.counters.layers, before.layers, "layers" );
   assert.equal( model.counters.floorGrid, before.floorGrid, "the floor grid" );
   assert.equal( model.counters.floor, before.floor + 1, "maps" );
   assert.equal( model.counters.compose, before.compose + 1, "compositions" );
   // Leftover is the model's: the same with the floor off
   const on = Float32Array.from( model.planes( model.overview, "Leftover" ).planes[0] );
   model.setAdjust( { floor: Object.assign( {}, floor, { on: 0 } ) } );
   const off = model.planes( model.overview, "Leftover" ).planes[0];
   for ( let q = 0; q < on.length; ++q )
      if ( on[q] !== off[q] )
         assert.fail( "Leftover changed with the floor at " + q );
   // an amount change makes the floor grid's After again, not its layers
   model.setAdjust( { latticeAmount: 0.8, floor } );
   model.planes( model.overview, "After" );
   assert.equal( model.counters.layers, before.layers, "an amount renders no layer" );
   assert.equal( model.counters.floorGrid, before.floorGrid + 1, "the floor grid's After again" );
   // refused: an area under 2,304 px gives no map
   model.setAdjust( { floor: { area: [ 16, 200, 56, 240 ] } } );
   assert.equal( model.floorMap(), null );
   assert.equal( model.floorReport().refused, "small" );
} );

// ----------------------------------------------------------------------------
// M11f (design 7.27, D130, D131): a floor per reflection in the preview
// ----------------------------------------------------------------------------

Test( "reflFloorKeys: a reflection's floor value renders no layer, makes one map and one composition, draws a reflection alone once; the 1:1 tile equals Apply; the selected reflection's share", () =>
{
   const scene = S.MLRStandardScene( "darkRing", { pair: true } );
   const W = scene.width;
   const H = scene.height;
   const L = scene.truth.lattice;
   const skyModels = U.MLRLocateSkyModels( U.MLRBuildMaps( scene.composite, W, H, 2 ) );
   const result = { sources: [ { id: "S1", x: L.star.x, y: L.star.y, rCore: 0, ghosts: [], halo: null } ], lattices: [ L ],
                    located: { skyModels } };
   const model = new U.MLRPreviewModel( { channels: scene.composite, width: W, height: H, result, pipeline: {} } );
   const floor = { area: [ 16, 200, 176, 584 ] };
   const With = values => ( { floor, reflections: { S1: values } } );
   assert.equal( model.setAdjust( { floor } ), "floor" );
   model.planes( model.overview, "After" );
   const before = Object.assign( {}, model.counters );
   // a first value: one map, one composition, the reflection drawn alone once
   assert.equal( model.setAdjust( With( { "3,0": { floor: 0.3 } } ) ), "floor" );
   model.planes( model.overview, "After" );
   assert.equal( model.counters.layers, before.layers, "layers" );
   assert.equal( model.counters.floorGrid, before.floorGrid, "the floor grid" );
   assert.equal( model.counters.floor, before.floor + 1, "maps" );
   assert.equal( model.counters.compose, before.compose + 1, "compositions" );
   assert.equal( model.counters.floorOwn, before.floorOwn + 1, "drawn alone" );
   // the value changed again: no new drawing
   assert.equal( model.setAdjust( With( { "3,0": { floor: 0.4 } } ) ), "floor" );
   model.planes( model.overview, "After" );
   assert.equal( model.counters.layers, before.layers );
   assert.equal( model.counters.floor, before.floor + 2 );
   assert.equal( model.counters.compose, before.compose + 2 );
   assert.equal( model.counters.floorOwn, before.floorOwn + 1, "kept" );
   // the geometry key ignores the values
   assert.equal( model.m_GeometryKey( U.MLRNewAdjust( With( { "3,0": { floor: 0.4 } } ) ) ), model.m_GeometryKey( U.MLRNewAdjust( {} ) ) );
   // a 1:1 tile across the overlap equals Apply
   const plan = U.MLRPipelineRemovalPlan( result.sources, result.lattices, W, H, 1, { adjust: With( { "3,0": { floor: 0.4 } } ) } );
   const applied = U.MLRApplyRemoval( scene.composite, W, H, plan, { skyModels } );
   const x0 = 700;
   const y0 = 250;
   const tw = 300;
   const th = 120;
   const grid = model.tile( x0, y0, tw, th, 1 );
   model.planes( grid, "After" );
   for ( let j = 0; j < th; ++j )
      for ( let i = 0; i < tw; ++i )
         if ( grid.after[0][j*tw + i] !== applied.channels[0][(y0 + j)*W + x0 + i] )
            assert.fail( "the tile differs from Apply at (" + i + ", " + j + ")" );
   // the read-out equals Apply's report, with its line for the values
   const report = model.floorReport();
   assert.equal( JSON.stringify( report.lines ), JSON.stringify( applied.floor.lines ) );
   assert.ok( report.lines.includes( "1 reflection has its own floor value (+0.40)." ), report.lines.join( " | " ) );
   // the selected reflection: its value, the level and its share left in
   const r3 = model.floorReflection( "S1", "3,0" );
   assert.ok( r3 !== null && r3.value === 0.4 && r3.offset === -0.1 && r3.share > 0 && r3.share < 1, JSON.stringify( r3 ) );
   assert.equal( model.counters.floorOwn, before.floorOwn + 1, "the selected one was drawn already" );
   const r2 = model.floorReflection( "S1", "2,0" );
   assert.ok( r2 !== null && r2.value === 0 && r2.share >= 0 && r2.share < 1, JSON.stringify( r2 ) );
   assert.equal( model.counters.floorOwn, before.floorOwn + 2, "the other one drawn once for its share" );
   model.floorReflection( "S1", "2,0" );
   assert.equal( model.counters.floorOwn, before.floorOwn + 2 );
   assert.equal( model.floorReflection( "S1", "5,0" ), null, "an order the plan does not draw" );
   // the value raises the second disc's share left in
   model.setAdjust( With( {} ) );
   const r3at0 = model.floorReflection( "S1", "3,0" );
   assert.ok( r3.share > r3at0.share, "share " + r3at0.share + " -> " + r3.share );
   // a geometry change draws it alone again
   model.setAdjust( Object.assign( With( { "3,0": { floor: 0.4 } } ), { discScale: 1.02 } ) );
   model.planes( model.overview, "After" );
   assert.ok( model.counters.floorOwn >= before.floorOwn + 3 && model.counters.layers > before.layers );
   // the floor off: null
   model.setAdjust( { floor: Object.assign( {}, floor, { on: 0 } ), reflections: { S1: { "3,0": { floor: 0.4 } } } } );
   assert.equal( model.floorReflection( "S1", "3,0" ), null );
   console.log( "      the second disc's share left in: " + (100*r3at0.share).toFixed( 1 ) + " % at 0, " + (100*r3.share).toFixed( 1 ) +
                " % at +0.40; the first's " + (100*r2.share).toFixed( 1 ) + " %" );
} );

Test( "reflVaneKeys (M11j, D161): a reflection's vane value answers as its slope does; one lattice layer drawn per change, no fit; nothing of the floor made with it off, the floor's block means kept with it on", () =>
{
   const F = Fixture();
   const model = new U.MLRPreviewModel( F.source );
   const lattice = F.result.lattices[0];
   const K = lattice.K;
   const amplitudes = Float64Array.from( lattice.perChannel[0].amplitudes );
   model.planes( model.overview, "After" );
   const slope = model.setAdjust( { reflections: { S1: { "1,0": { slope: 0.2, slopeAngle: 30 } } } } );
   model.setAdjust( {} );
   model.planes( model.overview, "After" );
   const before = Object.assign( {}, model.counters );
   const after0 = Float32Array.from( model.overview.after[0] );
   const kind = model.setAdjust( { reflections: { S1: { "1,0": { vane: 0.5 } } } } );
   assert.equal( kind, slope, "answers as a slope" );
   assert.equal( kind, "geometry" );
   model.planes( model.overview, "After" );
   assert.equal( model.counters.layers, before.layers + 1, "one layer drawn" );
   assert.equal( model.counters.compose, before.compose + 1 );
   for ( const k of [ "floor", "floorGrid", "floorOwn" ] )
      assert.equal( model.counters[k], before[k], "nothing of the floor: " + k );
   assert.ok( model.overview.after[0].some( ( v, q ) => v !== after0[q] ), "the After changed" );
   // changed again: one more layer
   assert.equal( model.setAdjust( { reflections: { S1: { "1,0": { vane: 0.7 } } } } ), "geometry" );
   model.planes( model.overview, "After" );
   assert.equal( model.counters.layers, before.layers + 2 );
   // no fit: the result is as it was
   assert.ok( F.result.lattices[0] === lattice && lattice.K === K );
   assert.ok( lattice.perChannel[0].amplitudes.every( ( v, j ) => v === amplitudes[j] ) );
   // with the floor on: its block means are made once and kept
   const floor = { area: [ 16, 16, 144, 144 ] };
   model.setAdjust( { floor } );
   model.planes( model.overview, "After" );
   const grid = model.floor.grid;
   const means = grid.B;
   assert.ok( Array.isArray( means ) && means.length === 1 );
   model.setAdjust( { floor, reflections: { S1: { "1,0": { vane: 0.3 } } } } );
   model.planes( model.overview, "After" );
   assert.ok( model.floor.grid === grid && model.floor.grid.B === means, "the floor's block means kept" );
} );

// ----------------------------------------------------------------------------
// D302 (design 7.43): the picture stays as it is while a value changes
// ----------------------------------------------------------------------------

/*
 * The layers a grid holds against those of a whole render at the model's
 * adjust, sample for sample.
 */
function AssertExactLayers( model, grid, what )
{
   const whole = U.MLRCorrectionLayers( model.plan, grid.tile );
   for ( let c = 0; c < model.nc; ++c )
   {
      SameArray( grid.layers.lattice[c], whole.lattice[c], what + ": the lattice layer" );
      if ( whole.ghost !== null )
         SameArray( grid.layers.ghost[c], whole.ghost[c], what + ": the ghost layer" );
   }
}

Test( "steadyBoxes (D302): a change of single reflections draws their boxes alone, and the layers are those of a whole render, on the overview and on a tile, for every value a reflection has, for stacked ones and their Blur, and back to none", () =>
{
   const F = Fixture();
   const model = new U.MLRPreviewModel( F.source, { overviewFactor: 2 } );
   const star = F.scene.truth.star;
   const x0 = Math.max( 0, Math.floor( star.x ) - 260 );
   const y0 = Math.max( 0, Math.floor( star.y ) - 200 );
   const grids = [ model.overview, model.tile( x0, y0, Math.min( 520, F.scene.width - x0 ), Math.min( 400, F.scene.height - y0 ), 1 ) ];
   for ( const g of grids )
      model.planes( g, "After" );
   const Ref = ( values, more ) => Object.assign( { reflections: { S1: values } }, more || {} );
   const R = F.result.lattices[0].discRadius;
   const Stack = orders => ( { stacks: { S1: { copies: [ [ 0, 0, 0.5 ], [ 0.2*R, -0.1*R, 0.3 ], [ -0.1*R, 0.2*R, 0.2 ] ], hole: [ 0.3, 0.05, 0, 0 ],
                                               outer: [ 1, 0.05 ], orders } } } );
   const steps = [
      [ "slope", Ref( { "1,0": { slope: 0.3, slopeAngle: 40 } } ) ],
      [ "amount", Ref( { "1,0": { amount: 0.5 } } ) ],
      [ "amount 0", Ref( { "1,0": { amount: 0 } } ) ],
      [ "nudge", Ref( { "1,0": { nudge: [ 23, -17 ] } } ) ],
      [ "nudged further", Ref( { "1,0": { nudge: [ -31, 40 ] } } ) ],
      [ "edge", Ref( { "1,0": { edge: 0.05, soft: 0.1, rim: 0.6, hole: [ 6, -4 ] } } ) ],
      [ "shape and vane", Ref( { "1,0": { bowl: 0.3, saddle: 0.2, saddleAngle: 30, vane: 0.4 } } ) ],
      [ "another", Ref( { "0,1": { edge: -0.05, vane: 2 }, "1,0": { bowl: 0.3 } } ) ],
      [ "two stacked", Ref( { "0,1": { edge: -0.05 } }, Stack( [ "0,1", "1,0" ] ) ) ],
      [ "Blur softer", Ref( { "1,0": { blur: 0.8 } }, Stack( [ "0,1", "1,0" ] ) ) ],
      [ "Blur sharper", Ref( { "1,0": { blur: -1 } }, Stack( [ "0,1", "1,0" ] ) ) ],
      [ "one unticked", Ref( { "1,0": { blur: -1 } }, Stack( [ "0,1" ] ) ) ],
      [ "none", {} ]
   ];
   const ONE = steps.slice( 0, 7 ).map( s => s[0] );
   let boxes = 0;
   for ( const [ name, fields ] of steps )
   {
      const was = grids.map( g => g.layers.lattice[0].slice() );
      const before = Object.assign( {}, model.counters );
      assert.equal( model.setAdjust( fields ), "geometry", name );
      let moved = false;
      grids.forEach( ( g, k ) =>
      {
         // also while a slider is dragged, where one reflection changes
         model.planes( g, "After", k === 1 && ONE.indexOf( name ) >= 0 );
         AssertExactLayers( model, g, name + ", grid " + k );
         moved = moved || g.layers.lattice[0].some( ( v, q ) => v !== was[k][q] );
      } );
      assert.ok( moved, name + ": nothing changed" );
      assert.equal( model.counters.layers, before.layers + 2, name );
      assert.equal( model.counters.drafts, before.drafts, name + ": a draft" );
      boxes += model.counters.boxes - before.boxes;
   }
   assert.ok( boxes >= 1.5*steps.length, "boxes drawn: " + boxes + " of " + 2*steps.length );
   // a control of the whole pattern is not a matter of boxes
   const before = Object.assign( {}, model.counters );
   model.setAdjust( { discScale: 1.03 } );
   model.planes( model.overview, "After" );
   assert.equal( model.counters.boxes, before.boxes );
   AssertExactLayers( model, model.overview, "Disc size" );
   console.log( "      " + boxes + " of " + 2*steps.length + " changes drawn in boxes" );
} );

Test( "steadyBoxes (D302): a removed ghost's own values, and a ghost gone and back", () =>
{
   const F = Fixture();
   const star = F.scene.truth.star;
   const ghost = { id: "S1G1", sourceId: "S1", R0: 60, centre: { x: star.x + 9, y: star.y - 6 }, epsilon: 0.3, vanes: null, gradient: 0.1,
                   perChannel: [ { channel: 0, radius: 60, edgeWidth: 4, amplitude: 0.004, accepted: true } ],
                   selected: true, accepted: true, forced: false, enabled: true };
   const result = { sources: [ Object.assign( {}, F.result.sources[0], { ghosts: [ ghost ] } ) ], lattices: F.result.lattices,
                    located: F.result.located };
   const model = new U.MLRPreviewModel( Object.assign( {}, F.source, { result } ), { overviewFactor: 2 } );
   assert.equal( model.plan.ghosts.length, 1, "the ghost is removed" );
   const key = U.MLRAdjustGhostKey( model.plan.ghosts[0].ghost );
   const g = model.overview;
   model.planes( g, "After" );
   const before = Object.assign( {}, model.counters );
   for ( const v of [ { amount: 0.4 }, { nudge: [ 12, 7 ] }, { slope: 0.3, slopeAngle: 10 }, { edge: 0.04 } ] )
   {
      model.setAdjust( { reflections: { S1: { [ key ]: v } } } );
      model.planes( g, "After" );
      AssertExactLayers( model, g, JSON.stringify( v ) );
   }
   assert.equal( model.counters.boxes, before.boxes + 4, "drawn in its box" );
   for ( const f of [ { ghostEdges: { S1: [] } }, {} ] )
   {
      model.setAdjust( f );
      model.planes( g, "After", true );
      model.planes( g, "After" );
      AssertExactLayers( model, g, JSON.stringify( f ) );
   }
} );

Test( "steadyAround (D329): the reflections around the star that Fit edges found are drawn at once in place of the detection's, and those back when the fit is taken away, though only one reflection of the pattern changed with them", () =>
{
   const F = Fixture();
   const star = F.scene.truth.star;
   const ghost = { id: "S1G1", sourceId: "S1", R0: 60, centre: { x: star.x, y: star.y }, epsilon: 0.3, vanes: null, gradient: 0,
                   perChannel: [ { channel: 0, radius: 60, edgeWidth: 4, amplitude: 0.004, accepted: true } ],
                   selected: true, accepted: true, forced: false, enabled: true };
   const result = { sources: [ Object.assign( {}, F.result.sources[0], { ghosts: [ ghost ] } ) ], lattices: F.result.lattices,
                    located: F.result.located };
   const Donut = ( R, amount ) => ( { at: [ star.x, star.y ], R, hole: [ 0.4, 0.05, 0, 0 ], outer: [ 1, 0.05 ], fringe: 0, amounts: [ amount ],
                                      light: new Array( 14 ).fill( 0 ).map( ( v, k ) => (k%7 === 0) ? 1 : 0 ) } );
   const Fitted = more => ( { stacks: { S1: { copies: [ [ 0, 0, 1 ] ], hole: [ 0.3, 0.05, 0, 0 ], outer: [ 1, 0.05 ], orders: [ "1,0" ],
                                              edges: Object.assign( { centre: [ 0, 0 ], orders: {} }, more ) } } } );
   const Two = { around: [ 40, 90 ], ghosts: { G52: Donut( 52, 0.003 ), G75: Donut( 75, 0.002 ) } };
   const model = new U.MLRPreviewModel( Object.assign( {}, F.source, { result } ), { overviewFactor: 2 } );
   const g = model.overview;
   model.planes( g, "After" );
   for ( const [ name, a, ghosts ] of [ [ "the detection's stays", Fitted( {} ), 1 ], [ "two found", Fitted( Two ), 2 ],
                                        [ "one of them", Fitted( { around: Two.around, ghosts: { G75: Two.ghosts.G75 } } ), 1 ],
                                        [ "none left: the detection's", Fitted( { around: Two.around, ghosts: {} } ), 1 ], [ "found again", Fitted( Two ), 2 ], [ "taken away", {}, 1 ] ] )
   {
      const before = model.counters.boxes;
      model.setAdjust( a );
      assert.equal( model.plan.ghosts.length, ghosts, name );
      model.planes( g, "After" );
      AssertExactLayers( model, g, name );
      assert.equal( model.counters.boxes - before, (name === "the detection's stays") ? 1 : 0, name + ": in boxes" );
   }
} );

Test( "steadyDraft (D302): while a control of the whole pattern is dragged, the picture is the image at its own resolution less a coarser drawing of the correction: outside the discs nothing changes, inside it is within a few percent, and the settled one is exact", () =>
{
   const F = Fixture();
   const model = new U.MLRPreviewModel( F.source, { overviewFactor: 1 } );
   const tile = model.tile( 37, 51, 301, 243, 1 );
   for ( const g of [ model.overview, tile ] )
   {
      model.setAdjust( {} );
      model.planes( g, "After" );
      const before = Object.assign( {}, model.counters );
      model.setAdjust( { discScale: 1.02 } );
      const draft = Float32Array.from( model.planes( g, "After", true ).planes[0] );
      const C = Float32Array.from( g.layers.lattice[0] );
      assert.equal( model.counters.drafts, before.drafts + 1 );
      model.planes( g, "After", true );
      assert.equal( model.counters.drafts, before.drafts + 1, "the same draft again" );
      model.planes( g, "After" );
      assert.equal( model.counters.drafts, before.drafts + 1 );
      assert.equal( model.counters.layers, before.layers + 2 );
      AssertExactLayers( model, g, "settled" );
      const E = g.layers.lattice[0];
      let peak = 0;
      let worst = 0;
      let sum = 0;
      let n = 0;
      for ( let q = 0; q < E.length; ++q )
      {
         if ( C[q] === 0 && draft[q] !== g.B[0][q] )
            assert.fail( "sample " + q + " changed where nothing is removed" );
         peak = Math.max( peak, E[q] );
         worst = Math.max( worst, Math.abs( C[q] - E[q] ) );
         if ( E[q] > 0 )
         {
            sum += Math.abs( C[q] - E[q] );
            ++n;
         }
      }
      assert.ok( n > 0 && sum/n < 0.03*peak, "the draft's mean error " + (sum/n/peak) + " of the peak" );
      console.log( "      draft against exact: mean " + (100*sum/n/peak).toFixed( 2 ) + " %, worst " + (100*worst/peak).toFixed( 1 ) + " % of the peak" );
   }
} );

/*
 * A made-up star removal of the fixture's image: a few stars (sharp discs)
 * and the image less them. { stars, starless }.
 */
function Stars( F )
{
   const W = F.scene.width;
   const H = F.scene.height;
   const stars = new Float32Array( W*H );
   const s = F.scene.truth.star;
   for ( const [ x, y, a ] of [ [ s.x, s.y, 0.02 ], [ s.x + 90, s.y + 14, 0.01 ], [ s.x - 160, s.y + 80, 0.004 ], [ W - 30, 25, 0.006 ] ] )
      for ( let j = Math.max( 0, Math.round( y ) - 6 ); j < Math.min( H, Math.round( y ) + 7 ); ++j )
         for ( let i = Math.max( 0, Math.round( x ) - 6 ); i < Math.min( W, Math.round( x ) + 7 ); ++i )
            stars[j*W + i] = a*Math.exp( -0.5*(Math.pow( i - x, 2 ) + Math.pow( j - y, 2 ))/4 );
   return { stars, starless: F.scene.composite.map( X => X.map( ( v, q ) => v - stars[q] ) ) };
}

function Pixels( model, grid, view, display, draft )
{
   const out = new Uint32Array( grid.tile.width*grid.tile.height );
   model.renderARGB( grid, view, out, Object.assign( { slider: 25, custom: null, linked: false, channel: -1, starless: false, contrast: null }, display ), draft === true );
   return out;
}

Test( "starlessView (D303): the stars go from Before, After and Leftover and nothing else changes, the stretch neither; Removed keeps; without a star removal's result the tick does nothing", () =>
{
   const F = Fixture();
   const S0 = Stars( F );
   const model = new U.MLRPreviewModel( F.source, { overviewFactor: 1 } );
   const g = model.overview;
   const ON = { starless: true };
   const plain = {};
   for ( const v of U.MLR_PREVIEW_VIEWS )
   {
      plain[v] = Pixels( model, g, v, {} );
      SameArray( Pixels( model, g, v, ON ), plain[v], v + " before the tool has run" );
   }
   model.setStarless( S0.starless );
   for ( const v of U.MLR_PREVIEW_VIEWS )
   {
      SameArray( Pixels( model, g, v, {} ), plain[v], v + " with the stars" );
      const p = Pixels( model, g, v, ON );
      if ( v === "Removed" )
      {
         SameArray( p, plain[v], v );
         continue;
      }
      let gone = 0;
      for ( let q = 0; q < p.length; ++q )
         if ( p[q] !== plain[v][q] )
         {
            if ( !(S0.stars[q] > 0) )
               assert.fail( v + ": sample " + q + " changed where there is no star" );
            ++gone;
         }
      assert.ok( gone > 200, v + ": the stars are gone: " + gone );
   }
   // what is left is the corrected image less the stars
   const after = Float32Array.from( model.planes( g, "After" ).planes[0] );
   const shown = model.m_Without( g, [ after ], "starless" )[0];
   for ( let q = 0; q < shown.length; ++q )
      if ( Math.abs( shown[q] - (after[q] - S0.stars[q]) ) > 1e-6 )
         assert.fail( "sample " + q + ": " + shown[q] + " for " + (after[q] - S0.stars[q]) );
} );

Test( "nebulaView (D315): No nebula takes what the other filters gave out of Before, After and Leftover, alone or with the stars, the stretch unchanged; Removed keeps; a new detection's nebula replaces the old one", () =>
{
   const F = Fixture();
   const W = F.scene.width;
   const H = F.scene.height;
   const S0 = Stars( F );
   const f = 4;
   const sky = { width: Math.ceil( W/f ), height: Math.ceil( H/f ), factor: f, cells: [] };
   // a slope: bilinear cells give it exactly between their centres
   sky.cells = F.scene.composite.map( () => Float32Array.from( { length: sky.width*sky.height }, ( v, q ) => 1e-6*(q%sky.width) + 2e-5 ) );
   const At = x => 1e-6*((x + 0.5)/f - 0.5) + 2e-5;
   for ( const factor of [ 1, 6 ] )
   {
      const model = new U.MLRPreviewModel( F.source, { overviewFactor: factor } );
      const g = model.overview;
      const ON = { nebula: true };
      const plain = {};
      for ( const v of U.MLR_PREVIEW_VIEWS )
      {
         plain[v] = Pixels( model, g, v, {} );
         SameArray( Pixels( model, g, v, ON ), plain[v], v + " without a nebula" );
      }
      model.setNebula( sky );
      for ( const v of U.MLR_PREVIEW_VIEWS )
      {
         SameArray( Pixels( model, g, v, {} ), plain[v], v + " with the nebula" );
         const p = Pixels( model, g, v, ON );
         assert.ok( (v === "Removed") === p.every( ( x, q ) => x === plain[v][q] ), v );
      }
      const X = g.B.map( B => B.slice() );
      const shown = model.m_Without( g, X, "nebula" )[0];
      const t = g.tile;
      for ( let j = 0; j < t.height; ++j )
         for ( let i = 1; i < t.width - 2; ++i )
         {
            const want = X[0][j*t.width + i] - At( (i + 0.5)*t.scale - 0.5 );
            if ( Math.abs( shown[j*t.width + i] - want ) > 3e-7 )
               assert.fail( "scale " + factor + " at " + [ i, j ] + ": " + shown[j*t.width + i] + " for " + want );
         }
      model.setStarless( S0.starless );
      const both = model.m_Without( g, X, "both" )[0];
      const stars = model.m_Without( g, X, "starless" )[0];
      for ( let q = 0; q < both.length; ++q )
         if ( Math.abs( both[q] - (stars[q] + shown[q] - X[0][q]) ) > 1e-7 )
            assert.fail( "both at " + q );
      // the contrast is measured for each choice once, and again for another nebula
      for ( const d of [ {}, ON, { starless: true }, { starless: true, nebula: true }, ON ] )
         Pixels( model, g, "After", Object.assign( { contrast: 50 }, d ) );
      assert.equal( model.counters.contrast, 4 );
      model.setNebula( sky );
      Pixels( model, g, "After", { contrast: 50, nebula: true } );
      assert.equal( model.counters.contrast, 4 );
      model.setNebula( Object.assign( {}, sky ) );
      Pixels( model, g, "After", { contrast: 50, nebula: true } );
      Pixels( model, g, "After", { contrast: 50 } );
      assert.equal( model.counters.contrast, 5 );
      model.setNebula( null );
      SameArray( Pixels( model, g, "After", ON ), plain.After, "let go" );
   }
} );

Test( "steadyAids (D305): with Starless, Contrast or both, one reflection's change alters the picture in its box alone, the contrast is measured once, and the part redrawn is that of a whole picture", () =>
{
   const F = Fixture();
   const model = new U.MLRPreviewModel( F.source, { overviewFactor: 2 } );
   model.setStarless( Stars( F ).starless );
   const at = U.MLRReflectionBox( model.plan, "S1", "1,0" );
   const grids = [ model.overview, model.tile( Math.max( 0, Math.round( at[0] ) - 40 ), Math.max( 0, Math.round( at[1] ) - 50 ), 260, 240, 1 ) ];
   const Ref = f => ( { reflections: { S1: f } } );
   for ( const d of [ { starless: true }, { contrast: 50 }, { starless: true, contrast: 80 } ] )
      for ( const g of grids )
      {
         const t = g.tile;
         model.setAdjust( {} );
         const m = model.margin( Object.assign( { starless: false, contrast: null }, d ), t.scale );
         assert.ok( d.contrast !== undefined || m === 0, "no margin without the contrast" );
         let was = Pixels( model, g, "After", d );
         const measured = model.counters.contrast;
         let moved = 0;
         for ( const f of [ { slope: 0.3, slopeAngle: 40 }, { amount: 1.4 }, { amount: 0.5, nudge: [ 6, -4 ] } ] )
         {
            const box = [ U.MLRReflectionBox( model.plan, "S1", "1,0" ) ];
            model.setAdjust( Ref( { "1,0": f } ) );
            box.push( U.MLRReflectionBox( model.plan, "S1", "1,0" ) );
            const p = Pixels( model, g, "After", d, true );
            const x0 = Math.min( box[0][0], box[1][0] )/t.scale - 1 - m;
            const y0 = Math.min( box[0][1], box[1][1] )/t.scale - 1 - m;
            const x1 = Math.max( box[0][2], box[1][2] )/t.scale + 1 + m;
            const y1 = Math.max( box[0][3], box[1][3] )/t.scale + 1 + m;
            for ( let q = 0; q < p.length; ++q )
               if ( p[q] !== was[q] )
               {
                  const x = t.x0 + q%t.width;
                  const y = t.y0 + Math.floor( q/t.width );
                  if ( x < x0 || x > x1 || y < y0 || y > y1 )
                     assert.fail( JSON.stringify( d ) + ", scale " + t.scale + ": the picture changed at " + [ x, y ] );
                  ++moved;
               }
            g.contrastLast = null;
            SameArray( p, Pixels( model, g, "After", d ), "the part redrawn against the whole, " + JSON.stringify( d ) );
            was = p;
         }
         assert.ok( moved > 100, "the change shows (" + JSON.stringify( d ) + ", scale " + t.scale + "): " + moved );
         assert.equal( model.counters.contrast, measured, "not measured again" );
      }
   // another strength, one channel, another view: the same measurement
   const measured = model.counters.contrast;
   assert.equal( measured, 2, "once with the stars, once without" );
   const g = grids[0];
   const p = Pixels( model, g, "After", { contrast: 20 } );
   assert.ok( Pixels( model, g, "After", { contrast: 90 } ).some( ( v, q ) => v !== p[q] ) );
   Pixels( model, g, "Before", { contrast: 20, channel: 0 } );
   Pixels( model, g, "Leftover", { contrast: 20, linked: true } );
   assert.equal( model.counters.contrast, measured );
} );

Test( "contrastTiles (D305): a tile with its margin shows the same wherever it is cut", () =>
{
   const F = Fixture();
   const model = new U.MLRPreviewModel( F.source, { overviewFactor: 2 } );
   model.setStarless( Stars( F ).starless );
   const d = { starless: true, contrast: 50 };
   const m = model.margin( Object.assign( { channel: -1 }, d ), 1 );
   assert.ok( m > 0, "the picture is smoothed" );
   const a = model.tile( 30, 20, 300, 240, 1 );
   const b = model.tile( 121, 77, 180, 150, 1 );
   const p = Pixels( model, a, "After", d );
   const q = Pixels( model, b, "After", d );
   for ( let j = m; j < 150 - m; ++j )
      for ( let i = m; i < 180 - m; ++i )
         if ( q[j*180 + i] !== p[(j + 77 - 20)*300 + i + 121 - 30] )
            assert.fail( "the tiles differ at " + [ i, j ] );
} );

Test( "keepDisplay (D305): a new model of the same image shows the stars hidden and the contrast as the old one did; one with another pattern, or of another image, measures its own", () =>
{
   const F = Fixture();
   const old = new U.MLRPreviewModel( F.source, { overviewFactor: 2 } );
   old.setStarless( Stars( F ).starless );
   const d = { starless: true, contrast: 50 };
   Pixels( old, old.overview, "Before", d );
   const model = new U.MLRPreviewModel( Object.assign( {}, F.source, { result: Object.assign( {}, F.result, { lattices: F.result.lattices.map( L =>
      Object.assign( {}, L, { perChannel: L.perChannel.map( e => Object.assign( {}, e, { amplitudes: e.amplitudes.map( v => 0.8*v ) } ) ) } ) ) } ) } ), { overviewFactor: 2 } );
   model.keepDisplay( null );
   assert.equal( model.starless, null );
   model.keepDisplay( old );
   SameArray( Pixels( model, model.overview, "Before", d ), Pixels( old, old.overview, "Before", d ), "Before, refitted" );
   assert.equal( model.counters.contrast, 0, "not measured again" );
   const other = new U.MLRPreviewModel( Object.assign( {}, F.source, { result: Object.assign( {}, F.result, { lattices: F.result.lattices.map( L =>
      Object.assign( {}, L, { discRadius: 1.3*L.discRadius } ) ) } ) } ), { overviewFactor: 2 } );
   other.keepDisplay( old );
   Pixels( other, other.overview, "Before", d );
   assert.equal( other.counters.contrast, 1, "another pattern: its own" );
   assert.ok( other.starless !== null, "the same stars" );
} );

Test( "setFitted (D348): with the edges that the detection fitted the contrast is measured once, on the correction with them; it stays for every later change, for none of them, and in a new model of the same image", () =>
{
   const F = Fixture();
   const Fitted = edge => ( { stacks: { S1: { copies: [ [ 0, 0, 1 ] ], hole: [ 0.3, 0.05, 0, 0 ], outer: [ edge, 0.05 ], orders: [ "1,0", "0,1" ],
                                              edges: { centre: [ 0, 0 ], orders: {} } } } } );
   const d = { contrast: 50 };
   const model = new U.MLRPreviewModel( F.source, { overviewFactor: 2 } );
   const plain = Pixels( model, model.overview, "Before", d );
   assert.ok( model.counters.contrast === 1 && !model.fittedEdges );
   model.setAdjust( Fitted( 1.2 ) );
   SameArray( Pixels( model, model.overview, "Before", d ), plain, "a change by hand measures nothing" );
   model.setFitted( U.MLRNewAdjust( Fitted( 1.2 ) ) );
   const shown = Pixels( model, model.overview, "Before", d );
   assert.ok( model.counters.contrast === 2 && model.fittedEdges, "once more: " + model.counters.contrast );
   for ( const a of [ {}, Fitted( 0.9 ), Object.assign( { latticeAmount: 0.7 }, Fitted( 1.2 ) ) ] )
   {
      model.setAdjust( a );
      SameArray( Pixels( model, model.overview, "Before", d ), shown, "a later change" );
   }
   assert.equal( model.counters.contrast, 2 );
   const next = new U.MLRPreviewModel( F.source, { overviewFactor: 2 } );
   next.keepDisplay( model );
   SameArray( Pixels( next, next.overview, "Before", d ), shown, "a new model" );
   assert.ok( next.counters.contrast === 0 && next.fittedEdges );
} );

Test( "starUnderGhost (D303, D320): a star stays in view under a centre reflection that is removed when the tool took part of the reflection with it, else not", () =>
{
   const F = Fixture();
   const star = F.scene.truth.star;
   const ghost = { id: "S1G1", sourceId: "S1", R0: 30, centre: { x: star.x, y: star.y }, epsilon: 0, vanes: null, gradient: 0,
                   perChannel: [ { channel: 0, radius: 30, edgeWidth: 4, amplitude: 0.004, accepted: true } ],
                   selected: true, accepted: true, forced: false, enabled: true };
   const S0 = Stars( F );
   const W = F.scene.width;
   // the reflection's own light, half of it taken with the star
   const disc = new Float32Array( S0.starless[0].length );
   for ( let q = 0; q < disc.length; ++q )
      disc[q] = (Math.hypot( q % W - star.x, Math.floor( q/W ) - star.y ) < 30) ? 0.002 : 0;
   for ( const [ removed, took ] of [ [ true, true ], [ false, true ], [ true, false ] ] )
   {
      const result = { sources: [ Object.assign( {}, F.result.sources[0], { ghosts: [ Object.assign( {}, ghost, { selected: removed } ) ] } ) ],
                       lattices: F.result.lattices, located: F.result.located };
      const model = new U.MLRPreviewModel( Object.assign( {}, F.source, { result } ), { overviewFactor: 1 } );
      model.setStarless( took ? S0.starless.map( X => X.map( ( v, q ) => v - disc[q] ) ) : S0.starless );
      const D = model.m_Stars( model.overview )[0];
      const At = ( x, y ) => Math.round( y )*W + Math.round( x );
      const middle = D[At( star.x, star.y )];
      if ( removed && took )
         assert.equal( Math.abs( middle ), 0, "kept" );
      else
         assert.ok( Math.abs( middle - S0.stars[At( star.x, star.y )] - (took ? 0.002 : 0) ) < 1e-6, "hidden" );
      const other = At( star.x + 90, star.y + 14 );
      assert.ok( Math.abs( D[other] - S0.stars[other] ) < 1e-6, "a star beside it is hidden" );
   }
} );

Test( "ghostInContrast (D318): a centre reflection found after the detection shows in Before and in Removed and leaves no dark ring in After; the contrast is measured once more for it, not again for its amount nor when it is taken back", () =>
{
   const F = Fixture();
   const star = F.scene.truth.star;
   const W = F.scene.width;
   const H = F.scene.height;
   const R = 100;
   const A = 1.2e-5;
   const ghost = { id: "S1G1", sourceId: "S1", R0: R, centre: { x: star.x, y: star.y }, epsilon: 0.4, vanes: null, gradient: 0,
                   perChannel: [ { channel: 0, radius: R, edgeWidth: 3, amplitude: A, accepted: true } ],
                   selected: false, accepted: false, forced: false, enabled: true };
   const result = { sources: [ Object.assign( {}, F.result.sources[0], { ghosts: [ ghost ] } ) ], lattices: F.result.lattices, located: F.result.located };
   // the ghost planted as the tool draws it
   const bare = new U.MLRPreviewModel( Object.assign( {}, F.source, { result } ), { overviewFactor: 1 } );
   const Out = { ghostEdges: { S1: [ R ] } };
   bare.setAdjust( Out );
   const drawn = U.MLRCorrectionLayers( bare.plan, bare.overview.tile ).ghost[0];
   const channels = F.scene.composite.map( X => X.map( ( v, q ) => v + drawn[q] ) );
   const model = new U.MLRPreviewModel( Object.assign( {}, F.source, { channels, result } ), { overviewFactor: 1 } );
   const g = model.overview;
   // the middle of the donut's light against the sky just past it
   const Step = p =>
   {
      const inside = [];
      const outside = [];
      for ( let q = 0; q < p.length; ++q )
      {
         const r = Math.hypot( q%W - star.x, Math.floor( q/W ) - star.y )/R;
         if ( r > 0.55 && r < 0.9 )
            inside.push( p[q] & 0xff );
         else if ( r > 1.1 && r < 1.4 )
            outside.push( p[q] & 0xff );
      }
      const Middle = a => a.sort( ( x, y ) => x - y )[a.length >> 1]/255;
      return Middle( inside ) - Middle( outside );
   };
   const d = { contrast: 50 };
   const hidden = Step( Pixels( model, g, "Before", d ) );
   assert.equal( model.counters.contrast, 1 );
   assert.ok( Step( Pixels( model, g, "Removed", {} ) ) === 0, "nothing of it is taken out yet" );
   model.setAdjust( Out );
   const before = Step( Pixels( model, g, "Before", d ) );
   const after = Step( Pixels( model, g, "After", d ) );
   assert.equal( model.counters.contrast, 2, "measured once more" );
   assert.ok( before > 0.1 && before > hidden + 0.05, "Before shows it: " + before + ", hidden without: " + hidden );
   assert.ok( Math.abs( after ) < 0.35*before, "After has no ring: " + after );
   assert.ok( Step( Pixels( model, g, "Removed", {} ) ) > 0.5, "Removed shows it" );
   // a change by hand, and the ghost put back: the same measurement
   const shown = Pixels( model, g, "Before", d );
   for ( const a of [ Object.assign( { ghostAmount: 0.5 }, Out ), {}, Out ] )
   {
      model.setAdjust( a );
      SameArray( Pixels( model, g, "Before", d ), shown, "Before stays" );
   }
   assert.equal( model.counters.contrast, 2 );
   // a new model of the same image: with the ghost it keeps the measurement,
   // and so does one that gets the ghost later
   for ( const selected of [ true, false ] )
   {
      const next = new U.MLRPreviewModel( Object.assign( {}, F.source, { channels, result: Object.assign( {}, result, {
         sources: [ Object.assign( {}, result.sources[0], { ghosts: [ Object.assign( {}, ghost, { selected, accepted: selected } ) ] } ) ] } ) } ), { overviewFactor: 1 } );
      next.keepDisplay( model );
      next.setAdjust( Out );
      SameArray( Pixels( next, next.overview, "Before", d ), shown, "a new model" );
      assert.equal( next.counters.contrast, 0 );
   }
   // an old model without it, a new one with it: measured with it
   const old = new U.MLRPreviewModel( Object.assign( {}, F.source, { channels, result } ), { overviewFactor: 1 } );
   Pixels( old, old.overview, "Before", d );
   const found = new U.MLRPreviewModel( Object.assign( {}, F.source, { channels, result: Object.assign( {}, result, {
      sources: [ Object.assign( {}, result.sources[0], { ghosts: [ Object.assign( {}, ghost, { selected: true, accepted: true } ) ] } ) ] } ) } ), { overviewFactor: 1 } );
   found.keepDisplay( old );
   assert.ok( Step( Pixels( found, found.overview, "Before", d ) ) > hidden + 0.05, "Before shows it in the new model" );
   assert.equal( found.counters.contrast, 1 );
} );

// ----------------------------------------------------------------------------
// EOF MLRPreviewModel.test.js - Released 2026-11-30
