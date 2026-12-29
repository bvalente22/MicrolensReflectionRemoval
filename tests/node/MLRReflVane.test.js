// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRReflVane.test.js - Released 2026-12-02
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
 * A vane amount per reflection (milestone M11j; design 7.30, D160 to D162;
 * the reflVane rows of design 9.1): a reflection's own factor on its vane
 * shadows, drawn through MLRRenderOrder()'s option vane. The lattice is the
 * scene's truth (no detection), so the tests need no fit: tiltedCoreless at
 * scale 8 (shadows at 40.8 and 130.65 degrees, depth 0.55, flank 0.3; the
 * (1,0) disc wholly in the frame) and obstructedVanes. "Hard" tests fail when
 * the value is ignored.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const U = PJSRNode.Load( path.join( ROOT, "src", "ui", "MLRPreviewModel.js" ) ).context;

const s_fixtures = {};

/*
 * A scene (cached by name and options) with its true lattice as the accepted
 * fit of source S1, its full-size tile and its sky models.
 */
function Fixture( name, options )
{
   const key = name + JSON.stringify( options || {} );
   if ( s_fixtures[key] === undefined )
   {
      const scene = S.MLRStandardScene( name, Object.assign( { keepLayers: false }, options || {} ) );
      const c = scene.truth.components.find( q => q.part === "lattice" );
      const star = scene.truth.star;
      const L = {
         id: "L1", K: c.K, s: c.s, discRadius: c.discRadius, epsilon: c.epsilon, vanes: c.vanes, gradient: c.gradient,
         band: c.band, bandShape: c.bandShape, phi: c.phi, maxOrder: c.maxOrder, edgeWidth: 3/scene.scale,
         patternCentre: { x: c.patternCentre.x, y: c.patternCentre.y },
         star: { x: star.x, y: star.y, rCore: star.rCore },
         accepted: true, enabled: true, sourceId: "S1",
         perChannel: [ { channel: 0, amplitudes: Float64Array.from( c.amplitudes[0] ), accepted: true } ]
      };
      s_fixtures[key] = { scene, L, W: scene.width, H: scene.height, tile: P.MLRNewTile( 0, 0, scene.width, scene.height, 1 ),
                          amplitude: c.amplitudes[0][0], sky: null };
   }
   return s_fixtures[key];
}

function Sky( F )
{
   if ( F.sky === null )
      F.sky = P.MLRLocateSkyModels( P.MLRBuildMaps( F.scene.composite, F.W, F.H, 2 ) );
   return F.sky;
}

function Values( map, extra )
{
   return Object.assign( { reflections: { S1: map } }, extra || {} );
}

function Plan( F, L, adjust, sources )
{
   return P.MLRRemovalPlan( [ L ], F.W, F.H, 1, Object.assign( { adjust: P.MLRNewAdjust( adjust || {} ) },
                                                              (sources !== undefined) ? { sources } : {} ) );
}

/*
 * The lattice layer of channel 0; order "m,n": that reflection alone (the
 * layer's option only).
 */
function Layer( F, L, adjust, order )
{
   const options = (order !== undefined) ? { only: { kind: "disc", item: 0, order } } : {};
   return P.MLRRenderLatticeLayer( Plan( F, L, adjust ), F.tile, options )[0];
}

function Identical( a, b, what )
{
   assert.equal( a.length, b.length, what + ": length" );
   for ( let q = 0; q < a.length; ++q )
      if ( !Object.is( a[q], b[q] ) )
         assert.fail( what + ": sample " + q + " differs: " + a[q] + " vs " + b[q] );
}

function Worst( a, b )
{
   let w = 0;
   for ( let q = 0; q < a.length; ++q )
      w = Math.max( w, Math.abs( a[q] - b[q] ) );
   return w;
}

/*
 * Every sample outside the footprint (a sample where any of the layers
 * given draws) bit for bit; returns the footprint's size.
 */
function SameOutside( a, b, footprints, what )
{
   let inside = 0;
   for ( let q = 0; q < a.length; ++q )
   {
      if ( footprints.some( f => f[q] !== 0 ) )
      {
         ++inside;
         continue;
      }
      if ( !Object.is( a[q], b[q] ) )
         assert.fail( what + ": sample " + q + " outside the footprint differs: " + a[q] + " vs " + b[q] );
   }
   return inside;
}

function WithVanes( L, vanes )
{
   return Object.assign( {}, L, { vanes } );
}

