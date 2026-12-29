// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRInterior.test.js - Released 2026-11-30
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
 * Interior templates (milestone M10b, research R15): the brightness inside a
 * lattice disc as T( rho, psi ) in pupil coordinates, in place of the M9b
 * ramp.
 *
 * Renderer:
 * - a template equal to the ramp renders as the ramp, in each of the three
 *   disc renderers (plain, the kappa map, the M9b pupil terms);
 * - mirror turns psi the other way (the sine terms change sign);
 * - without a template nothing changes.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRemoval.js" ) ).context;

/*
 * A small lattice: first orders about 800 px from the pattern centre, disc
 * 300 px, obstructed; extra adds or overrides fields (kappa, pupil terms).
 */
function Lattice( extra )
{
   return Object.assign( { K: 5000, s: 0.16, discRadius: 300, epsilon: 0.3, phi: 0.1, maxOrder: 2, gradient: 0.4,
                           edgeWidth: 4 }, extra || {} );
}

function Render( lattice, m, n )
{
   const geometry = P.MLRLatticeGeometry( lattice );
   const tile = P.MLRNewTile( 0, 0, 900, 700, 4 );
   const star = { x: 1800, y: 1400, a0: 0, b0: 0 };
   return P.MLRRenderOrder( tile, star, geometry, m, n, { edgeWidth: geometry.edgeWidth } );
}

function Compare( a, b )
{
   let worst = 0;
   let peak = 0;
   for ( let q = 0; q < a.length; ++q )
   {
      worst = Math.max( worst, Math.abs( a[q] - b[q] ) );
      peak = Math.max( peak, Math.abs( a[q] ) );
   }
   return { worst, peak };
}

// ----------------------------------------------------------------------------

for ( const [ name, extra ] of [ [ "plain", {} ], [ "kappa map", { kappa: -0.08 } ],
                                 [ "M9b pupil terms", { obliquity: true, edgeTail: 0.3, edgeTailLength: 12 } ] ] )
   Test( "a template equal to the ramp renders as the ramp (" + name + ")", () =>
   {
      for ( const [ m, n ] of [ [ 1, 0 ], [ 0, -1 ], [ 1, 1 ], [ -2, 1 ] ] )
      {
         const ramp = Render( Lattice( extra ), m, n );
         const g = P.MLRClassGradient( P.MLRLatticeGeometry( Lattice( extra ) ),
                                       { i: Math.max( Math.abs( m ), Math.abs( n ) ), j: Math.min( Math.abs( m ), Math.abs( n ) ) } );
         const orders = {};
         orders[m + "," + n] = P.MLRInteriorFromRamp( g, 0, 0.05, 30, 2 );
         const tpl = Render( Lattice( Object.assign( {}, extra, { interior: { orders } } ) ), m, n );
         const c = Compare( ramp, tpl );
         assert.ok( c.peak > 0.5, "order (" + m + "," + n + ") is in the tile" );
         assert.ok( c.worst < 1e-6*c.peak, "order (" + m + "," + n + "): worst difference " + c.worst + " of " + c.peak );
      }
   } );

Test( "mirror turns psi the other way: the same as the sine terms negated; no template changes nothing", () =>
{
   const H = 3;
   const count = 30;
   const stride = 2*H + 1;
   const coef = new Float64Array( count*stride );
   for ( let k = 0; k < count; ++k )
   {
      coef[k*stride] = 1;
      coef[k*stride + 2] = 0.3;          // sin psi
      coef[k*stride + 5] = 0.2;          // cos 3 psi
      coef[k*stride + 6] = -0.15*k/count; // sin 3 psi, varying with rho
   }
   const tpl = { rho0: 0, step: 0.05, count, harmonics: H, coef, mirror: true };
   const flipped = Float64Array.from( coef );
   for ( let k = 0; k < count; ++k )
      for ( let h = 1; h <= H; ++h )
         flipped[k*stride + 2*h] = -flipped[k*stride + 2*h];
   const a = Render( Lattice( { interior: { orders: { "1,0": tpl } } } ), 1, 0 );
   const b = Render( Lattice( { interior: { orders: { "1,0": { rho0: 0, step: 0.05, count, harmonics: H, coef: flipped,
                                                                    mirror: false } } } } ), 1, 0 );
   const c = Compare( a, b );
   assert.ok( c.worst < 1e-6*c.peak, "mirror: worst " + c.worst );
   // another order has no template: drawn with the ramp, as without interior
   const d = Render( Lattice( { interior: { orders: { "1,0": tpl } } } ), 0, 1 );
   const e = Render( Lattice(), 0, 1 );
   assert.equal( Compare( d, e ).worst, 0, "an order without a template is unchanged" );
} );

// ----------------------------------------------------------------------------
// The fit (MLRInterior.js)
// ----------------------------------------------------------------------------

const I = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const M = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRMetrics.js" ) ).context;

/*
 * A stepped interior like R15's: the star-facing half of a disc 1.5, the
 * far half 0.3 (a Fourier series to the 7th harmonic), the same at every
 * radius.
 */
function StepTemplate()
{
   const H = 8;
   const count = 25;
   const stride = 2*H + 1;
   const coef = new Float64Array( count*stride );
   for ( let k = 0; k < count; ++k )
   {
      coef[k*stride] = 0.9;
      for ( let h = 1; h <= H; h += 2 )
         coef[k*stride + 2*h - 1] = -1.2*(2/Math.PI)*((((h - 1)/2) % 2 === 0) ? 1 : -1)/h;
   }
   return { rho0: 0, step: 0.05, count, harmonics: H, coef, mirror: false };
}

Test( "the turn classes: quarter turns share a class; (2,1) and (1,2) are mirror halves apart", () =>
{
   for ( const [ m, n ] of [ [ 1, 0 ], [ 0, 1 ], [ -1, 0 ], [ 0, -1 ] ] )
      assert.equal( I.MLRInteriorTurnKey( m, n ), "1,0" );
   for ( const [ m, n ] of [ [ 2, 1 ], [ -1, 2 ], [ -2, -1 ], [ 1, -2 ] ] )
      assert.equal( I.MLRInteriorTurnKey( m, n ), "2,1" );
   for ( const [ m, n ] of [ [ 1, 2 ], [ -2, 1 ], [ -1, -2 ], [ 2, -1 ] ] )
      assert.equal( I.MLRInteriorTurnKey( m, n ), "1,2" );
} );

