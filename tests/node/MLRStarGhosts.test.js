// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRStarGhosts.test.js - Released 2026-12-25
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.0-rc.3
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The reflections around a bright star itself (D319; design 7.50): found and
 * measured (MLRFindStarGhosts()) on scenes with one, two and none, under a
 * star's glow, its spikes, its core and field stars; their entry in the
 * adjust drawn as they were measured; the other channels; what stands in the
 * detection's place (MLRAdjustGhosts()), its box, and the texts.
 *
 * The scenes are drawn here by a formula of their own: a donut with Fresnel's
 * light across both edges, summed up from its integrals and softened a little.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const Q = PJSRNode.Load( path.join( ROOT, "src", "MicrolensReflectionRemoval.js" ), {
   defines: { MLR_LIBRARY_MODE: "", MLR_CORE_ONLY: "" }, globals: { CoreApplication: { ensureMinimumVersion: () => {} } } } ).context;

const N = 760;
const STAR = { x: 381.3, y: 377.6 };
const RL = 145;
const FRINGE = 4.5;
const TOWARD = [ -0.15, 0.05 ];
const HOLE = 0.44;
const ANGLES = [ 43, 133 ];
const NOISE = 2e-5;

const Near = ( a, b, d, what ) => assert.ok( Math.abs( a - b ) <= d, what + ": " + a + ", expected " + b + " +/- " + d );

// Fresnel's light across a straight edge, x in its fringes' scale from the shadow line
const FRESNEL = (() =>
{
   const step = 0.002;
   const list = new Float64Array( 15001 );
   let c = 0;
   let s = 0;
   for ( let x = -200; x < -10; x += 0.0005 )
   {
      c += 0.0005*Math.cos( Math.PI*(x + 0.00025)*(x + 0.00025)/2 );
      s += 0.0005*Math.sin( Math.PI*(x + 0.00025)*(x + 0.00025)/2 );
   }
   for ( let k = 0; k < list.length; ++k )
   {
      list[k] = 0.5*(c*c + s*s);
      const x = -10 + (k + 0.5)*step;
      c += step*Math.cos( Math.PI*x*x/2 );
      s += step*Math.sin( Math.PI*x*x/2 );
   }
   const sharp = x => (x <= -10) ? 0 : ((x >= 19.9) ? 1 : list[Math.round( (x + 10)/step )]);
   // softened: a Gaussian of 0.45 of the scale, as the masters' edges are
   const soft = new Float64Array( 3001 );
   for ( let k = 0; k < soft.length; ++k )
   {
      let sum = 0;
      for ( let t = -2; t <= 2; t += 0.05 )
      {
         const g = Math.exp( -t*t/(2*0.45*0.45) );
         soft[k] += g*sharp( -10 + 0.01*k + t );
         sum += g;
      }
      soft[k] /= sum;
   }
   return x => (x <= -10) ? 0 : ((x >= 19.9) ? 1 : soft[Math.round( (x + 10)/0.01 )]);
})();

/*
 * The light of a donut: R (px), amount, and side (how much brighter it is
 * towards +x at its edge, of the mean); at: its middle moved, px.
 */
function Donut( d )
{
   const out = new Float32Array( N*N );
   const cx = STAR.x + TOWARD[0]*d.R + ((d.at !== undefined) ? d.at[0] : 0);
   const cy = STAR.y + TOWARD[1]*d.R + ((d.at !== undefined) ? d.at[1] : 0);
   const w = 0.85*FRINGE*Math.sqrt( d.R/RL );
   for ( let j = 0; j < N; ++j )
      for ( let i = 0; i < N; ++i )
      {
         const r = Math.hypot( i - cx, j - cy );
         if ( r < 1.2*d.R )
         {
            let v = d.amount*(1 + (d.side || 0)*(i - cx)/d.R)*FRESNEL( (d.R - r)/w )*FRESNEL( (r - HOLE*d.R)/w );
            for ( const a of ANGLES )
               if ( Math.abs( (i - cx)*Math.sin( a*Math.PI/180 ) - (j - cy)*Math.cos( a*Math.PI/180 ) ) < 0.02*d.R )
                  v *= 0.45;
            out[j*N + i] = v;
         }
      }
   return out;
}