/*
 * The strips' depth of a reflection drawn alone: the largest 1 - V/U over
 * the samples where U (drawn without shadows) is at least half its largest.
 */
function StripDepth( V, Uplain )
{
   let top = 0;
   for ( let q = 0; q < Uplain.length; ++q )
      top = Math.max( top, Uplain[q] );
   let d = 0;
   for ( let q = 0; q < Uplain.length; ++q )
      if ( Uplain[q] >= 0.5*top )
         d = Math.max( d, 1 - V[q]/Uplain[q] );
   return d;
}

/*
 * Tabulated shadows (design 7.24) on a lattice: a Fresnel profile, the arms
 * moved by order.
 */
function WithTable( L )
{
   const offsets = {};
   const placed = {};
   let k = 0;
   for ( const c of P.MLROrderClasses( L.maxOrder ) )
      for ( const [ m, n ] of c.orders )
      {
         offsets[m + "," + n] = [ 0.02, -0.015, 0.01*((k%3) - 1), 0 ].map( v => v*((k%2) ? -1 : 1) );
         placed[m + "," + n] = [ true, true, true, false ];
         ++k;
      }
   return Object.assign( {}, L, { vaneLines: { profile: { kind: "fresnel", u0: 0.3, wF: 0.05, blur: 0.01, wFSeed: 0.054 },
                                               offsets, placed, blurUnplaced: 0.012, report: null } } );
}

// ----------------------------------------------------------------------------

Test( "reflVaneOff: entries without vane and with vane 1 draw alike; with values, a lattice without vanes, one in mask mode, and vaneStrength 0 draw the layer and the outline bit for bit as without them", () =>
{
   for ( const [ name, options ] of [ [ "obstructedVanes", {} ], [ "tiltedCoreless", { scale: 8 } ] ] )
   {
      const F = Fixture( name, options );
      const others = { "1,0": { amount: 1.2 }, "0,1": { slope: 0.2, slopeAngle: 30 } };
      const ones = { "1,0": { amount: 1.2, vane: 1 }, "0,1": { slope: 0.2, slopeAngle: 30, vane: 1 }, "1,1": { vane: 1 } };
      assert.equal( P.MLRAdjustToJSON( P.MLRNewAdjust( Values( ones ) ) ), P.MLRAdjustToJSON( P.MLRNewAdjust( Values( others ) ) ) );
      Identical( Layer( F, F.L, Values( ones ) ), Layer( F, F.L, Values( others ) ), name + ": vane 1" );
      const values = { "1,0": { vane: 0 }, "0,1": { vane: 2 }, "1,1": { vane: 0.4 } };
      const cases = [ [ "no vanes", WithVanes( F.L, null ), {} ],
                      [ "mask mode", WithVanes( F.L, Object.assign( {}, F.L.vanes, { mode: "mask" } ) ), {} ],
                      [ "vaneStrength 0", F.L, { vaneStrength: 0 } ],
                      [ "mask mode with a table", WithTable( WithVanes( F.L, Object.assign( {}, F.L.vanes, { mode: "mask" } ) ) ), {} ] ];
      for ( const [ label, L, extra ] of cases )
      {
         Identical( Layer( F, L, Values( values, extra ) ), Layer( F, L, extra ), name + ", " + label + ": the layer" );
         const o1 = P.MLROutlineMap( Plan( F, L, Values( values, extra ) ), F.tile );
         const o0 = P.MLROutlineMap( Plan( F, L, extra ), F.tile );
         Identical( o1.edges, o0.edges, name + ", " + label + ": the outline" );
      }
   }
} );