Test( "noise free, no background: the cross-fitted templates recover a stepped interior that the ramp cannot draw", () =>
{
   const tpl = StepTemplate();
   const orders = {};
   for ( const [ m, n ] of [ [ 1, 0 ], [ 0, 1 ], [ -1, 0 ], [ 0, -1 ], [ 1, 1 ], [ -1, 1 ], [ -1, -1 ], [ 1, -1 ] ] )
      orders[m + "," + n] = tpl;
   const lattice = Lattice( { maxOrder: 1, gradient: 0 } );
   const geometry = I.MLRLatticeGeometry( lattice );
   const truth = I.MLRLatticeGeometry( Object.assign( {}, lattice, { interior: { orders } } ) );
   const tile = I.MLRNewTile( 0, 0, 900, 700, 4 );
   const star = { x: 1800, y: 1400, a0: 0, b0: 0 };
   const classes = I.MLROrderClasses( 1 );
   const data = new Float64Array( 900*700 );
   for ( const cl of classes )
      for ( const [ m, n ] of cl.orders )
      {
         const one = I.MLRRenderOrder( tile, star, truth, m, n, { edgeWidth: 4 } );
         for ( let q = 0; q < data.length; ++q )
            data[q] += 2*one[q];
      }
   const item = { geometry, star, classes, amplitudes: [ Float64Array.from( classes, () => 2 ) ],
                  lattice: { patternCentre: { x: 1800, y: 1400 } }, source: { x: 1800, y: 1400 } };
   // M10b's fit on the as-built edge (M11d's room off: the truth has none)
   const r = I.MLRInteriorFitItem( tile, item, data, new Uint8Array( data.length ).fill( 1 ), 0, { interiorReach: 0 }, null );
   for ( const key of [ "1,0", "1,1" ] )
   {
      const c = r.classes.find( q => q.key === key );
      assert.ok( c.used, key + ": " + c.reason );
      assert.ok( c.rssCross < 1e-4*c.rssRamp, key + ": cross-fitted RSS " + c.rssCross + " against the ramp's " + c.rssRamp );
   }
   // M11d (D108): with the room the dark side of each edge is stretched, so a
   // truth drawn on the as-built edge is followed to within the hats there
   const roomy = I.MLRInteriorFitItem( tile, item, data, new Uint8Array( data.length ).fill( 1 ), 0, {}, null );
   for ( const key of [ "1,0", "1,1" ] )
   {
      const c = roomy.classes.find( q => q.key === key );
      assert.ok( c.used && c.candidate === "pattern", key + ": " + c.reason );
      assert.ok( c.rssCross < 0.01*c.rssRamp, key + " with room: cross-fitted RSS " + c.rssCross + " against " + c.rssRamp );
   }
   assert.ok( roomy.reach !== null && roomy.reach.outer > 2, "the room: " + JSON.stringify( roomy.reach ) );
   for ( let a = 0; a < 360; a += 30 )
   {
      const psi = a*Math.PI/180;
      const fit = I.MLRInteriorValue( r.orders["1,0"], 0.6, Math.cos( psi ), Math.sin( psi ) );
      const want = I.MLRInteriorValue( tpl, 0.6, Math.cos( psi ), Math.sin( psi ) );
      assert.ok( Math.abs( fit - want ) < 0.03, "psi " + a + ": " + fit.toFixed( 3 ) + " against " + want.toFixed( 3 ) );
   }
} );

Test( "a ramp-drawn scene keeps the ramp: the pipeline with the interior stage is bit-identical to it off", () =>
{
   const sc = S.MLRSyntheticScene( S.MLRSyntheticSceneSpec( "obstructedVanes", { scale: 8 } ) );
   const o = { lengthScale: 8, factor: 2, pitchUm: 3.76, focalRatio: sc.truth.instrument.focalRatio,
               obstruction: sc.truth.instrument.obstruction, sImgUm: 7.52*8, s: 0.65628/3.76,
               vanes: { anglesDeg: [ 40.0, 129.5 ] }, outputs: { corrected: true, mask: null, grid: false } };
   const on = I.MLRRunPipeline( sc.composite, sc.width, sc.height, o );
   const off = I.MLRRunPipeline( sc.composite, sc.width, sc.height, Object.assign( {}, o, { interior: "off" } ) );
   for ( let c = 0; c < on.corrected.length; ++c )
      assert.ok( on.corrected[c].every( ( v, q ) => v === off.corrected[c][q] ), "channel " + c + " differs" );
   const used = [];
   for ( const L of on.lattices )
      for ( const c of (L.interiorClasses || []) )
         if ( c.used )
            used.push( c.key );
   assert.equal( used.length, 0, "classes given a template: " + used.join( " " ) );
}, { slow: true } );

Test( "Interior: ramp (adjust interior 0) draws the ramp where the lattice has templates", () =>
{
   const lattice = Object.assign( Lattice( { maxOrder: 1 } ), {
      interior: { orders: { "1,0": StepTemplate() } }, star: { x: 1800, y: 1400, rCore: 0 },
      patternCentre: { x: 1800, y: 1400 }, accepted: true,
      perChannel: [ { channel: 0, amplitudes: Float64Array.from( [ 1, 1 ] ), accepted: true } ] } );
   const tile = I.MLRNewTile( 0, 0, 900, 700, 4 );
   function Layer( L, adjust )
   {
      const plan = I.MLRRemovalPlan( [ L ], 3600, 2800, 1, { adjust: (adjust !== null) ? I.MLRNewAdjust( adjust ) : null } );
      return I.MLRRenderLatticeLayer( plan, tile )[0];
   }
   const ramp = Layer( Object.assign( {}, lattice, { interior: null } ), null );
   const asRamp = Layer( lattice, { interior: 0 } );
   const asPattern = Layer( lattice, {} );
   assert.ok( asRamp.every( ( v, q ) => v === ramp[q] ), "interior 0 is the ramp" );
   assert.ok( asPattern.some( ( v, q ) => Math.abs( v - ramp[q] ) > 1e-3 ), "interior 1 draws the template" );
} );

