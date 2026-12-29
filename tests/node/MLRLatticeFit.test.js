// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRLatticeFit.test.js - Released 2026-11-29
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
 * Tests of milestone M6 (design section 12, revision 6): the lattice fit
 * (MLRLatticeFit.js), the lattice-only removal (MLRRemoval.js) and the masks
 * (MLRMask.js), with the forward-model and renderer additions they use.
 *
 * Scenes are the standard ones at their default scale 8 (the contributed
 * RCOS-like case at 16), fitted on maps of factor 2, about the true source
 * (M6 fits "about a given centre"; M7 finds it). Lengths in the criteria are
 * full-scale pixels: a scene of scale f is geometrically similar, so its
 * errors are multiplied by f before they are compared. The measured numbers
 * are printed by the last test.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near, ArrayIdentical } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const F = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRLatticeFit.js" ) ).context;
const K = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRMask.js" ) ).context;
const M = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRMetrics.js" ) ).context;

const FACTOR = 2;
const HALPHA_S = 0.65628/3.76;
const s_report = {};

// ----------------------------------------------------------------------------
// Scenes, fits and removals (cached)
// ----------------------------------------------------------------------------

const s_scenes = {};
const s_fits = {};

function Scene( name, options, change )
{
   const key = name + JSON.stringify( options || {} ) + (change ? change.toString() : "");
   if ( s_scenes[key] === undefined )
   {
      const spec = S.MLRSyntheticSceneSpec( name, options || {} );
      if ( change )
         change( spec );
      s_scenes[key] = S.MLRSyntheticScene( spec );
   }
   return s_scenes[key];
}

function LatticeTruth( scene )
{
   return scene.truth.components.find( c => c.part === "lattice" ) || null;
}

/*
 * The fit options a pipeline would give for a scene: the source and core
 * from the truth (M6 works about a given centre), the train (N, epsilon and
 * vanes of the profile), the sampling, s for narrowband, the ghost edges.
 */
function FitOptions( scene, extra )
{
   const mono = scene.channelCount === 1;
   const ghosts = scene.truth.components.filter( c => c.part === "zero" ).map( z => ( {
      cx: z.centre.x, cy: z.centre.y, R0: Math.max( ...z.R0 ), edgeWidth: Math.max( ...z.edgeWidth ) } ) );
   const o = {
      star: scene.truth.star,
      focalRatio: scene.truth.instrument.focalRatio,
      obstruction: scene.truth.instrument.obstruction,
      sImgUm: (mono ? 7.52 : 3.76)*scene.scale,
      pitchUm: 3.76,
      ghostEdges: ghosts
   };
   if ( mono )
      o.s = HALPHA_S;
   return Object.assign( o, extra || {} );
}

function Fit( key, scene, options )
{
   if ( s_fits[key] === undefined )
   {
      const t = process.hrtime.bigint();
      const maps = F.MLRBuildMaps( scene.composite, scene.width, scene.height, FACTOR );
      const result = F.MLRFitLattice( maps, FitOptions( scene, options ) );
      s_fits[key] = { scene, result, seconds: Number( process.hrtime.bigint() - t )/1e9 };
   }
   return s_fits[key];
}

function Removal( fit, planOptions )
{
   const sc = fit.scene;
   const plan = K.MLRRemovalPlan( fit.result.lattices, sc.width, sc.height, sc.channelCount, planOptions || {} );
   return K.MLRApplyRemoval( sc.composite, sc.width, sc.height, plan, { skyModels: fit.result.skyModels, keepModel: true } );
}

function WindowFit()
{
   // one lattice: the second-lattice scan is tested on obstructedVanes (mono, cheaper)
   return Fit( "window", Scene( "window" ), { maxLattices: 1 } );
}

function VanesFit()
{
   return Fit( "obstructedVanes", Scene( "obstructedVanes" ), { vanes: { anglesDeg: [ 40.0, 129.5 ] } } );
}