/*
 * An image with the star, its glow and spikes, field stars, noise and the
 * layers.
 */
function Image( layers, seed )
{
   let s = seed;
   const U = () =>
   {
      s = (s*1103515245 + 12345) % 2147483648;
      return (s + 0.5)/2147483648;
   };
   const a = new Float32Array( N*N );
   for ( let j = 0; j < N; ++j )
      for ( let i = 0; i < N; ++i )
      {
         const x = i - STAR.x;
         const y = j - STAR.y;
         const r = Math.hypot( x, y );
         let v = 0.01 + 0.004/Math.pow( 1 + r/30, 2 )*(1 + 0.1*x/(r + 20)) + ((r < 12) ? 0.8 : 0);
         for ( const t of ANGLES )
            v += 0.003*Math.exp( -Math.pow( (x*Math.sin( t*Math.PI/180 ) - y*Math.cos( t*Math.PI/180 ))/1.5, 2 ) )/(1 + r/60);
         a[j*N + i] = v + NOISE*Math.sqrt( -2*Math.log( U() ) )*Math.cos( 2*Math.PI*U() );
      }
   for ( let k = 0; k < 150; ++k )
   {
      const x = Math.floor( 4 + U()*(N - 8) );
      const y = Math.floor( 4 + U()*(N - 8) );
      const light = 0.0004*Math.pow( 10, 2*U() );
      for ( let j = -3; j <= 3; ++j )
         for ( let i = -3; i <= 3; ++i )
            a[(y + j)*N + x + i] += light*Math.exp( -(i*i + j*j)/3 );
   }
   for ( const L of layers )
      for ( let q = 0; q < a.length; ++q )
         a[q] += L[q];
   return { data: a, width: N, height: N };
}

const OPTIONS = { star: STAR, radius: RL, fringe: FRINGE, toward: [ -0.14, 0.055 ], angles: ANGLES, hole: HOLE, vanes: { width: 0.02, depth: 0.55 } };
const PUPIL = { radius: RL, angles: ANGLES };

const TWO = [ { R: 101, amount: 4e-4, side: 0.1 }, { R: 144, amount: 1.5e-4 } ];
// as MLRFindStarGhosts() gives them, by hand
const ByHand = () => ( { donuts: TWO.map( d => ( { R: d.R, x: STAR.x + TOWARD[0]*d.R, y: STAR.y + TOWARD[1]*d.R, w: 3, hole: HOLE, hx: 0, hy: 0, holeWide: 5,
                         vaneWidth: 0.02, vaneDepth: 0.55, outer: [ d.amount, 0, 0, 0, 0 ], inner: [ d.amount, 0, 0, 0, 0 ], z: 20, sigma: 1e-6, nulls: [], capped: false } ) ) } );
const s_kept = {};
const Kept = ( name, Make ) => (s_kept[name] === undefined) ? (s_kept[name] = Make()) : s_kept[name];
const Layers = () => Kept( "layers", () => TWO.map( Donut ) );
const Two = () => Kept( "two", () => Image( Layers(), 5 ) );
const Found = () => Kept( "found", () => Q.MLRFindStarGhosts( Two(), OPTIONS ) );

function Pattern()
{
   return { id: "L1", K: 3000, s: 0.13, discRadius: RL, epsilon: HOLE, holeEdgeWidth: -1, phi: 0.1, maxOrder: 2, gradient: 0, edgeWidth: 6,
            star: { x: STAR.x, y: STAR.y, rCore: 0 }, patternCentre: { x: STAR.x, y: STAR.y }, accepted: true, sourceId: "S1", vanes: null,
            perChannel: [ { channel: 0, accepted: true, amplitudes: Float64Array.from( [ 0, 0, 0, 0, 0 ] ) } ] };
}

/*
 * The adjust and the source with the donuts found.
 */