Test( "Soften edges blurs the templates along the radius: a radial step is smoothed, a flat template is unchanged", () =>
{
   const count = 41;
   const H = 2;
   const stride = 2*H + 1;
   const stepCoef = new Float64Array( count*stride );
   const flatCoef = new Float64Array( count*stride );
   for ( let k = 0; k < count; ++k )
   {
      stepCoef[k*stride] = (k < 20) ? 1 : 0.2;
      flatCoef[k*stride] = 0.7;
      flatCoef[k*stride + 2] = 0.3;
   }
   const step = { rho0: 0, step: 0.025, count, harmonics: H, coef: stepCoef, mirror: false };
   const flat = { rho0: 0, step: 0.025, count, harmonics: H, coef: flatCoef, mirror: false };
   const lattice = Object.assign( Lattice(), { interior: { orders: { "1,0": step, "0,1": flat } },
                                               star: { x: 0, y: 0, rCore: 0 }, patternCentre: { x: 0, y: 0 } } );
   assert.equal( I.MLRAdjustLattice( lattice, I.MLRNewAdjust( {} ), "S1" ).interior, lattice.interior, "no softening: the same" );
   const soft = I.MLRAdjustLattice( lattice, I.MLRNewAdjust( { softenEdges: 0.05 } ), "S1" ).interior;
   const s = soft.orders["1,0"];
   assert.ok( s.coef[19*stride] < 0.95 && s.coef[20*stride] > 0.25, "the step is smoothed: " + s.coef[19*stride] + ", " +
              s.coef[20*stride] );
   assert.ok( Math.abs( s.coef[5*stride] - 1 ) < 1e-9 && Math.abs( s.coef[35*stride] - 0.2 ) < 1e-9, "far from the step: unchanged" );
   const g = soft.orders["0,1"];
   for ( let a = 0; a < flatCoef.length; ++a )
      assert.ok( Math.abs( g.coef[a] - flatCoef[a] ) < 1e-12, "a flat template is unchanged" );
   assert.equal( lattice.interior.orders["1,0"].coef[19*stride], 1, "the input is not changed" );
} );

// ----------------------------------------------------------------------------
// Stage D: the centre ghost's radial profile (design 7.13)
// ----------------------------------------------------------------------------

Test( "ghost profile: zeros draw stage C's ramp; a profile adds q in pupil radius, clamped at 0; rho and u invert", () =>
{
   for ( const u of [ 0, 0.3, 0.6, 0.95, 1 ] )
      assert.ok( Math.abs( I.MLRGhostUOfRho( I.MLRGhostRhoOfU( u ) ) - u ) < 1e-12, "u " + u );
   const tile = I.MLRNewTile( 0, 0, 600, 500, 1 );
   const ghost = { cx: 300.5, cy: 250.5, R: 200, edgeWidth: 4, epsilon: 0.5, vanes: null, gradient: 0.3 };
   const plain = I.MLRRenderGhostDisc( tile, ghost, { weight: 2 } );
   const zeros = I.MLRRenderGhostDisc( tile, Object.assign( {}, ghost, { profile: new Float64Array( 65 ) } ), { weight: 2 } );
   const z = Compare( plain, zeros );
   assert.ok( z.worst <= 1e-6*z.peak, "zeros: " + JSON.stringify( z ) );
   const bump = I.MLRGhostProfileTable( [ 0.5, 0.75, 1 ], [ 0, 0.4, 0 ], 65 );
   const withBump = I.MLRRenderGhostDisc( tile, Object.assign( {}, ghost, { profile: bump } ), { weight: 2 } );
   // on the ring at 0.75 R: the ramp 1 + 0.3 (rho - 0.75)/0.5 plus 0.4, times 2
   const q = Math.round( 250 )*600 + Math.round( 300 + 150 );
   const rho = I.MLRGhostRhoOfU( 149.5/200 );
   const want = 2*(1 + 0.3*(rho - 0.75)/0.5 + 0.4*(1 - Math.abs( 149.5/200 - 0.75 )/0.25));
   assert.ok( Math.abs( withBump[q] - want ) < 0.01, "bump: " + withBump[q] + " against " + want );
   // towards the edge the bump goes linearly to 0: at 0.975 R it is 0.04
   const qe = 250*600 + 300 + 195;
   assert.ok( Math.abs( withBump[qe] - plain[qe] - 2*0.04 ) < 0.015, "near the edge: " + withBump[qe] + " against " +
              plain[qe] );
   const negative = I.MLRRenderGhostDisc( tile, Object.assign( {}, ghost, {
      profile: I.MLRGhostProfileTable( [ 0.5, 0.6, 0.9, 1 ], [ 0, -5, -5, 0 ], 65 ) } ), { weight: 2 } );
   assert.equal( negative[q], 0, "never negative in total" );
} );

Test( "ghost profile: Interior: ramp (adjust interior 0) draws stage C; the profile follows the size control", () =>
{
   const ghost = { id: "S1G1", sourceId: "S1", R0: 200, centre: { x: 300, y: 250 }, epsilon: 0.5, vanes: null, gradient: 0,
                   perChannel: [ { channel: 0, radius: 200, edgeWidth: 4, amplitude: 2, accepted: true,
                                   profile: { u: [ 0.5, 0.75, 1 ], q: [ 0, 0.8, 0 ] } } ],
                   selected: true, accepted: true, forced: false, enabled: true };
   const fit = I.MLRAdjustGhostChannel( ghost, 0, null, "S1" );
   assert.ok( fit.profile !== undefined && Math.abs( Math.max( ...fit.profile ) - 0.4 ) < 0.02, "q over the amplitude" );
   assert.equal( I.MLRAdjustGhostChannel( ghost, 0, I.MLRNewAdjust( { interior: 0 } ), "S1" ).profile, undefined,
                 "interior 0: no profile" );
   const big = I.MLRAdjustGhostChannel( ghost, 0, I.MLRNewAdjust( { ghostScale: 1.2 } ), "S1" );
   assert.equal( big.R, 240, "the size control" );
   assert.ok( big.profile.every( ( v, k ) => v === fit.profile[k] ), "the table is in pupil radius: unchanged" );
} );

/*
 * A one-channel frame with a power-law halo about (600, 500) (3 times the
 * ghost at its middle: a profile is measurable only where the halo is not
 * much brighter, MLR_GHOST_PROFILE_MODEL_ERROR), a sky level,
 * Gaussian noise, and an annulus of amplitude A (R 300, hole 0.5) centred 11
 * px from the halo, drawn with q( u ) = bump A sin( pi ( u - 0.5 )/0.5 ). The
 * source and its ghost as the ghost fit leaves them (stage C: the level A).
 */