/*
 * Errors of a fitted lattice against the truth, in full-scale pixels.
 */
function GeometryErrors( scene, lattice )
{
   const t = LatticeTruth( scene );
   const f = scene.scale;
   const ladder = [ 0, 1, 2 ].map( k => Math.abs( lattice.ladder[k] - t.ladder[k] )*f );
   return {
      ladder,
      discRel: Math.abs( lattice.discRadius/t.discRadius - 1 ),
      centre: Math.hypot( lattice.patternCentre.x - t.patternCentre.x, lattice.patternCentre.y - t.patternCentre.y )*f,
      KRel: Math.abs( lattice.K/t.K - 1 ),
      epsilon: Math.abs( lattice.epsilon - t.epsilon )
   };
}

// ----------------------------------------------------------------------------
// Building blocks: forward model and renderer additions
// ----------------------------------------------------------------------------

Test( "ladder: R6's Sirius radii from K 5569, s 0.1604, and K, s back from two radii in closed form", () =>
{
   const r = F.MLRLadderRadii( 5569, 0.1604, 3 );
   Near( r[0], 905, 1 );
   Near( r[1], 1886, 1 );
   Near( r[2], 3057, 1 );
   const ks = F.MLRLadderFromRadii( r[0], r[2], 3 );
   Near( ks.K, 5569, 1e-6 );
   Near( ks.s, 0.1604, 1e-12 );
   assert.equal( F.MLRLadderFromRadii( 900, 2700, 3 ), null, "equal steps are not a hyperbolic ladder" );
   assert.ok( Number.isNaN( F.MLRLadderRadius( 5569, 0.3, 4 ) ), "order 4 at s 0.3 does not propagate" );
} );

Test( "automatic maxOrder reaches the frame edge (window: order 4, frame-cut discs included); classes index", () =>
{
   const sc = Scene( "window" );
   const t = LatticeTruth( sc );
   const g = F.MLRLatticeGeometry( { K: t.K, s: t.s, discRadius: t.discRadius, band: t.band } );
   const star = { x: sc.truth.star.x, y: sc.truth.star.y, a0: sc.truth.star.a0, b0: sc.truth.star.b0 };
   const M4 = F.MLRAutoMaxOrder( g, star, sc.width, sc.height );
   assert.ok( M4 >= 4 && M4 <= 6, "maxOrder " + M4 );
   assert.equal( F.MLRAutoMaxOrder( g, { x: -1e5, y: -1e5, a0: 0, b0: 0 }, sc.width, sc.height ), 1, "far away: at least 1" );
   const classes = F.MLROrderClasses( 4 );
   for ( let k = 0; k < classes.length; ++k )
      assert.equal( F.MLRClassIndex( classes[k].i, classes[k].j ), k );
} );

Test( "Gaussian passband weights are symmetric, sum to 1 and favour the centre; top-hat stays the default", () =>
{
   const g = F.MLRPassbandSamples( 0.046, 5, "gaussian" );
   const t = F.MLRPassbandSamples( 0.046, 5 );
   Near( g.weights.reduce( ( a, b ) => a + b, 0 ), 1, 1e-12 );
   Near( g.weights[0], g.weights[4], 1e-15 );
   assert.ok( g.weights[2] > 2*g.weights[0] );
   assert.ok( t.weights.every( w => w === 0.2 ) );
} );