function Drawn( found, more )
{
   const ghosts = {};
   for ( const g of found.donuts )
      ghosts["G" + Math.round( g.R )] = Q.MLRStarGhostEntry( g, [ { amount: g.outer[0], donut: null } ], PUPIL );
   const source = { id: "S1", x: STAR.x, y: STAR.y, rCore: 0, lattices: [ Pattern() ], ghosts: [], halo: null };
   const adjust = Q.MLRNewAdjust( Object.assign( { stacks: { S1: { copies: [ [ 0, 0, 1 ] ], hole: [ 0.44, 0.05, 0, 0 ], outer: [ 1, 0.05 ], orders: [],
                     edges: { centre: [ 0, 0 ], orders: {}, around: Q.MLRStarGhostSizes( RL ), ghosts } } } }, more || {} ) );
   return { source, adjust };
}

function Rendered( source, adjust )
{
   const plan = Q.MLRRemovalPlan( source.lattices, N, N, 1, { sources: [ source ], adjust } );
   const layer = Q.MLRRenderGhostLayer( plan, Q.MLRNewTile( 0, 0, N, N, 1 ) );
   return (layer !== null) ? layer[0] : new Float32Array( N*N );
}

// ----------------------------------------------------------------------------

Test( "two reflections around a star, one much weaker (D319): their sizes, places, holes, light and sides", () =>
{
   const found = Found();
   assert.equal( found.donuts.length, 2, JSON.stringify( found.donuts.map( g => g.R ) ) );
   const list = found.donuts.slice().sort( ( a, b ) => a.R - b.R );
   list.forEach( ( g, k ) =>
   {
      const d = TWO[k];
      console.log( "      " + g.R.toFixed( 1 ) + " px, " + (g.outer[0]/d.amount).toFixed( 3 ) + " of its light, z " + g.z.toFixed( 0 ) );
      Near( g.R, d.R, 0.8, "the radius" );
      Near( g.x, STAR.x + TOWARD[0]*d.R, 1, "x" );
      Near( g.y, STAR.y + TOWARD[1]*d.R, 1, "y" );
      Near( g.hole, HOLE, 0.025, "the hole" );
      Near( g.outer[0]/d.amount, 1, 0.08, "the light" );
      Near( g.outer[1]/g.outer[0], d.side || 0, 0.06, "the brighter side" );
      assert.ok( g.sigma < 0.1*g.outer[0], "sigma " + g.sigma/g.outer[0] );
   } );
}, { slow: true } );

Test( "a reflection off the others' line (D326): missed or misplaced where the sizes are tried, found from where the detection has it; a start where there is nothing adds nothing", () =>
{
   const d = { R: 110, amount: 3e-4, at: [ 21, -14 ] };
   const image = Image( [ Donut( d ), Donut( { R: 144, amount: 2.5e-4 } ) ], 7 );
   const x = STAR.x + TOWARD[0]*d.R + d.at[0];
   const y = STAR.y + TOWARD[1]*d.R + d.at[1];
   const Of = found => found.donuts.find( g => Math.hypot( g.x - x, g.y - y ) < 2 && Math.abs( g.R - d.R ) < 2 );
   assert.equal( Of( Q.MLRFindStarGhosts( image, OPTIONS ) ), undefined );
   const found = Q.MLRFindStarGhosts( image, Object.assign( { seeds: [ { x: x + 2, y: y - 1, R: 111.5 }, { x: STAR.x - 40, y: STAR.y + 45, R: 85 } ] }, OPTIONS ) );
   const g = Of( found );
   assert.ok( g !== undefined && g.toward !== null, JSON.stringify( found.donuts.map( q => [ q.x, q.y, q.R ] ) ) );
   assert.ok( Math.abs( g.outer[0]/d.amount - 1 ) < 0.15, "its light " + g.outer[0] );
   const other = found.donuts.find( q => q.toward === null && Math.abs( q.R - 144 ) < 2 );
   assert.ok( other !== undefined && Math.abs( other.outer[0]/2.5e-4 - 1 ) < 0.2, "the one on the line stays" );
   assert.equal( found.donuts.length, 2 );
}, { slow: true } );