Test( "reflVaneAlone (hard): tiltedCoreless's (1,0) at 0, 0.5 and 2: at 0 it is drawn without shadows; nothing outside its footprint changes; the strips' depth is 0.55 v held to 1; with a table the change is linear in the value", () =>
{
   const F = Fixture( "tiltedCoreless", { scale: 8 } );
   const plain = Layer( F, WithVanes( F.L, null ), {}, "1,0" );
   const at1 = Layer( F, F.L, {}, "1,0" );
   const whole1 = Layer( F, F.L, {} );
   const depths = {};
   for ( const v of [ 0, 0.5, 2 ] )
   {
      const alone = Layer( F, F.L, Values( { "1,0": { vane: v } } ), "1,0" );
      const whole = Layer( F, F.L, Values( { "1,0": { vane: v } } ) );
      if ( v === 0 )
         assert.ok( Worst( alone, plain ) <= 1e-6*F.amplitude, "at 0 without shadows: " + Worst( alone, plain ) );
      const inside = SameOutside( whole, whole1, [ plain, at1, alone ], "vane " + v );
      assert.ok( inside > 10000, inside + " samples in its footprint" );
      assert.ok( Worst( alone, at1 ) > 0.1*F.amplitude, "vane " + v + ": the value changes its shadows" );
      depths[v] = StripDepth( alone, plain );
   }
   depths[1] = StripDepth( at1, plain );
   for ( const v of [ 0, 0.5, 1, 2 ] )
      assert.ok( Math.abs( depths[v] - Math.min( 1, 0.55*v ) ) < 1e-4, "the strips' depth at " + v + ": " + depths[v] );
   // a tabulated shadow: linear in the value
   const T = WithTable( F.L );
   const t1 = Layer( F, T, {}, "1,0" );
   const tPlain = Layer( F, WithVanes( T, null ), {}, "1,0" );
   let scale = 0;
   for ( let q = 0; q < t1.length; ++q )
      scale = Math.max( scale, Math.abs( t1[q] - tPlain[q] ) );
   assert.ok( scale > 0.2*F.amplitude, "the table draws shadows: " + scale );
   const line = {};
   for ( const v of [ 0, 0.5, 1.5 ] )
   {
      const tv = Layer( F, T, Values( { "1,0": { vane: v } } ), "1,0" );
      let worst = 0;
      for ( let q = 0; q < tv.length; ++q )
         worst = Math.max( worst, Math.abs( (tv[q] - tPlain[q]) - v*(t1[q] - tPlain[q]) ) );
      line[v] = worst/scale;
      SameOutside( Layer( F, T, Values( { "1,0": { vane: v } } ) ), Layer( F, T, {} ), [ tPlain, t1, tv ], "table, vane " + v );
   }
   assert.ok( line[0] <= 1e-6 && line[0.5] < 0.01 && line[1.5] < 0.01, "linear: " + JSON.stringify( line ) );
   console.log( "      the strips' depth at 0, 0.5, 1, 2: " + [ 0, 0.5, 1, 2 ].map( v => depths[v].toFixed( 4 ) ).join( ", " ) +
                "; a table off its straight line at 0.5 and 1.5 by " + (100*line[0.5]).toFixed( 3 ) + " % and " +
                (100*line[1.5]).toFixed( 3 ) + " % of its largest change" );
} );

Test( "reflVaneProduct (hard): vaneStrength 0.5 with (1,0) at 2 is the fitted shadows; vaneStrength 2 with it at 0.5 is depth 0.5, flank 0.3 (the limit after each factor); vaneStrength 0 with it at 2 draws nothing", () =>
{
   const F = Fixture( "tiltedCoreless", { scale: 8 } );
   const fitted = Layer( F, F.L, {}, "1,0" );
   const half = Layer( F, F.L, Values( { "1,0": { vane: 2 } }, { vaneStrength: 0.5 } ), "1,0" );
   assert.ok( Worst( half, fitted ) <= 1e-6*F.amplitude, "0.5 x 2: " + Worst( half, fitted ) );
   assert.ok( Worst( Layer( F, F.L, { vaneStrength: 0.5 }, "1,0" ), fitted ) > 0.1*F.amplitude, "vaneStrength 0.5 alone differs" );
   // 0.55 x 2 = 1.1 is held to 1 first, then times 0.5; the flank 0.3 x 2 = 0.6, then 0.3
   const held = Layer( F, F.L, Values( { "1,0": { vane: 0.5 } }, { vaneStrength: 2 } ), "1,0" );
   const want = Layer( F, WithVanes( F.L, Object.assign( {}, F.L.vanes, { depth: 0.5, flank: 0.3 } ) ), {}, "1,0" );
   assert.ok( Worst( held, want ) <= 1e-6*F.amplitude, "2 x 0.5: " + Worst( held, want ) );
   assert.ok( Worst( held, fitted ) > 0.02*F.amplitude, "not the fitted depth 0.55" );
   // vaneStrength 0: nothing drawn, and the value changes nothing
   const none = Layer( F, F.L, Values( { "1,0": { vane: 2 } }, { vaneStrength: 0 } ) );
   Identical( none, Layer( F, F.L, { vaneStrength: 0 } ), "vaneStrength 0" );
   Identical( Layer( F, F.L, Values( { "1,0": { vane: 2 } }, { vaneStrength: 0 } ), "1,0" ), Layer( F, WithVanes( F.L, null ), {}, "1,0" ),
              "vaneStrength 0: no shadows" );
   // the scaled vanes themselves
   const v = F.L.vanes;
   const s2 = P.MLRVanesScaled( v, 2 );
   assert.ok( s2.depth === 1 && Math.abs( s2.flank - 0.6 ) < 1e-12 && s2.width === v.width && s2.anglesDeg.join() === v.anglesDeg.join() );
   assert.ok( P.MLRVanesScaled( v, 1 ) === v && P.MLRVanesScaled( v, 0 ) === null && P.MLRVanesScaled( null, 0.5 ) === null );
   const mask = Object.assign( {}, v, { mode: "mask" } );
   assert.ok( P.MLRVanesScaled( mask, 0 ) === mask && P.MLRVanesScaled( mask, 2 ) === mask );
   assert.ok( Math.abs( P.MLRVanesScaled( Object.assign( {}, v, { flank: 0.5 } ), 1.5 ).flank - 0.6 ) < 1e-12, "the flank held to 0.6" );
} );