Test( "renderer: vane shadows (core depth, bright flanks, mask mode) and a per-class gradient", () =>
{
   const tile = F.MLRNewTile( 0, 0, 400, 400, 1 );
   const base = { K: 3000, s: 0.2, discRadius: 120, epsilon: 0.4, maxOrder: 1 };
   const star = { x: 200 - 3000*0.2/Math.sqrt( 1 - 0.04 ), y: 200, a0: 0, b0: 0 };
   function At( geometry, rho, deg )
   {
      const img = F.MLRRenderOrder( tile, star, geometry, 1, 0, {} );
      const t = deg*Math.PI/180;
      const x = Math.round( 200 + rho*120*Math.cos( t ) );
      const y = Math.round( 200 + rho*120*Math.sin( t ) );
      return img[y*400 + x];
   }
   const vanes = { anglesDeg: [ 90 ], width: 0.04, depth: 0.6, flank: 0.3 };
   const g = F.MLRLatticeGeometry( Object.assign( {}, base, { vanes } ) );
   Near( At( g, 0.7, 90 ), 0.4, 0.05, "vane core darkened by 0.6" );
   // the flank lies between 1 and 2 vane widths: at rho 0.7, 0.06 pupil radii off the line
   Near( At( g, 0.7, 90 - 0.06/0.7*180/Math.PI ), 1.3, 0.05, "bright flank +0.3" );
   Near( At( g, 0.7, 45 ), 1, 1e-6, "annulus away from the vane" );
   const masked = F.MLRLatticeGeometry( Object.assign( {}, base, { vanes: Object.assign( {}, vanes, { mode: "mask" } ) } ) );
   Near( At( masked, 0.7, 90 - 0.06/0.7*180/Math.PI ), 0, 1e-6, "mask mode: the whole strip is left out" );
   // gradient of class (1,0): g +1 makes the outward (+x) side brighter
   const grad = F.MLRLatticeGeometry( Object.assign( {}, base, { gradients: [ 1, -1 ] } ) );
   // (1 + 0.7)/(1 - 0.7) = 5.7 at rho 0.7 on a circle; the disc is an ellipse, so about 5
   const ramp = At( grad, 0.7, 0 )/At( grad, 0.7, 180 );
   assert.ok( ramp > 3.5 && ramp < 7, "class (1,0) ramp " + ramp );
} );

// ----------------------------------------------------------------------------
// Revised window
// ----------------------------------------------------------------------------

Test( "window: ladder within 10 px, disc radius within 3 %, pattern centre within 3 px, accepted in R only", () =>
{
   const fit = WindowFit();
   assert.equal( fit.result.mode, "decorrelated" );
   assert.equal( fit.result.referenceChannel, 0, "R is the reference channel" );
   const L = fit.result.lattices[0];
   const e = GeometryErrors( fit.scene, L );
   s_report.window = { ladderPx: e.ladder, discRel: e.discRel, centrePx: e.centre, z: L.z, score: L.score,
                       nullScore: L.nullScore, seconds: fit.seconds,
                       channelZ: L.perChannel.map( p => p.z ), channelAccepted: L.perChannel.map( p => p.accepted ) };
   assert.ok( e.ladder.every( v => v <= 10 ), "ladder errors " + e.ladder );
   assert.ok( e.discRel <= 0.03, "disc radius " + e.discRel );
   assert.ok( e.centre <= 3, "pattern centre " + e.centre );
   assert.ok( L.accepted, "accepted: " + JSON.stringify( L.acceptance ) );
   assert.deepEqual( Array.from( L.perChannel, p => p.accepted ), [ true, false, false ], "accepted in R only" );
}, { slow: true } );

Test( "window: the third-order class is the brightest of the significant R classes", () =>
{
   const L = WindowFit().result.lattices[0];
   const r = L.perChannel[0];
   let best = -1;
   for ( let j = 0; j < r.amplitudes.length; ++j )
      if ( r.amplitudes[j] >= 5*r.sigma[j] && (best < 0 || r.amplitudes[j] > r.amplitudes[best]) )
         best = j;
   s_report.windowBrightest = L.classes[best];
   assert.equal( L.classes[best][0], "3", "brightest class " + L.classes[best] );
}, { slow: true } );