Test( "the pattern's middle put wrong (D355): nothing on the expected place, both reflections found around it", () =>
{
   const off = [ TOWARD[0] - 0.066, TOWARD[1] + 0.066 ];
   const image = Image( [ Donut( { R: 101, amount: 3e-4 } ), Donut( { R: 144, amount: 2e-4 } ) ], 8 );
   const Find = more => Q.MLRFindStarGhosts( image, Object.assign( {}, OPTIONS, { toward: off }, more || {} ) );
   assert.equal( Find( { around: false } ).donuts.length, 0, "the switch: as before" );
   const found = Find();
   assert.equal( found.donuts.length, 2, JSON.stringify( found.donuts.map( g => [ g.R, g.x, g.y, g.z ] ) ) );
   for ( const R of [ 101, 144 ] )
   {
      const g = found.donuts.find( q => Math.abs( q.R - R ) < 1.5 );
      assert.ok( g !== undefined, R + " px" );
      Near( g.x, STAR.x + TOWARD[0]*R, 1.5, "x" );
      Near( g.y, STAR.y + TOWARD[1]*R, 1.5, "y" );
   }
   Near( found.toward[0], TOWARD[0], 0.015, "where they lie, x" );
   Near( found.toward[1], TOWARD[1], 0.015, "where they lie, y" );
}, { slow: true } );

Test( "what a search around a star starts from (D326): the discs the detection is sure of, the surest first; the star's place when it was removed from the image", () =>
{
   const tests = { edge: true, disc: true, amplitude: true };
   const G = ( R0, edgeZ, t ) => ( { R0, edgeZ, centre: { x: R0, y: 2*R0 }, tests: Object.assign( {}, tests, t || {} ) } );
   const source = { x: 100, y: 200, sigma: 4, coreReplaced: true, fitPosition: { x: 130, y: 200 }, ghosts: [ G( 300, 12 ), G( 400, 31 ), G( 500, 9 ), G( 600, 40, { disc: false } ) ] };
   assert.equal( JSON.stringify( Q.MLREdgesSeeds( source ) ), JSON.stringify( [ { x: 400, y: 800, R: 400 }, { x: 300, y: 600, R: 300 } ] ) );
   assert.equal( Q.MLREdgesSeeds( undefined ).length, 0 );
   const At = more => Q.MLREdgesStar( Object.assign( {}, source, more ), { x: 1, y: 2 } ).x;
   assert.equal( At( {} ), 100 );
   assert.equal( At( { coreReplaced: false } ), 130 );
   assert.equal( At( { fitPosition: { x: 108, y: 200 } } ), 108 );
   assert.equal( At( { fitPosition: null, coreReplaced: false } ), 1 );
   assert.equal( Q.MLREdgesStar( undefined, { x: 1, y: 2 } ).x, 1 );
} );

Test( "no reflection around a star (D319): none is found, under its glow, spikes and field stars", () =>
{
   for ( const seed of [ 6, 7 ] )
   {
      const found = Q.MLRFindStarGhosts( Image( [], seed ), OPTIONS );
      assert.equal( found.donuts.length, 0, JSON.stringify( found.donuts.map( g => [ g.R, g.z ] ) ) );
   }
   assert.equal( Q.MLRFindStarGhosts( { data: new Float32Array( 100 ), width: 10, height: 10 }, Object.assign( {}, OPTIONS, { star: { x: 5, y: 5 } } ) ), null, "no room" );
}, { slow: true } );