function GhostProfileScene( bump )
{
   const W = 1200;
   const H = 1000;
   const A = 0.002;
   const sky = 0.01;
   const ghost = { id: "S1G1", sourceId: "S1", R0: 300, centre: { x: 610, y: 505 }, epsilon: 0.5, vanes: null, gradient: 0,
                   perChannel: [ { channel: 0, radius: 300, edgeWidth: 4, amplitude: A, accepted: true } ],
                   selected: true, accepted: true, forced: false, enabled: true };
   const u = [];
   const v = [];
   for ( let k = 0; k <= 40; ++k )
   {
      u.push( 0.5 + 0.5*k/40 );
      v.push( bump*Math.sin( Math.PI*k/40 ) );
   }
   const drawn = I.MLRRenderGhostDisc( I.MLRNewTile( 0, 0, W, H, 1 ),
                                       { cx: 610, cy: 505, R: 300, edgeWidth: 4, epsilon: 0.5, vanes: null, gradient: 0,
                                         profile: I.MLRGhostProfileTable( u, v, 65 ) }, { weight: A } );
   let seed = 12345;
   const Uniform = () =>
   {
      seed = (seed*1103515245 + 12345) % 2147483648;
      return (seed + 0.5)/2147483648;
   };
   const img = new Float32Array( W*H );
   for ( let j = 0; j < H; ++j )
      for ( let i = 0; i < W; ++i )
      {
         const r = Math.max( 20, Math.hypot( i + 0.5 - 600, j + 0.5 - 500 ) );
         const noise = 0.001*Math.sqrt( -2*Math.log( Uniform() ) )*Math.cos( 2*Math.PI*Uniform() );
         img[j*W + i] = sky + 0.125*Math.pow( r/50, -2 ) + drawn[j*W + i] + noise;
      }
   const maps = I.MLRBuildMaps( [ img ], W, H, 2 );
   const source = { id: "S1", x: 600, y: 500, rCore: 0, lattices: [], ghosts: [ ghost ],
                    halo: { x: 600, y: 500, coefficients: [ null ], poly: null } };
   const skyModel = { coefficients: [ sky, 0, 0, 0, 0, 0 ], xc: 0, yc: 0, scale: 1 };
   return { maps, source, skyModel, ghost, A, u, v };
}

Test( "ghost profile: a bump inside the annulus is measured and kept; a flat annulus keeps stage C", () =>
{
   const sc = GhostProfileScene( 0.5 );
   I.MLRFitGhostProfiles( sc.maps, [ sc.source ], [], [ sc.skyModel ], null, {} );
   const pc = sc.ghost.perChannel[0];
   const report = sc.ghost.profileReport.channels[0];
   assert.ok( pc.profile !== null, "kept: " + JSON.stringify( report ) );
   let worst = 0;
   for ( let k = 1; k + 1 < pc.profile.u.length; ++k )
   {
      const want = 0.5*Math.sin( Math.PI*(pc.profile.u[k] - 0.5)/0.5 );
      if ( pc.profile.q[k] !== 0 )
         worst = Math.max( worst, Math.abs( pc.profile.q[k]/sc.A - want ) );
   }
   assert.ok( worst < 0.06, "q against the truth, share of A: " + worst.toFixed( 3 ) );
   const flat = GhostProfileScene( 0 );
   I.MLRFitGhostProfiles( flat.maps, [ flat.source ], [], [ flat.skyModel ], null, {} );
   const fpc = flat.ghost.perChannel[0];
   const fr = flat.ghost.profileReport.channels[0];
   assert.ok( fpc.profile === null || fr.max < 0.05, "a flat annulus: " + JSON.stringify( fr ) );
} );

// ----------------------------------------------------------------------------
// EOF MLRInterior.test.js - Released 2026-11-30

Test( "ghost profile: never worse on the starless master and its starred twin (synthetic truth)", () =>
{
   for ( const name of [ "starlessMaster", "starlessMasterStar" ] )
   {
      const sc = S.MLRSyntheticScene( S.MLRSyntheticSceneSpec( name, {} ) );
      const f = sc.scale;
      const o = { lengthScale: f, factor: 2, pitchUm: 3.76, focalRatio: sc.truth.instrument.focalRatio,
                  obstruction: sc.truth.instrument.obstruction, sImgUm: 3.76*f, s: 0.65628/3.76,
                  outputs: { corrected: true, mask: null }, fitDistortion: false, vanes: { anglesDeg: [ 40.8, 130.65 ] } };
      const on = I.MLRRunPipeline( sc.composite, sc.width, sc.height, o );
      const off = I.MLRRunPipeline( sc.composite, sc.width, sc.height, Object.assign( {}, o, { ghostProfile: false } ) );
      const eOn = M.MLRResidualArtifactEnergy( on.corrected, sc.clean, sc.artifact ).ratio;
      const eOff = M.MLRResidualArtifactEnergy( off.corrected, sc.clean, sc.artifact ).ratio;
      assert.ok( eOn <= eOff + 0.002, name + ": residual energy " + eOn + " with the profile, " + eOff + " without" );
   }
}, { slow: true } );


// ----------------------------------------------------------------------------
// D32: edge alignment (warped images)
// ----------------------------------------------------------------------------