Test( "window: residual lattice energy <= 0.15; the ghost discs are untouched", () =>
{
   const fit = WindowFit();
   const r = Removal( fit );
   const res = M.MLRResidualLatticeEnergy( r.channels, fit.scene );
   s_report.windowResidual = res.ratio;
   assert.ok( res.ratio <= 0.15, "residual lattice energy " + res.ratio );
   // the zero order is not in L: nothing within the ghost discs' reach changes
   const sc = fit.scene;
   const st = sc.truth.star;
   const reach = 0.9*338/sc.scale;   // inside the ghost discs; the first orders start near 480 px
   for ( let c = 0; c < 3; ++c )
      for ( let y = Math.ceil( st.y - reach ); y <= Math.floor( st.y + reach ); ++y )
         for ( let x = Math.ceil( st.x - reach ); x <= Math.floor( st.x + reach ); ++x )
            if ( Math.hypot( x - st.x, y - st.y ) <= reach )
            {
               const k = y*sc.width + x;
               assert.equal( r.model[c][k], 0, "no lattice model on the ghost" );
               assert.ok( Object.is( r.channels[c][k], sc.composite[c][k] ), "ghost pixel unchanged" );
            }
}, { slow: true } );

Test( "window: input - output is the lattice model where the clamp is inactive; outside the footprint bit-identical", () =>
{
   const fit = WindowFit();
   const sc = fit.scene;
   const r = Removal( fit );
   let inside = 0;
   let clamped = 0;
   let worst = 0;
   for ( let c = 0; c < 3; ++c )
      for ( let k = 0; k < sc.composite[c].length; ++k )
      {
         const I = sc.composite[c][k];
         const L = r.model[c][k];
         const O = r.channels[c][k];
         if ( !(L > 0) )
         {
            if ( !Object.is( O, I ) )
               assert.fail( "pixel " + k + " outside the footprint changed" );
            continue;
         }
         ++inside;
         assert.ok( O <= I, "no pixel is raised" );
         const ulp = Math.pow( 2, -23 )*Math.abs( I );
         if ( O > I - L + ulp )
            ++clamped;                // the floor limited the subtraction
         else
            worst = Math.max( worst, Math.abs( (I - O) - L )/ulp );
      }
   s_report.clampedFraction = clamped/inside;
   assert.ok( inside > 0 );
   assert.ok( worst <= 1, "input - output - L within " + worst + " ulp" );
   assert.ok( clamped < 0.1*inside, "clamped " + clamped + " of " + inside );
   // with the lattice disabled the output is the input, bit for bit
   const off = fit.result.lattices.map( l => Object.assign( {}, l, { enabled: false } ) );
   const plan = K.MLRRemovalPlan( off, sc.width, sc.height, 3, {} );
   const none = K.MLRApplyRemoval( sc.composite, sc.width, sc.height, plan, {} );
   for ( let c = 0; c < 3; ++c )
      ArrayIdentical( none.channels[c], sc.composite[c], "disabled, channel " + c );
}, { slow: true } );

Test( "window: a disc whose centre is outside the frame is rendered and removed", () =>
{
   const fit = WindowFit();
   const sc = fit.scene;
   const L = fit.result.lattices[0];
   const g = F.MLRLatticeGeometry( L );
   const star = F.MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
   const p = F.MLROrderPosition( 0, -3, g, star.a0, star.b0 );
   const cx = star.x + p.x;
   const cy = star.y + p.y;
   assert.ok( cy < 0, "(0,-3) centre is outside the frame: y " + cy );
   const r = Removal( fit );
   let modelled = 0;
   let before = 0;
   let after = 0;
   const reach = 0.8*L.discRadius;
   for ( let y = 0; y < Math.min( sc.height, cy + reach ); ++y )
      for ( let x = Math.max( 0, Math.ceil( cx - reach ) ); x <= Math.min( sc.width - 1, cx + reach ); ++x )
      {
         const k = y*sc.width + x;
         if ( r.model[0][k] > 0 )
            ++modelled;
         const lat = sc.latticeArtifact[0][k];
         before += lat*lat;
         const d = r.channels[0][k] - (sc.composite[0][k] - lat);
         after += d*d;
      }
   s_report.frameCut = Math.sqrt( after/before );
   assert.ok( modelled > 100, "modelled pixels " + modelled );
   assert.ok( Math.sqrt( after/before ) < 0.3, "frame-cut disc residual " + Math.sqrt( after/before ) );
}, { slow: true } );