Test( "the removal of measured reflections around a star is not held back by a halo that has their light in it (D351); the sky still limits it, and the halo a disc of the detection", () =>
{
   const SKY = 1e-3;
   const HALO = 5e-3;
   const { source, adjust } = Drawn( ByHand() );
   const layer = Rendered( source, adjust );
   const tile = Q.MLRNewTile( 0, 0, N, N, 1 );
   const sky = { coefficients: [ SKY, 0, 0, 0, 0, 0 ], xc: 0, yc: 0, scale: N, pixelSigma: 1e-6, sigma: 1e-6 };
   // the halo as fitted without them: its own light and theirs, spread
   source.halo = { x: STAR.x, y: STAR.y, rMin: 10, rMax: 500, u0: Math.log( 10 ), du: 1, n: 3, coefficients: [ new Float64Array( 6 ) ], polyScale: 100,
                   poly: [ [ HALO + 2e-4, 0, 0, 0, 0, 0 ] ] };
   const Left = ( list, own, base ) =>
   {
      const plan = Q.MLRRemovalPlan( list, N, N, 1, { sources: [ source ], adjust: own } );
      const layers = { lattice: [ new Float32Array( N*N ) ], ghost: [ layer ] };
      const image = layer.map( v => base + v );
      const r = Q.MLRComposeCorrection( plan, [ image ], layers, tile, { skyModels: [ sky ] } );
      let worst = 0;
      for ( let q = 0; q < layer.length; ++q )
         worst = Math.max( worst, Math.abs( r.out[0][q] - base ) );
      return { worst, clamped: r.clamped };
   };
   const free = Left( source.lattices, adjust, SKY + HALO );
   assert.ok( free.worst < 1e-8 && free.clamped === 0, "taken off whole: " + JSON.stringify( free ) );
   const under = Left( source.lattices, adjust, SKY - 1e-4 );
   assert.ok( under.clamped > 0 && under.worst > 5e-5, "never under the sky: " + JSON.stringify( under ) );
   // a disc as the detection found it, beside the halo that was fitted with it
   source.ghosts = [ { id: "S1G1", sourceId: "S1", R0: 144, centre: { x: STAR.x, y: STAR.y }, epsilon: 0, accepted: true, selected: true,
                       perChannel: [ { channel: 0, accepted: true, amplitude: 1.5e-4, R: 144, edgeWidth: 6, gradient: [ 0, 0 ] } ] } ];
   const held = Left( source.lattices, Q.MLRNewAdjust( {} ), SKY + HALO );
   assert.ok( held.clamped > 0 && held.worst > 1e-4, "the halo limits it: " + JSON.stringify( held ) );
} );

Test( "what is found is drawn as measured (D319): the adjust's entries, kept through JSON, leave little of the reflections", () =>
{
   const { source, adjust } = Drawn( Found() );
   const text = Q.MLRAdjustToJSON( adjust );
   assert.equal( Q.MLRAdjustToJSON( Q.MLRAdjustFromJSON( text ) ), text, "round trip" );
   const layer = Rendered( source, Q.MLRAdjustFromJSON( text ) );
   const truth = Layers();
   let left = 0;
   let all = 0;
   for ( let q = 0; q < layer.length; ++q )
   {
      const v = truth[0][q] + truth[1][q];
      left += (v - layer[q])*(v - layer[q]);
      all += v*v;
   }
   console.log( "      left of both: " + (100*Math.sqrt( left/all )).toFixed( 1 ) + " %" );
   assert.ok( Math.sqrt( left/all ) < 0.15, "left " + Math.sqrt( left/all ) );
}, { slow: true } );

Test( "in another channel (D319): the same reflections, each as bright as it is there; 0 where there is none", () =>
{
   const [ a, b ] = Layers();
   const other = Image( [ a.map( v => 0.4*v ) ], 9 );
   const found = Found().donuts;
   const seen = Q.MLRStarGhostAmounts( other, found, OPTIONS );
   found.forEach( ( g, k ) =>
   {
      assert.equal( seen[k].donut, null, "the same size" );
      if ( g.R < 120 )
         Near( seen[k].amount/g.outer[0], 0.4, 0.05, "the light there" );
      else
         assert.ok( seen[k].amount < 0.15*g.outer[0], "none there: " + seen[k].amount/g.outer[0] );
   } );
   assert.ok( b.length > 0 );
}, { slow: true } );