Test( "reflVaneResidual (hard): (1,0)'s shadows planted 1.6 times as deep: at 1 its strips keep a residual; at 1.6 their mean against their flanks is within the noise; the others' strips as at 1", () =>
{
   const F = Fixture( "tiltedCoreless", { scale: 8, vaneDepth: { "1,0": 1.6 } } );
   const g = P.MLRLatticeGeometry( F.L );
   const st = P.MLRStarForPatternCentre( F.L.star.x, F.L.star.y, F.L.patternCentre.x, F.L.patternCentre.y, F.L.K );
   const p = P.MLROrderPosition( 1, 0, g, st.a0, st.b0 );
   const cx = F.L.star.x + p.x;
   const cy = F.L.star.y + p.y;
   const R = F.L.discRadius;
   const w = F.L.vanes.width;
   const normals = F.L.vanes.anglesDeg.map( a => [ -Math.sin( a*Math.PI/180 ), Math.cos( a*Math.PI/180 ) ] );
   // the strips whole, with their bright edges (d < 2.6 w: the zone the model
   // draws, so that a sub-pixel difference between the scene's and the
   // model's lines does not count) and the flanks beyond them (3 w < d < 8 w),
   // in the body
   const strips = [];
   const flanks = [];
   for ( let y = Math.max( 0, Math.floor( cy - R ) ); y <= Math.min( F.H - 1, Math.ceil( cy + R ) ); ++y )
      for ( let x = Math.max( 0, Math.floor( cx - R ) ); x <= Math.min( F.W - 1, Math.ceil( cx + R ) ); ++x )
      {
         const u = (x + 0.5 - cx)/R;
         const v = (y + 0.5 - cy)/R;
         const rho = Math.hypot( u, v );
         if ( rho < F.L.epsilon + 0.06 || rho > 0.92 )
            continue;
         const d = Math.min( ...normals.map( n => Math.abs( u*n[0] + v*n[1] ) ) );
         if ( d < 2.6*w )
            strips.push( y*F.W + x );
         else if ( d > 3*w && d < 8*w )
            flanks.push( y*F.W + x );
      }
   const image = F.scene.composite[0];
   const Mean = ( res, list ) => list.reduce( ( s, q ) => s + res[q], 0 )/list.length;
   // the scene's pixel noise
   const sigma = F.scene.truth.noiseSigma[0];
   const se = sigma*Math.sqrt( 1/strips.length + 1/flanks.length );
   const Contrast = layer =>
   {
      const res = new Float64Array( image.length );
      for ( const list of [ strips, flanks ] )
         for ( const q of list )
            res[q] = image[q] - layer[q];
      return (Mean( res, strips ) - Mean( res, flanks ))/se;
   };
   const at1 = Layer( F, F.L, {} );
   const planted = Layer( F, F.L, Values( { "1,0": { vane: 1.6 } } ) );
   const c1 = Contrast( at1 );
   const c16 = Contrast( planted );
   console.log( "      (1,0)'s strips against their flanks, in noise units: " + c1.toFixed( 2 ) + " at 1, " + c16.toFixed( 2 ) +
                " at 1.6 (" + strips.length + " and " + flanks.length + " samples, sigma " + sigma.toExponential( 2 ) + ")" );
   assert.ok( c1 < -4, "at 1 its strips keep a residual: " + c1.toFixed( 2 ) );
   assert.ok( Math.abs( c16 ) < 3, "at 1.6 within the noise: " + c16.toFixed( 2 ) );
   const own = [ Layer( F, WithVanes( F.L, null ), {}, "1,0" ), Layer( F, F.L, {}, "1,0" ) ];
   SameOutside( planted, at1, own, "the other reflections" );
} );