Test( "window: masks: normalised maximum 1, absolute = input - output where the clamp is inactive, geometry in [0, 1]", () =>
{
   const fit = WindowFit();
   const sc = fit.scene;
   const lattices = fit.result.lattices;
   const normalised = K.MLRRenderMask( lattices, sc.width, sc.height, 3, { mode: "normalised" } );
   let max = 0;
   for ( const v of normalised.images[0] )
      max = Math.max( max, v );
   assert.equal( max, 1 );
   assert.ok( normalised.scale > 0 );
   const absolute = K.MLRRenderMask( lattices, sc.width, sc.height, 3, { mode: "absolute", channels: "perChannel" } );
   const r = Removal( fit );
   let worst = 0;
   for ( let c = 0; c < 3; ++c )
      for ( let k = 0; k < sc.composite[c].length; ++k )
      {
         const I = sc.composite[c][k];
         const O = r.channels[c][k];
         const m = absolute.images[c][k];
         const ulp = Math.pow( 2, -23 )*Math.abs( I ) + 1e-30;
         if ( !(O > I - m + ulp) )   // clamp inactive
            worst = Math.max( worst, Math.abs( (I - O) - m )/ulp );
      }
   assert.ok( worst <= 1, "target - absolute mask = corrected within " + worst + " ulp" );
   const geometry = K.MLRRenderMask( lattices, sc.width, sc.height, 3, { mode: "geometry" } );
   let positive = 0;
   for ( const v of geometry.images[0] )
   {
      assert.ok( v >= 0 && v <= 1 );
      if ( v > 0 )
         ++positive;
   }
   assert.ok( positive > 0.2*sc.width*sc.height, "geometry footprint " + positive );
   assert.throws( () => K.MLRRenderMask( lattices, sc.width, sc.height, 3, { mode: "nope" } ), /unknown mode/ );
}, { slow: true } );

Test( "window: a lattice tied to the 338 px ghost (K = 2 N 338, disc 338 px) does not capture the lattice", () =>
{
   const sc = Scene( "window" );
   const f = sc.scale;
   const tied = Fit( "windowTied", sc, { fix: { K: 2*6.08*338/f, discRadius: 338/f }, maxLattices: 1 } );
   const free = WindowFit();
   const Lt = tied.result.lattices[0];
   const Lf = free.result.lattices[0];
   const et = GeometryErrors( sc, Lt );
   const residual = M.MLRResidualLatticeEnergy( Removal( tied, { includeRejected: true } ).channels, sc ).ratio;
   s_report.tied = { score: Lt.score, freeScore: Lf.score, ladderPx: et.ladder, residual, accepted: Lt.accepted };
   assert.ok( Lt.score < 0.8*Lf.score, "tied score " + Lt.score + " against " + Lf.score );
   assert.ok( Math.max( ...et.ladder ) > 30, "tied ladder errors " + et.ladder );
   assert.ok( residual > 0.3, "tied residual lattice energy " + residual );
   // M7: a fixed K is judged on its own scan curve, so the tied lattice is
   // not accepted as a detection (in M6 its single-trial z was Infinity)
   assert.ok( !Lt.accepted, "the tied lattice is not accepted: z " + Lt.z );
}, { slow: true } );

Test( "window in mismatch mode (ray-summed discs, pupil, jitter): residual lattice energy <= 0.30", () =>
{
   const fit = Fit( "windowMismatch", Scene( "window", { mismatch: true } ), { maxLattices: 1 } );
   const L = fit.result.lattices[0];
   const e = GeometryErrors( fit.scene, L );
   const res = M.MLRResidualLatticeEnergy( Removal( fit ).channels, fit.scene );
   s_report.mismatch = { residual: res.ratio, ladderPx: e.ladder, discRel: e.discRel, centrePx: e.centre,
                         accepted: L.perChannel.map( p => p.accepted ) };
   assert.ok( L.accepted );
   assert.ok( res.ratio <= 0.30, "mismatch residual lattice energy " + res.ratio );
}, { slow: true } );