Test( "another colour's reflection of another size (D322): found as large as it is there, kept through JSON, drawn so in its channel alone", () =>
{
   const small = { R: 0.965*TWO[0].R, amount: 3e-4 };
   const other = Image( [ Donut( small ) ], 11 );
   const found = { donuts: Found().donuts.filter( g => g.R < 120 ) };
   const g = found.donuts[0];
   const seen = Q.MLRStarGhostAmounts( other, found.donuts, OPTIONS );
   assert.ok( seen[0].donut !== null, "its own size" );
   Near( seen[0].donut.R, small.R, 0.8, "the radius" );
   Near( seen[0].amount/small.amount, 1, 0.1, "the light" );

   const { source, adjust } = Drawn( found );
   const f = JSON.parse( Q.MLRAdjustToJSON( adjust ) );
   const key = Object.keys( f.stacks.S1.edges.ghosts )[0];
   f.stacks.S1.edges.ghosts[key] = Q.MLRStarGhostEntry( g, [ { amount: g.outer[0], donut: null }, seen[0] ], PUPIL );
   const text = Q.MLRAdjustToJSON( Q.MLRNewAdjust( f ) );
   const both = Q.MLRAdjustFromJSON( text );
   assert.equal( Q.MLRAdjustToJSON( both ), text, "round trip" );
   const ghost = Q.MLRAdjustGhosts( source, both )[0];
   Near( ghost.perChannel[0].radius, g.R, 0.01, "the first channel's" );
   Near( ghost.perChannel[1].radius, seen[0].donut.R, 0.01, "the second's" );
   const plan = Q.MLRRemovalPlan( source.lattices, N, N, 2, { sources: [ source ], adjust: both } );
   const layer = Q.MLRRenderGhostLayer( plan, Q.MLRNewTile( 0, 0, N, N, 1 ) );
   assert.deepEqual( layer[0], Rendered( source, adjust ), "the first channel as without" );
   const truth = Donut( small );
   let left = 0;
   let all = 0;
   for ( let q = 0; q < truth.length; ++q )
   {
      left += (truth[q] - layer[1][q])*(truth[q] - layer[1][q]);
      all += truth[q]*truth[q];
   }
   console.log( "      left in the second channel: " + (100*Math.sqrt( left/all )).toFixed( 1 ) + " %" );
   assert.ok( Math.sqrt( left/all ) < 0.2, "left " + Math.sqrt( left/all ) );
   f.stacks.S1.edges.ghosts[key].channels.pop();
   assert.throws( () => Q.MLRNewAdjust( f ), /channels must be one for each amount/ );
}, { slow: true } );

// three patterns in one master (D325), px at the pattern's own size
const PLACES = [ [ 14.5, -8.5, 0.31 ], [ -18, -3, 0.38 ], [ 8, 12, 0.31 ] ];
const STACKED = [ { R: 143, amount: 1.6e-4 }, { R: 109, amount: 2.2e-4 } ];
const Stack = d => PLACES.map( p => Donut( { R: d.R, amount: d.amount*p[2], at: [ p[0]*d.R/RL, p[1]*d.R/RL ] } ) );
// clouds a few times as bright as the reflections, all about
const Clouds = () => Float32Array.from( { length: N*N }, ( v, q ) =>
{
   const x = q % N;
   const y = Math.floor( q/N );
   return 4e-4*(1 + Math.sin( x/83 + 0.4*Math.sin( y/61 ) )*Math.cos( y/97 - 0.7 )) + 1e-4*Math.sin( x/37 + y/53 );
} );
const STACK_OPTIONS = Object.assign( {}, OPTIONS, { copies: PLACES } );
const Stacks = () => Kept( "stacks", () => Q.MLRFindStarStacks( Image( STACKED.map( Stack ).flat().concat( [ Clouds() ] ), 12 ), STACK_OPTIONS ) );

Test( "in a master of three patterns (D325): two reflections of three donuts each, under clouds: their sizes and light; none without them, none about the star when only the clouds are there", () =>
{
   const found = Stacks();
   assert.equal( found.length, 2, JSON.stringify( found.map( g => g.R ) ) );
   assert.ok( found[0].own === true && found[1].own !== true, "the first is the pattern's own" );
   found.forEach( ( g, k ) =>
   {
      console.log( "      " + g.R.toFixed( 1 ) + " px, " + (g.outer[0]/STACKED[k].amount).toFixed( 3 ) + " of its light, +- " + (g.sigma/STACKED[k].amount).toFixed( 3 ) );
      Near( g.R, STACKED[k].R, 2.5, "the radius" );
      Near( g.outer[0]/STACKED[k].amount, 1, 0.2, "the light" );
      assert.equal( g.copies.length, 3 );
   } );
   assert.equal( Q.MLRFindStarStacks( Image( [ Clouds() ], 13 ), STACK_OPTIONS ).length, 0, "clouds alone" );
   assert.equal( Q.MLRFindStarStacks( Image( [], 14 ), STACK_OPTIONS ).length, 0, "nothing" );
   // another channel
   const other = Image( Stack( { R: STACKED[0].R, amount: 0.6*STACKED[0].amount } ).concat( [ Clouds() ] ), 15 );
   const seen = Q.MLRStarStackAmounts( other, found, STACK_OPTIONS );
   Near( seen[0].amount/found[0].outer[0], 0.6, 0.2, "the light there" );
   assert.ok( seen[1].amount < 0.25*found[1].outer[0], "none there: " + seen[1].amount/found[1].outer[0] );
}, { slow: true } );