Test( "D32 edge alignment: a disc drawn shifted, larger and elliptic is measured back; the other discs stay put", () =>
{
   const flat = I.MLRInteriorFromRamp( 0, 0, 0.05, 23, 2 );
   const orders = {};
   for ( const key of [ "1,0", "0,1", "-1,0", "0,-1", "1,1", "-1,1", "1,-1", "-1,-1" ] )
      orders[key] = flat;
   const truth = { tx: 6, ty: -4, outer: Float64Array.from( [ 0.01, 0, 0, 0.012, 0 ] ), hole: new Float64Array( 5 ) };
   const base = Object.assign( Lattice( { maxOrder: 1, gradient: 0 } ), {
      star: { x: 1800, y: 1400, rCore: 0 }, patternCentre: { x: 1800, y: 1400 }, accepted: true,
      perChannel: [ { channel: 0, amplitudes: Float64Array.from( [ 1, 1 ] ), accepted: true } ] } );
   const tile = I.MLRNewTile( 0, 0, 900, 700, 4 );
   const Plan = interior => I.MLRRemovalPlan( [ Object.assign( {}, base, { interior } ) ], 3600, 2800, 1, {} );
   const data = Float64Array.from( I.MLRRenderLatticeLayer( Plan( { orders, align: { "1,0": truth } } ), tile )[0] );
   const usable = new Uint8Array( 900*700 ).fill( 1 );
   // D32's own estimator, on the as-built edge (M11d's four-term estimator:
   // the test alignShift below)
   const r = I.MLRInteriorAlignItem( tile, Plan( { orders } ).items[0], data, usable, 0, orders,
                                     { alignEstimator: "shift", interiorReach: 0 } );
   const a = r.align["1,0"];
   assert.ok( Math.abs( a.tx - 6 ) < 1 && Math.abs( a.ty + 4 ) < 1, "translation " + a.tx.toFixed( 2 ) + ", " + a.ty.toFixed( 2 ) );
   assert.ok( Math.abs( a.outer[0] - 0.01 ) < 0.002, "size " + a.outer[0].toFixed( 4 ) );
   assert.ok( Math.abs( a.outer[3] - 0.012 ) < 0.003, "ellipticity " + a.outer[3].toFixed( 4 ) );
   assert.ok( I.MLRAlignReach( a.hole ) < 0.003, "the hole edge stays: " + I.MLRAlignReach( a.hole ).toFixed( 4 ) );
   for ( const key in r.align )
      if ( key !== "1,0" )
      {
         const b = r.align[key];
         assert.ok( Math.hypot( b.tx, b.ty ) < 0.5 && I.MLRAlignReach( b.outer ) < 0.002 && I.MLRAlignReach( b.hole ) < 0.002,
                    key + " moved: " + JSON.stringify( { tx: b.tx, ty: b.ty, outer: Array.from( b.outer ) } ) );
      }
   // drawn with the fitted alignment, the disc matches the data
   const fitted = I.MLRRenderLatticeLayer( Plan( { orders, align: r.align } ), tile )[0];
   const plain = I.MLRRenderLatticeLayer( Plan( { orders } ), tile )[0];
   let e0 = 0;
   let e1 = 0;
   for ( let q = 0; q < data.length; ++q )
   {
      e0 += (data[q] - plain[q])*(data[q] - plain[q]);
      e1 += (data[q] - fitted[q])*(data[q] - fitted[q]);
   }
   assert.ok( e1 < 0.05*e0, "residual " + (e1/e0).toFixed( 4 ) + " of the unaligned one" );
} );

// ----------------------------------------------------------------------------
// M11d (design 7.26, revision 8.12): the halves, the room, the radial table,
// the alignment's estimator and keep rule
// ----------------------------------------------------------------------------

/*
 * The interior stage alone on a stage scene (MLRSyntheticStageScene()).
 */
function StageFit( spec, options )
{
   const sc = S.MLRSyntheticStageScene( spec );
   I.MLRFitInterior( sc.maps, sc.sources, sc.lattices, null, sc.flags, Object.assign( { ref: 0 }, options || {} ) );
   return sc;
}

function StageLayer( sc, lattice )
{
   const plan = I.MLRRemovalPlan( [ lattice || sc.lattice ], sc.maps.fullWidth, sc.maps.fullHeight, 1, {} );
   return { plan, model: I.MLRRenderLatticeLayer( plan, sc.tile )[0] };
}

/*
 * A radial template (harmonics 1): the ramp 1 + 0.4 rho cos psi plus a
 * bright rim of height a just inside the outer edge and just outside the
 * hole (Gaussian, 0.02 radii).
 */
function RimTemplate( a )
{
   const count = 111;
   const coef = new Float64Array( count*3 );
   for ( let k = 0; k < count; ++k )
   {
      const rho = k*0.01;
      coef[k*3] = 1 + a*Math.exp( -0.5*Math.pow( (rho - 0.95)/0.02, 2 ) ) + a*Math.exp( -0.5*Math.pow( (rho - 0.33)/0.02, 2 ) );
      coef[k*3 + 1] = 0.4*rho;
   }
   return { rho0: 0, step: 0.01, count, harmonics: 1, coef, mirror: false };
}

Test( "halves (D114): floor( a/2 ) mod 2 of the image azimuth about the disc's unaligned centre", () =>
{
   const tile = I.MLRNewTile( 0, 0, 200, 200, 4 );
   const centre = { x: 401.5, y: 401.5 };
   const q = [];
   const want = [];
   for ( const deg of [ 1, 3, 5, 89, 91, 181, 183, 359 ] )
   {
      const i = Math.round( (centre.x + 300*Math.cos( deg*Math.PI/180 ) - 1.5)/4 );
      const j = Math.round( (centre.y + 300*Math.sin( deg*Math.PI/180 ) - 1.5)/4 );
      q.push( j*200 + i );
      let a = Math.atan2( I.MLRTileCentre( 0, j, 4 ) - centre.y, I.MLRTileCentre( 0, i, 4 ) - centre.x )*180/Math.PI;
      a = (a + 360) % 360;
      want.push( Math.floor( a/2 ) % 2 );
   }
   assert.deepEqual( Array.from( I.MLRInteriorHalves( tile, centre, q ) ), want );
   const g = I.MLRLatticeGeometry( Lattice() );
   const c = I.MLRInteriorDiscCentre( { x: 1800, y: 1400, a0: 0, b0: 0 }, g, 1, 0 );
   const u = I.MLROrderDirection( 1, 0, g.s, 0, 0, g.phi );
   Near( Math.hypot( c.x - 1800, c.y - 1400 ), g.K*Math.hypot( u.a, u.b )/Math.sqrt( 1 - u.a*u.a - u.b*u.b ), 1e-9, "the centre" );
} );

Test( "reach (D108): the room on the fits in hand (OIII 2.58 on both edges, IC2220 2 with its tail, Hα none); interiorReach 0: none", () =>
{
   const G = extra => I.MLRLatticeGeometry( Object.assign( { K: 19013.4, s: 0.17, discRadius: 1158.9, epsilon: 0.525, phi: 0 }, extra ) );
   const oiii = I.MLRInteriorReach( G( { edgeWidth: 45 } ), {} );
   Near( oiii.outer, 2.575, 0.01, "OIII outer" );
   Near( oiii.hole, 2.575, 0.01, "OIII hole" );
   Near( I.MLRInteriorReachPx( G( { edgeWidth: 45 } ), oiii ).outer, 57.9, 0.1, "OIII 58 px" );
   const ic = I.MLRInteriorReach( I.MLRLatticeGeometry( { K: 6408.8, s: 0.17, discRadius: 411, epsilon: 0.43, phi: 0, edgeWidth: 123.6,
                                                          edgeTail: 0.5, edgeTailLength: 10.7 } ), {} );
   Near( ic.outer, 2, 0.01, "IC2220: a tail that ends short is stretched with its ramp" );
   assert.equal( I.MLRInteriorReach( G( { K: 18718.5, discRadius: 1142.2, epsilon: 0.537, edgeWidth: 50.5, edgeTail: 0.5,
                                          edgeTailLength: 25.7, holeEdgeWidth: 35.8 } ), {} ), null, "Hα: the tail is the room" );
   assert.equal( I.MLRInteriorReach( G( { edgeWidth: 45 } ), { interiorReach: 0 } ), null, "interiorReach 0" );
   // the layout: OIII's room lies inside the as-built range
   assert.deepEqual( I.MLRInteriorLayout( G( { edgeWidth: 45 } ), 8, oiii ), I.MLRInteriorLayout( G( { edgeWidth: 45 } ), 8 ) );
} );