// ----------------------------------------------------------------------------
// obstructedVanes, evenOrders
// ----------------------------------------------------------------------------

Test( "obstructedVanes: K within 1 %, epsilon within 0.03, g within 0.2, annulus beats filled, accepted at 0.3 % of sky", () =>
{
   const fit = VanesFit();
   const L = fit.result.lattices[0];
   const t = LatticeTruth( fit.scene );
   const e = GeometryErrors( fit.scene, L );
   // g: every class of the truth (orders 1 and 2) that the fit measured at
   // >= 5 sigma, and their amplitude-weighted mean
   const pc = L.perChannel[0];
   const gs = [];
   let sw = 0;
   let swg = 0;
   for ( let j = 0; j < 5; ++j )
      if ( pc.amplitudes[j] >= 5*pc.sigma[j] )
      {
         gs.push( [ L.classes[j], L.gradients[j] ] );
         sw += pc.amplitudes[j];
         swg += pc.amplitudes[j]*L.gradients[j];
      }
   const gMean = swg/sw;
   s_report.obstructedVanes = { KRel: e.KRel, epsilon: L.epsilon, epsilonErr: e.epsilon, gradients: gs, gMean,
                                centrePx: e.centre, discRel: e.discRel, annulus: L.pupilTest, vanes: L.vanes,
                                z: L.z, score: L.score, nullScore: L.nullScore, sumZ: L.sumZ, seconds: fit.seconds };
   assert.ok( e.KRel <= 0.01, "K " + e.KRel );
   assert.ok( e.epsilon <= 0.03, "epsilon " + L.epsilon + " against " + t.epsilon );
   assert.ok( Math.abs( gMean - t.gradient ) <= 0.2, "mean g " + gMean );
   // per class (revision 6) the scatter is larger: each within 0.4, reported
   assert.ok( gs.length >= 3 && gs.every( q => Math.abs( q[1] - t.gradient ) <= 0.4 ), "per-class g " + JSON.stringify( gs ) );
   assert.ok( L.pupilTest.annulusScore > L.pupilTest.filledScore, "annulus " + JSON.stringify( L.pupilTest ) );
   assert.ok( L.accepted, "accepted: " + JSON.stringify( L.acceptance ) );
   Near( t.amplitudes[0][0]/fit.scene.truth.skyLevel[0], 0.003, 1e-12, "the scene's lattice is 0.3 % of sky" );
   assert.equal( fit.result.lattices.length, 1, "the second-lattice scan (maxLattices 2) accepts nothing more" );
}, { slow: true } );

Test( "obstructedVanes: the vane shadows are in the removed model", () =>
{
   const fit = VanesFit();
   const L = fit.result.lattices[0];
   assert.ok( L.vanes !== null );
   const r = Removal( fit );
   const sc = fit.scene;
   const g = F.MLRLatticeGeometry( L );
   const star = F.MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
   const p = F.MLROrderPosition( -1, 0, g, star.a0, star.b0 );      // a whole first-order donut
   const cx = star.x + p.x;
   const cy = star.y + p.y;
   function Model( rho, deg )
   {
      const t = deg*Math.PI/180;
      const x = Math.round( cx + rho*L.discRadius*Math.cos( t ) );
      const y = Math.round( cy + rho*L.discRadius*Math.sin( t ) );
      return r.model[0][y*sc.width + x];
   }
   const ratios = [];
   for ( const a of [ 40, 129.5, 220, 309.5 ] )
      ratios.push( Model( 0.72, a )/Math.max( Model( 0.72, a + 20 ), Model( 0.72, a - 20 ) ) );
   s_report.vaneShadowRatio = ratios;
   assert.ok( ratios.every( q => q < 0.85 ), "model on the vane / off it " + ratios );
}, { slow: true } );