Test( "reflVaneKinds: a ghost with a hole and vanes follows its own value and the discs do not; a ghost without vanes ignores it; both copies take a disc's value; a red-only lattice leaves green and blue", () =>
{
   const F = Fixture( "tiltedCoreless", { scale: 8 } );
   const vanes = { anglesDeg: [ 40.8, 130.65 ], width: 0.03, depth: 0.6, flank: 0.2 };
   const Ghost = v => ( { id: "S1G1", sourceId: "S1", R0: 120, centre: { x: 590, y: 420 }, epsilon: 0.5, vanes: v, gradient: 0,
                          perChannel: [ { channel: 0, radius: 120, edgeWidth: 1, amplitude: 2*F.amplitude, accepted: true } ],
                          selected: true, accepted: true, forced: false, enabled: true } );
   const Source = g => ( { id: "S1", x: F.L.star.x, y: F.L.star.y, rCore: 0, ghosts: [ g ], halo: null } );
   const GhostLayer = ( g, adjust ) => P.MLRRenderGhostLayer( Plan( F, F.L, adjust, [ Source( g ) ] ), F.tile )[0];
   const vaned = Ghost( vanes );
   const g1 = GhostLayer( vaned, {} );
   const g0 = GhostLayer( vaned, Values( { G120: { vane: 0 } } ) );
   const g2 = GhostLayer( vaned, Values( { G120: { vane: 2 } } ) );
   Identical( g0, GhostLayer( Ghost( null ), {} ), "the ghost at 0: no shadows" );
   Identical( g2, GhostLayer( Ghost( { anglesDeg: vanes.anglesDeg, width: 0.03, depth: 1, flank: 0.4 } ), {} ),
              "the ghost at 2: depth 1, flank 0.4" );
   assert.ok( Worst( g1, g0 ) > 0.2*F.amplitude, "the value changes its shadows" );
   Identical( Layer( F, F.L, Values( { G120: { vane: 0 } } ) ), Layer( F, F.L, {} ), "the discs do not follow the ghost's value" );
   const plainGhost = Ghost( null );
   Identical( GhostLayer( plainGhost, Values( { G120: { vane: 0.3 } } ) ), GhostLayer( plainGhost, {} ), "a ghost without vanes" );
   // two copies: both take (1,0)'s value
   const LC = Object.assign( {}, F.L, { copies: [ { dx: 40, dy: 0, weight: 0.4 } ] } );
   const c0 = Layer( F, LC, Values( { "1,0": { vane: 0 } } ), "1,0" );
   const cPlain = Layer( F, WithVanes( LC, null ), {}, "1,0" );
   assert.ok( Worst( c0, cPlain ) <= 1e-6*F.amplitude, "both copies without shadows: " + Worst( c0, cPlain ) );
   const c1 = Layer( F, LC, {}, "1,0" );
   const cx = Math.round( P.MLRLatticeCopyCentres( LC.patternCentre.x, LC.patternCentre.y, LC.copies ).slice( -1 )[0].cx );
   assert.ok( Worst( c1, cPlain ) > 0.1*F.amplitude && cx > LC.patternCentre.x + 30, "the copy is drawn with shadows at 1" );
   // a red-only lattice of three channels: green and blue as without the value
   const L3 = Object.assign( {}, F.L, { perChannel: [ { channel: 0, amplitudes: F.L.perChannel[0].amplitudes, accepted: true },
                                                      { channel: 1, amplitudes: F.L.perChannel[0].amplitudes.map( a => 0.3*a ), accepted: false },
                                                      { channel: 2, amplitudes: F.L.perChannel[0].amplitudes.map( a => 0.3*a ), accepted: false } ] } );
   const Three = adjust => P.MLRRenderLatticeLayer( P.MLRRemovalPlan( [ L3 ], F.W, F.H, 3, { adjust: P.MLRNewAdjust( adjust ) } ), F.tile );
   const w3 = Three( Values( { "1,0": { vane: 0 } } ) );
   const n3 = Three( {} );
   Identical( w3[1], n3[1], "green" );
   Identical( w3[2], n3[2], "blue" );
   assert.ok( Worst( w3[0], n3[0] ) > 0.1*F.amplitude, "red follows the value" );
} );