/*
 * As built (design 9.1 asked 2 % at the edge): the prior's factor q has a
 * kink where the as-built ramp ends, and hats 8 px apart on a 16 px edge
 * hold it to about 11 % of the disc next to the edges; beyond two hat steps
 * from an edge the prior is the ramp to 1e-3.
 */
Test( "reachPrior: a ramp-drawn class given the prior table with room is drawn as the ramp (the hats' spacing at the edge, 1e-3 elsewhere)", () =>
{
   const geometry = I.MLRLatticeGeometry( Lattice( { maxOrder: 1, edgeWidth: 16 } ) );
   const reach = I.MLRInteriorReach( geometry, {} );
   assert.ok( reach !== null && reach.outer >= 2, JSON.stringify( reach ) );
   const tile = I.MLRNewTile( 0, 0, 900, 700, 4 );
   const star = { x: 1800, y: 1400, a0: 0, b0: 0 };
   const layout = I.MLRInteriorLayout( geometry, 4, reach );
   const q = I.MLRInteriorRoomPrior( geometry, layout, reach, 4 );
   const buf = I.MLRNewCaptureBuffers( 900*700 );
   for ( const [ m, n ] of [ [ 1, 0 ], [ 0, -1 ], [ 1, 1 ] ] )
   {
      const g = I.MLRClassGradient( geometry, { i: Math.max( Math.abs( m ), Math.abs( n ) ), j: Math.min( Math.abs( m ), Math.abs( n ) ) } );
      const tpl = I.MLRInteriorFromRamp( g, layout.rho0, layout.step, layout.count, 1 );
      for ( let k = 0; k < layout.count; ++k )
         for ( let c = 0; c < 3; ++c )
            tpl.coef[k*3 + c] *= q[k];
      const orders = {};
      orders[m + "," + n] = tpl;
      const ramp = I.MLRRenderOrder( tile, star, geometry, m, n, { edgeWidth: geometry.edgeWidth } );
      const drawn = I.MLRRenderOrder( tile, star, Object.assign( {}, geometry, { interior: { orders, reach } } ), m, n,
                                      { edgeWidth: geometry.edgeWidth } );
      const cells = I.MLRRenderOrderCells( tile, star, geometry, m, n, buf, reach );
      let edge = 0;
      let elsewhere = 0;
      const inCells = new Set();
      for ( let t = 0; t < cells.q.length; ++t )
      {
         const k = cells.q[t];
         inCells.add( k );
         const d = Math.abs( drawn[k] - ramp[k] );
         if ( cells.rho[t] > 1 - 2*layout.step || cells.rho[t] < geometry.epsilon + 2*layout.step )
            edge = Math.max( edge, d );
         else
            elsewhere = Math.max( elsewhere, d );
      }
      for ( let k = 0; k < ramp.length; ++k )
         if ( !inCells.has( k ) )
            elsewhere = Math.max( elsewhere, Math.abs( drawn[k] - ramp[k] ) );
      assert.ok( edge <= 0.15, "(" + m + "," + n + ") at the edges: " + edge );
      assert.ok( elsewhere <= 1e-3, "(" + m + "," + n + ") elsewhere: " + elsewhere );
   }
} );

Test( "edgeRoom (hard): light 0.05 radii beyond both edges is drawn with the room; interiorReach 0 leaves it", () =>
{
   const tpl = StepTemplate();
   const Tails = options =>
   {
      const sc = StageFit( { seed: 5, noise: 0.02, edgeWidth: 4, truthEdgeWidth: 30, template: () => tpl, warped: false }, options );
      const { plan, model } = StageLayer( sc );
      const buf = I.MLRNewCaptureBuffers( 900*700 );
      const out = [];
      for ( const [ m, n ] of [ [ 1, 0 ], [ 0, 1 ], [ 1, 1 ] ] )
      {
         const cells = I.MLRInteriorRingCells( sc.tile, plan.items[0], m, n, buf, 0.1 );
         const s = { o: 0, co: 0, h: 0, ch: 0, m: 0, cm: 0 };
         for ( let t = 0; t < cells.q.length; ++t )
         {
            const q = cells.q[t];
            const left = sc.maps.mean[0][q] - sc.sky - model[q];
            const rho = cells.rho[t];
            if ( rho - 1 > 0.02 && rho - 1 < 0.045 )
            {
               s.o += left;
               ++s.co;
            }
            if ( 0.3 - rho > 0.02 && 0.3 - rho < 0.045 )
            {
               s.h += left;
               ++s.ch;
            }
            if ( rho > 0.4 && rho < 0.9 )
            {
               s.m += sc.truth.data[q];
               ++s.cm;
            }
         }
         out.push( { key: m + "," + n, outer: 100*s.o/s.co/(s.m/s.cm), hole: 100*s.h/s.ch/(s.m/s.cm) } );
      }
      return { sc, out };
   };
   const room = Tails( {} );
   assert.ok( room.sc.lattice.interior !== null && room.sc.lattice.interior.reach.outer > 2, "the room is stored" );
   for ( const r of room.out )
      assert.ok( Math.abs( r.outer ) <= 2 && Math.abs( r.hole ) <= 2, "with room, " + r.key + ": " + JSON.stringify( r ) );
   const none = Tails( { interiorReach: 0 } );
   for ( const r of none.out )
      assert.ok( r.outer > 6 && r.hole > 6, "without room, " + r.key + ": " + JSON.stringify( r ) );
}, { slow: true } );