Test( "evenOrders: K within 1 % and not the half- or double-scale alias", () =>
{
   const fit = Fit( "evenOrders", Scene( "evenOrders" ), {} );
   const L = fit.result.lattices[0];
   const t = LatticeTruth( fit.scene );
   s_report.evenOrders = { K: L.K/t.K, accepted: L.accepted, z: L.z };
   assert.ok( Math.abs( L.K/t.K - 1 ) <= 0.01, "K/K_true " + L.K/t.K );
   assert.ok( L.accepted );
}, { slow: true } );

// ----------------------------------------------------------------------------
// Nothing accepted
// ----------------------------------------------------------------------------

function NothingAccepted( fit, label )
{
   const sc = fit.scene;
   const accepted = fit.result.lattices.filter( l => l.accepted );
   const plan = K.MLRRemovalPlan( fit.result.lattices, sc.width, sc.height, sc.channelCount, {} );
   const out = K.MLRApplyRemoval( sc.composite, sc.width, sc.height, plan, { skyModels: fit.result.skyModels } );
   const nt = M.MLRNullTestUnchanged( out.channels, sc.composite, { accepted: fit.result.lattices } );
   const L = fit.result.lattices[0];
   s_report[label] = { z: L.z, score: L.score, nullScore: L.nullScore, sumZ: L.sumZ, acceptance: L.acceptance };
   assert.equal( accepted.length, 0, label + ": accepted " + JSON.stringify( L.acceptance ) );
   assert.ok( nt.passed, label + ": image changed in " + nt.changedPixels + " pixels" );
}

Test( "null scene: nothing accepted, image unchanged", () =>
{
   NothingAccepted( Fit( "null", Scene( "null" ), { maxLattices: 1 } ), "null" );
}, { slow: true } );

Test( "subThreshold scene: nothing accepted, image unchanged", () =>
{
   NothingAccepted( Fit( "subThreshold", Scene( "subThreshold" ), { vanes: { anglesDeg: [ 40.0, 129.5 ] } } ),
                    "subThreshold" );
}, { slow: true } );