Test( "a stack around the star is drawn donut by donut (D325): kept through JSON, as bright as measured, each one outlined; a bad one is an error, named; the text", () =>
{
   const by = STACKED.map( ( d, k ) => ( { R: d.R, x: STAR.x + TOWARD[0]*d.R, y: STAR.y + TOWARD[1]*d.R, w: 0.85*FRINGE*Math.sqrt( d.R/RL ), hole: HOLE, hx: 0, hy: 0, holeWide: 0,
      vaneWidth: 0.02, vaneDepth: 0.55, outer: [ d.amount, 0, 0, 0, 0 ], inner: [ d.amount, 0, 0, 0, 0 ], z: 5 + 2*k, sigma: 1e-5, nulls: [ 1e-5 ], capped: false, own: k === 0,
      copies: PLACES.map( p => [ p[0]/RL, p[1]/RL, p[2] ] ) } ) );
   const { source, adjust } = Drawn( { donuts: by } );
   const text = Q.MLRAdjustToJSON( adjust );
   const back = Q.MLRAdjustFromJSON( text );
   assert.equal( Q.MLRAdjustToJSON( back ), text, "round trip" );
   const ghosts = back.stacks.S1.edges.ghosts;
   assert.ok( ghosts.G143.copies.length === 3 && ghosts.G143.own === true && ghosts.G143.weak === true && ghosts.G109.weak === undefined, text );
   const layer = Rendered( source, back );
   const truth = STACKED.map( Stack ).flat();
   let left = 0;
   let all = 0;
   for ( let q = 0; q < layer.length; ++q )
   {
      const v = truth.reduce( ( s, t ) => s + t[q], 0 );
      left += (v - layer[q])*(v - layer[q]);
      all += v*v;
   }
   console.log( "      left: " + (100*Math.sqrt( left/all )).toFixed( 1 ) + " %" );
   assert.ok( Math.sqrt( left/all ) < 0.12, "left " + Math.sqrt( left/all ) );
   // the box about it holds all three
   const plan = Q.MLRRemovalPlan( source.lattices, N, N, 1, { sources: [ source ], adjust: back } );
   const [ x0, y0, x1, y1 ] = Q.MLRReflectionBox( plan, "S1", "G109" );
   const alone = Q.MLRRenderGhostLayer( plan, Q.MLRNewTile( 0, 0, N, N, 1 ), { only: { kind: "ghost", ghost: plan.ghosts.findIndex( g => g.ghost.R0 === 109 ) } } )[0];
   assert.ok( alone.some( v => v > 0 ) && alone.every( ( v, q ) => v === 0 || (q % N >= x0 && q % N < x1 && Math.floor( q/N ) >= y0 && Math.floor( q/N ) < y1) ), "its box" );
   const f = JSON.parse( text );
   for ( const bad of [ [ [ 0, 0, 1 ] ], [ [ 0, 0, 0.5 ], [ 0.1, 0, 0.2 ] ], [ [ 0, 0, 0.5 ], [ 5, 0, 0.5 ] ], [ [ 0, 0, 0.5 ], [ 0, "1", 0.5 ] ], 3 ] )
   {
      f.stacks.S1.edges.ghosts.G109.copies = bad;
      assert.throws( () => Q.MLRNewAdjust( f ), /G109: copies must be/, JSON.stringify( bad ) );
   }
   const Row = ( R, weak ) => ( { key: "G" + R, R, z: 5, amount: 1, sigma: 0.1, weak, places: 3 } );
   assert.match( Q.MLRStackAroundText( { rows: [ Row( 421, true ), Row( 322, false ) ] }, true ), /each is drawn as 3 donuts beside each other, like the others, with a row of its own\. The one of 421 px is weak/ );
   assert.match( Q.MLRStackAroundText( { rows: [] }, false ), /use Find stacked reflections first/ );
   assert.ok( !/Find stacked/.test( Q.MLRStackAroundText( { rows: [] }, true ) ) );
} );