Test( "radialClass (hard): a rim class whose pattern fails under noise takes the radial table; a stepped class keeps its pattern", () =>
{
   const rim = RimTemplate( 0.6 );
   const step = StepTemplate();
   const sc = StageFit( { seed: 1, noise: 0.75, edgeWidth: 4, template: ( m, n ) => (m !== 0 && n !== 0) ? step : rim, warped: false } );
   const c10 = sc.lattice.interiorClasses.find( c => c.key === "1,0" );
   const c11 = sc.lattice.interiorClasses.find( c => c.key === "1,1" );
   assert.equal( c10.candidate, "radial", c10.reason );
   assert.ok( c10.used && c10.rimRatio <= 0.9, "rim ratio " + c10.rimRatio );
   assert.equal( sc.lattice.interior.orders["1,0"].radial, true );
   assert.equal( sc.lattice.interior.orders["1,0"].harmonics, 1 );
   assert.equal( c11.candidate, "pattern", c11.reason );
   // the rim's leftover against the truth: at most half the ramp's
   const { plan, model } = StageLayer( sc );
   const orders = Object.assign( {}, sc.lattice.interior.orders );
   for ( const key of [ "1,0", "0,1", "-1,0", "0,-1" ] )
      delete orders[key];
   const ramp = StageLayer( sc, Object.assign( {}, sc.lattice, { interior: Object.assign( {}, sc.lattice.interior, { orders } ) } ) ).model;
   const buf = I.MLRNewCaptureBuffers( 900*700 );
   let eR = 0;
   let eT = 0;
   for ( const [ m, n ] of [ [ 1, 0 ], [ 0, 1 ], [ -1, 0 ], [ 0, -1 ] ] )
   {
      const cells = I.MLRInteriorRingCells( sc.tile, plan.items[0], m, n, buf, 0.1 );
      for ( let t = 0; t < cells.q.length; ++t )
      {
         const rho = cells.rho[t];
         if ( Math.abs( rho - 1 ) < 0.06 || Math.abs( rho - 0.3 ) < 0.06 )
         {
            const q = cells.q[t];
            eT += (sc.truth.data[q] - model[q])*(sc.truth.data[q] - model[q]);
            eR += (sc.truth.data[q] - ramp[q])*(sc.truth.data[q] - ramp[q]);
         }
      }
   }
   assert.ok( Math.sqrt( eT ) <= 0.5*Math.sqrt( eR ), "rim leftover rms " + Math.sqrt( eT/eR ).toFixed( 3 ) + " of the ramp's" );
}, { slow: true } );

Test( "alignBrightness (hard): one disc brighter and dimmer by 0.3 by sector, not displaced: four terms leave its edges, D32's moves them", () =>
{
   const tpl = StepTemplate();
   const W = Math.sqrt( 16 + 16*16 );
   const spec = { seed: 3, noise: 0.02, edgeWidth: 16, template: () => tpl,
                  sector: ( m, n, phi ) => (m === 1 && n === 0) ? 1 + 0.3*Math.sign( Math.cos( 2*phi ) ) : 1 };
   const four = StageFit( spec );
   for ( const d of four.lattice.interiorAlignment.discs )
   {
      const t = Math.hypot( d.txPx, d.tyPx );
      assert.ok( t + d.outerPx <= 0.15*W && t + d.holePx <= 0.15*W, d.order + ": " + JSON.stringify( d ) );
   }
   const bright = four.lattice.interiorAlignment.discs.find( d => d.order === "1,0" );
   const aRms = Math.sqrt( (bright.aRms.outer*bright.aRms.outer + bright.aRms.hole*bright.aRms.hole)/2 );
   assert.ok( aRms >= 0.2 && aRms <= 0.4, "the rms of a: " + aRms );
   const shift = StageFit( spec, { alignEstimator: "shift" } );
   const moved = shift.lattice.interiorAlignment.discs.find( d => d.order === "1,0" );
   assert.ok( Math.max( moved.outerPx, moved.holePx ) >= 0.25*W, "D32's estimator moves the edge: " + JSON.stringify( moved ) );
}, { slow: true } );

/*
 * The four-term estimator needs an edge that the grid resolves (OIII: a 45
 * px edge on 8 px cells): on the D32 test's 4 px edge (1.4 cells) a 6 px
 * shift is beyond its linearisation and its sectors are refused, so this
 * test draws the D32 disc with a 16 px edge. The templates are fixed here
 * (not fitted with the room), so the room is off.
 */
Test( "alignShift: the D32 test's disc (shifted, larger, elliptic) with a brightness step is measured back on half the cells", () =>
{
   const flat = I.MLRInteriorFromRamp( 0, 0, 0.05, 23, 2 );
   const truth = { tx: 6, ty: -4, outer: Float64Array.from( [ 0.01, 0, 0, 0.012, 0 ] ), hole: new Float64Array( 5 ) };
   const sc = S.MLRSyntheticStageScene( { noise: 0, edgeWidth: 16, template: () => flat, align: ( m, n ) => (m === 1 && n === 0) ? truth : null,
                                          sector: ( m, n, phi ) => (m === 1 && n === 0) ? 1 + 0.3*Math.sign( Math.cos( phi ) ) : 1 } );
   const orders = {};
   for ( const key of [ "1,0", "0,1", "-1,0", "0,-1", "1,1", "-1,1", "1,-1", "-1,-1" ] )
      orders[key] = flat;
   const plan = I.MLRRemovalPlan( [ Object.assign( {}, sc.lattice, { interior: { orders } } ) ], 3600, 2800, 1, {} );
   const target = Float64Array.from( sc.maps.mean[0], v => v - sc.sky );
   const r = I.MLRInteriorAlignItem( sc.tile, plan.items[0], target, new Uint8Array( target.length ).fill( 1 ), 0, orders,
                                     { interiorReach: 0 } );
   const a = r.align["1,0"];
   assert.ok( Math.abs( a.tx - 6 ) < 1 && Math.abs( a.ty + 4 ) < 1, "translation " + a.tx.toFixed( 2 ) + ", " + a.ty.toFixed( 2 ) );
   assert.ok( Math.abs( a.outer[0] - 0.01 ) < 0.002, "size " + a.outer[0].toFixed( 4 ) );
   assert.ok( Math.abs( a.outer[3] - 0.012 ) < 0.003, "ellipticity " + a.outer[3].toFixed( 4 ) );
   assert.ok( I.MLRAlignReach( a.hole ) < 0.003, "the hole edge stays: " + I.MLRAlignReach( a.hole ).toFixed( 4 ) );
   for ( const key in r.align )
      if ( key !== "1,0" )
      {
         const b = r.align[key];
         assert.ok( Math.hypot( b.tx, b.ty ) < 0.5 && I.MLRAlignReach( b.outer ) < 0.002 && I.MLRAlignReach( b.hole ) < 0.002,
                    key + " moved: " + JSON.stringify( { tx: b.tx, ty: b.ty, outer: Array.from( b.outer ) } ) );
      }
   const d = r.report.find( x => x.order === "1,0" );
   assert.ok( d.sectors.outer >= 18 && d.aRms.outer > 0.2, "half the cells still fill the sectors; the step is in a: " + JSON.stringify( d ) );
} );