Test( "rotated null (the obstructedVanes lattice turned 22.5 degrees): nothing accepted, image unchanged", () =>
{
   const sc = Scene( "obstructedVanes", {}, spec => { spec.reflectors[0].lattice.phi = 22.5*Math.PI/180; } );
   NothingAccepted( Fit( "rotatedNull", sc, { vanes: { anglesDeg: [ 40.0, 129.5 ] } } ), "rotatedNull" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// The contributed RCOS case (R7, design revision 6)
// ----------------------------------------------------------------------------

/*
 * A synthetic stand-in for R7's H-alpha frame (no real data): IMX455 full
 * frame, 610 mm RC at f/8.27 (disc 1135 px), the filter reflector at
 * 35.4 mm (K 18830 px, first order 3336 px), epsilon 0.546, vanes at 40.8
 * and 130.65 degrees with flanks, g +1 on (1,0) and -1 on (1,1), pattern
 * centre (-51.7, +229.5) px from a star near the sensor centre. Scale 16.
 */
function RcosScene()
{
   return Scene( "obstructedVanes", { scale: 16 }, spec =>
   {
      const Kp = 2*35.4*1000/3.76;
      const N = 8.27;
      const sky = 4.16e-3;
      spec.width = 9576;
      spec.height = 6388;
      spec.sky = { level: [ sky ], gradient: [ 0.03, -0.02 ], curvature: 0.01 };
      spec.noise = { sigma: [ 1.5e-4 ] };
      spec.nebula = { amplitude: [ 0.004*sky ], length: 2400, octaves: 4, threshold: 0.3 };
      spec.star = { x: 4835.4, y: 3147.1, halo: { radius: 3, power: 1.2, level: 2e-3, at: 400 },
                    streaks: [ { angle: 40.8, amplitude: 0.5, width: 0.6 }, { angle: 130.65, amplitude: 0.5, width: 0.6 } ] };
      spec.instrument = { focalRatio: N, obstruction: 0.546 };
      spec.reflectors = [ { id: "filter", kind: "filter", R0: Kp/(2*N), zeroOrder: false, source: "profile", hMm: 35.4,
                            lattice: { S: Kp*HALPHA_S/Math.sqrt( 1 - HALPHA_S*HALPHA_S ), band: 0.005, maxOrder: 2,
                                       tiedTo: null, discRadiusOverride: 1135, epsilon: 0.546,
                                       vanes: { anglesDeg: [ 40.8, 130.65 ], width: 0.025, depth: 0.55, flank: 0.3 },
                                       gradient: [ 1.0, -1.0, 0, 0, 0 ] } } ];
      spec.tilt = S.MLRSyntheticTiltFromOffset( -51.7, 229.5, Kp );
      spec.amplitudes = { filter: { lattice: [ [ 0.02*sky, 0.009*sky, 0, 0, 0 ] ], latticeEdgeWidth: 4 } };
   } );
}

Test( "RCOS-like large pattern (R7): h 35.4 mm found in the 3 ... 45 mm scan, epsilon 0.546, per-class g, centre 235 px off", () =>
{
   const sc = RcosScene();
   const fit = Fit( "rcos", sc, { sImgUm: 3.76*sc.scale, focalRatio: 7.94, obstruction: 0.45, obstructionFromProfile: false,
                                   vanes: { anglesDeg: [ 40.8, 130.65 ] }, maxLattices: 1 } );
   const L = fit.result.lattices[0];
   const t = LatticeTruth( sc );
   const e = GeometryErrors( sc, L );
   s_report.rcos = { KRel: e.KRel, hMm: L.hMm, epsilon: L.epsilon, centrePx: e.centre, discRel: e.discRel,
                     gradients: [ L.gradients[0], L.gradients[1] ], accepted: L.accepted, z: L.z, seconds: fit.seconds };
   assert.ok( e.KRel <= 0.01, "K " + L.K*sc.scale + " against " + t.K*sc.scale );
   Near( L.hMm, 35.4, 0.4, "effective height" );
   assert.ok( Math.abs( L.epsilon - 0.546 ) <= 0.03, "epsilon " + L.epsilon );
   assert.ok( e.centre <= 30, "pattern centre " + e.centre );
   assert.ok( L.gradients[0] > 0.5 && L.gradients[1] < -0.5, "per-class g " + L.gradients[0] + ", " + L.gradients[1] );
   assert.ok( L.accepted );
   assert.ok( fit.seconds < 30, "runtime " + fit.seconds );
}, { slow: true } );

// ----------------------------------------------------------------------------
// Determinism and the report
// ----------------------------------------------------------------------------

Test( "the fit is bit-identical on repeat", () =>
{
   const a = Fit( "evenOrders", Scene( "evenOrders" ), {} ).result.lattices[0];
   const sc = Scene( "evenOrders" );
   const maps = F.MLRBuildMaps( sc.composite, sc.width, sc.height, FACTOR );
   const b = F.MLRFitLattice( maps, FitOptions( sc, {} ) ).lattices[0];
   for ( const key of [ "K", "s", "discRadius", "epsilon", "score", "z" ] )
      assert.ok( Object.is( a[key], b[key] ), key );
   ArrayIdentical( b.amplitudes, a.amplitudes, "amplitudes" );
   assert.deepEqual( JSON.stringify( b.patternCentre ), JSON.stringify( a.patternCentre ) );
}, { slow: true } );

Test( "M6 measurements (printed)", () =>
{
   console.log( "      M6 measurements: " + JSON.stringify( s_report, ( k, v ) =>
      (typeof v === "number") ? Number( v.toPrecision( 4 ) ) : (ArrayBuffer.isView( v ) ? Array.from( v ) : v ) ) );
} );

// ----------------------------------------------------------------------------
// EOF MLRLatticeFit.test.js - Released 2026-11-29