Test( "in the detection's place (D319): those of the sizes looked for go, the others and one drawn by hand of another size stay; without the sizes nothing changes; the box takes or leaves them all; the texts", () =>
{
   const { source, adjust } = Drawn( ByHand() );
   const G = ( R0, more ) => Object.assign( { id: "S1G" + R0, sourceId: "S1", R0, centre: { x: 1, y: 2 }, selected: true, accepted: true, enabled: true,
                                              perChannel: [ { channel: 0, radius: R0, edgeWidth: 4, amplitude: 1e-4, accepted: true } ] }, more || {} );
   source.ghosts = [ G( 143 ), G( 30 ), G( 120, { drawnGhost: true } ), G( 99, { drawnGhost: true } ) ];
   const Sizes = a => Array.from( Q.MLRAdjustGhosts( source, a ), g => g.R0 ).sort( ( p, q ) => p - q );
   const own = ByHand().donuts.map( g => Math.round( g.R ) );
   assert.deepEqual( Sizes( adjust ), [ 30, 120 ].concat( own ).sort( ( p, q ) => p - q ) );
   assert.deepEqual( Sizes( null ), [ 30, 99, 120, 143 ] );
   const f = JSON.parse( Q.MLRAdjustToJSON( adjust ) );
   delete f.stacks.S1.edges.around;
   assert.deepEqual( Sizes( Q.MLRNewAdjust( f ) ), [ 30, 99, 120, 143 ], "an icon from before" );
   f.stacks.S1.edges.around = [ 5, 1 ];
   assert.throws( () => Q.MLRNewAdjust( f ), /around must be two sizes/ );

   source.ghosts = [];
   const off = Drawn( ByHand(), { centre: { S1: 0 } } );
   assert.ok( Rendered( off.source, off.adjust ).every( v => v === 0 ), "its box unticked" );
   assert.ok( Q.MLRCentreBoxShown( source, adjust ) === true && Q.MLRCentreBoxShown( off.source, off.adjust ) === false );
   assert.ok( /^reflections around the star removed: \d+ and \d+ px in radius/.test( Q.MLRCentreStatusText( source, adjust ) ), Q.MLRCentreStatusText( source, adjust ) );
   assert.ok( /left in the image/.test( Q.MLRCentreStatusText( off.source, off.adjust ) ) );

   const one = Rendered( source, adjust );
   const key = "G" + own[0];
   const half = Rendered( source, Q.MLRNewAdjust( Object.assign( JSON.parse( Q.MLRAdjustToJSON( adjust ) ), { reflections: { S1: { [key]: { amount: 0 } } } } ) ) );
   assert.ok( one.some( ( v, q ) => v !== half[q] ) && half.some( v => v > 0 ), "one of them left in by its own Amount" );

   const Row = ( R, weak ) => ( { key: "G" + R, R, z: 20, amount: 1, sigma: 0.1, weak } );
   const Text = rows => Q.MLRStackAroundText( { around: [ 1, 2 ], ghosts: null, rows } );
   assert.equal( Q.MLRStackAroundText( null ), "" );
   assert.ok( /No reflection was found/.test( Text( [] ) ) );
   assert.ok( /3 reflections were found around the star itself, 575, 405 and 372 px in radius.*The one of 575 px is weak/.test(
                 Text( [ Row( 575, true ), Row( 405, false ), Row( 372, false ) ] ) ), Text( [ Row( 575, true ), Row( 405, false ), Row( 372, false ) ] ) );
} );

// ----------------------------------------------------------------------------
// EOF MLRStarGhosts.test.js - Released 2026-12-25