/*
 * Displaced discs of both classes, each its own way (0.02 radii, or 6 px),
 * the first orders only, or brightness steps only.
 */
function KeepSpec( kind )
{
   const tpl = StepTemplate();
   const moves = { "1,0": [ 0, 0, 0.02 ], "-1,0": [ 0, 0, -0.02 ], "0,1": [ 6, 0, 0 ], "0,-1": [ 0, -6, 0 ],
                   "1,1": [ 0, 0, 0.02 ], "-1,-1": [ 0, 0, -0.02 ], "-1,1": [ -6, 0, 0 ], "1,-1": [ 0, 6, 0 ] };
   const spec = { seed: 11, noise: 0.02, edgeWidth: 16, template: () => tpl };
   if ( kind === "displaced" || kind === "firstOnly" )
      spec.align = ( m, n ) =>
      {
         const v = moves[m + "," + n];
         if ( v === undefined || (kind === "firstOnly" && m !== 0 && n !== 0) )
            return null;
         return { tx: v[0], ty: v[1], outer: Float64Array.from( [ v[2], 0, 0, 0, 0 ] ), hole: Float64Array.from( [ v[2], 0, 0, 0, 0 ] ) };
      };
   if ( kind === "bright" )
      spec.sector = ( m, n, phi ) => 1 + 0.3*Math.sign( Math.cos( 2*phi ) );
   return spec;
}

Test( "alignKeepRing (hard): displaced discs keep their alignment on the ring score; brightness steps alone do not (D32's rule kept them)", () =>
{
   const a = StageFit( KeepSpec( "displaced" ) ).lattice.interiorAlignment;
   assert.ok( a.kept, JSON.stringify( a.classes ) );
   for ( const c of a.classes )
      assert.ok( c.kept && c.ringAfter <= 0.7*c.ringBefore, c.key + ": " + c.reason );
   const b = StageFit( KeepSpec( "bright" ) ).lattice.interiorAlignment;
   assert.ok( !b.kept && b.classes.every( c => !c.kept ), "brightness only, ring rule: " + JSON.stringify( b.classes.map( c => c.reason ) ) );
   const old = StageFit( KeepSpec( "bright" ), { alignEstimator: "shift", alignKeep: "edgeRss" } ).lattice.interiorAlignment;
   assert.ok( old.kept, "D32's estimator and rule keep it (the fault removed): " + (old.rssEdgeAfter/old.rssEdgeBefore) );
}, { slow: true } );

Test( "alignPerClass: the first orders displaced, the diagonals not: each class has its own verdict, the diagonals stay put", () =>
{
   const sc = StageFit( Object.assign( KeepSpec( "firstOnly" ), { noise: 0.04 } ) );
   const a = sc.lattice.interiorAlignment;
   const first = a.classes.find( c => c.key === "1,0" );
   const diag = a.classes.find( c => c.key === "1,1" );
   assert.ok( first.kept, first.reason );
   assert.ok( !diag.kept, diag.reason );
   for ( const c of [ first, diag ] )
      assert.ok( c.ringBefore > 0 && c.ringAfter > 0 && typeof c.reason === "string" && c.discs.length === 4, JSON.stringify( c ) );
   const align = sc.lattice.interior.align;
   for ( const key of [ "1,1", "-1,1", "1,-1", "-1,-1" ] )
      assert.equal( align[key], undefined, key + " is drawn where the fit put it" );
   assert.ok( align["1,0"] !== undefined && align["0,-1"] !== undefined, "the first orders are aligned" );
}, { slow: true } );

Test( "regressionM11c: the warped stepped scene under \"m11c\": no room, no ownRings, candidates ramp or pattern, the old alignment report", () =>
{
   const opts = I.MLRRegressionOptions( "m11c", { ref: 0 } );
   const L = StageFit( KeepSpec( "displaced" ), opts ).lattice;
   assert.ok( L.interior !== null && L.interior.reach === undefined, "no reach" );
   assert.equal( L.ownRings, undefined );
   assert.ok( L.interiorClasses.every( c => c.candidate === "ramp" || c.candidate === "pattern" ) );
   assert.deepEqual( Object.keys( L.interiorAlignment ).sort(), [ "discs", "kept", "rssEdgeAfter", "rssEdgeBefore" ] );
   assert.equal( opts.analysis.pairRule, false );
   // every earlier level sets the same values, below the caller's own
   for ( const level of [ "m11b", "m10e", "m10e1", "m10d", "m10c", "m9b", "m9", "m8" ] )
   {
      const o = I.MLRRegressionOptions( level, { alignKeep: "ring" } );
      assert.ok( o.interiorReach === 0 && o.interiorRadial === false && o.interiorFeet === false && o.interiorRings === false &&
                 o.alignEstimator === "shift" && o.alignKeep === "ring" && o.analysis.pairRule === false, level );
   }
}, { slow: true } );

Test( "regressionM11c: obstructedVanes under \"m11c\": no room, candidates ramp or pattern, the old alignment report", () =>
{
   const sc = S.MLRSyntheticScene( S.MLRSyntheticSceneSpec( "obstructedVanes", {} ) );
   const o = { lengthScale: sc.scale, factor: 2, pitchUm: 3.76, focalRatio: sc.truth.instrument.focalRatio,
               obstruction: sc.truth.instrument.obstruction, sImgUm: 7.52*sc.scale, s: 0.65628/3.76,
               vanes: { anglesDeg: [ 40.0, 129.5 ] }, outputs: { corrected: true, mask: null, grid: false } };
   const r = I.MLRRunPipeline( sc.composite, sc.width, sc.height, I.MLRRegressionOptions( "m11c", o ) );
   for ( const L of r.lattices )
   {
      assert.ok( L.interior === null || L.interior === undefined || L.interior.reach === undefined, "no reach" );
      assert.equal( L.ownRings, undefined );
      for ( const c of (L.interiorClasses || []) )
         assert.ok( c.candidate === undefined || c.candidate === "ramp" || c.candidate === "pattern", c.candidate );
      assert.ok( L.interiorAlignment === null || L.interiorAlignment === undefined || L.interiorAlignment.classes === undefined );
   }
}, { slow: true } );