Test( "reflVaneStrips (hard): values on two reflections: strips of 37, 64 and 128 rows equal one strip; a 1:1 preview tile equals Apply; the outline drops the vane pass of a reflection at 0 only", () =>
{
   const F = Fixture( "tiltedCoreless", { scale: 8 } );
   const sky = Sky( F );
   const adjust = Values( { "1,0": { vane: 0 }, "0,1": { vane: 1.7 } } );
   const plan = Plan( F, F.L, adjust );
   const one = P.MLRApplyRemoval( F.scene.composite, F.W, F.H, plan, { skyModels: sky, stripRows: F.H } ).channels[0];
   for ( const rows of [ 37, 64, 128 ] )
      Identical( P.MLRApplyRemoval( F.scene.composite, F.W, F.H, plan, { skyModels: sky, stripRows: rows } ).channels[0], one,
                 rows + "-row strips" );
   const plainApply = P.MLRApplyRemoval( F.scene.composite, F.W, F.H, Plan( F, F.L, {} ), { skyModels: sky } ).channels[0];
   assert.ok( Worst( one, plainApply ) > 0.1*F.amplitude, "the values change the correction" );
   // a 1:1 tile through the preview model equals Apply
   const result = { sources: [ { id: "S1", x: F.L.star.x, y: F.L.star.y, rCore: F.L.star.rCore, ghosts: [], halo: null } ],
                    lattices: [ F.L ], located: { skyModels: sky } };
   const model = new U.MLRPreviewModel( { channels: F.scene.composite, width: F.W, height: F.H, result, pipeline: {} } );
   model.setAdjust( adjust );
   const g = P.MLRLatticeGeometry( F.L );
   const st = P.MLRStarForPatternCentre( F.L.star.x, F.L.star.y, F.L.patternCentre.x, F.L.patternCentre.y, F.L.K );
   const p = P.MLROrderPosition( 1, 0, g, st.a0, st.b0 );
   const x0 = Math.round( F.L.star.x + p.x ) - 160;
   const y0 = Math.round( F.L.star.y + p.y ) - 100;
   const tw = 320;
   const th = 200;
   const grid = model.tile( x0, y0, tw, th, 1 );
   model.planes( grid, "After" );
   let changed = 0;
   for ( let j = 0; j < th; ++j )
      for ( let i = 0; i < tw; ++i )
      {
         const want = one[(y0 + j)*F.W + x0 + i];
         if ( !Object.is( grid.after[0][j*tw + i], want ) )
            assert.fail( "the tile differs from Apply at (" + i + ", " + j + ")" );
         if ( want !== plainApply[(y0 + j)*F.W + x0 + i] )
            ++changed;
      }
   assert.ok( changed > 500, changed + " samples of the tile changed by the value" );
   // the outline: (1,0) at 0 has no vane pass; (0,1) at 1.7 is outlined as at 1
   const o1 = P.MLROutlineMap( plan, F.tile );
   const o0 = P.MLROutlineMap( Plan( F, F.L, {} ), F.tile );
   const foot = Layer( F, WithVanes( F.L, null ), {}, "1,0" );
   let gone = 0;
   for ( let q = 0; q < o1.edges.length; ++q )
      if ( o1.edges[q] !== o0.edges[q] )
      {
         assert.ok( foot[q] !== 0 || (q % F.W > 0 && foot[q - 1] !== 0) || (q % F.W < F.W - 1 && foot[q + 1] !== 0) ||
                    (q >= F.W && foot[q - F.W] !== 0) || (q < o1.edges.length - F.W && foot[q + F.W] !== 0),
                    "an outline change outside (1,0) at sample " + q );
         ++gone;
      }
   assert.ok( gone > 100, gone + " outline samples gone from (1,0)" );
   const vaneCode = P.MLR_OUTLINE_VANE !== undefined ? P.MLR_OUTLINE_VANE : 4;
   const Count = ( o, code ) => o.edges.reduce( ( s, e, q ) => s + ((e === code && foot[q] !== 0) ? 1 : 0), 0 );
   assert.ok( Count( o0, vaneCode ) > 50, "(1,0)'s vane outline at 1: " + Count( o0, vaneCode ) );
   console.log( "      the outline: " + gone + " samples of (1,0)'s vane pass gone; " + changed + " tile samples changed" );
} );

// ----------------------------------------------------------------------------
// EOF MLRReflVane.test.js - Released 2026-12-02
// ----------------------------------------------------------------------------
