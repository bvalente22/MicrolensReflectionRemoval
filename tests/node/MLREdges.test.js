// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLREdges.test.js - Released 2026-12-25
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
 * Fitted edges (D306 to D309; design 7.45): the adjust's edges, one
 * reflection's own donut, the fit (MLRFitEdges()) on single and stacked
 * donuts with its refusals, what is dropped and what stays, Hole size by
 * hand, and the texts. The edges' fringes, the profile all reflections share
 * and a donut about the star in the adjust (D310 to D312; design 7.46; how
 * they are found: MLRStarGhosts.test.js).
 *
 * The scenes are drawn here by a formula of their own, not by the code under
 * test: every reflection a soft-edged ring whose light falls off
 * exponentially from the star's side to the far side (a crescent), its hole
 * off the middle, the fit handed a plain donut of another size. A reflection
 * is a circle in the directions of the light, so in the image it is a little
 * longer away from the star. With fringe, its edges are Fresnel's (a table of
 * its own, summed up here).
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const Q = PJSRNode.Load( path.join( ROOT, "src", "core", "MLREdges.js" ) ).context;

const N = 1200;
const FACTOR = 2;
const R = 87;
const EPS = 0.45;
const K = 2000;
const S = 0.13;
const PHI = 0.1;
const AMPLITUDES = [ 0.004, 0.003, 0.0025, 0.002, 0.0015 ];

// the donut drawn: outer edge, hole, its place (radii), the light's fall
const TRUE = { outer: 1.07, hole: 0.52, x: 0.07, y: -0.05, soft: 0.05, fall: 0.8 };

// the fit of edges without fringes, as the soft-edged scenes have them
const PLAIN = { fringes: false, radial: false };

// Fresnel's light across a straight edge at x (in its own unit, 0 at the
// shadow line), summed up in small steps from far in the dark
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
   return x => (x <= -10) ? 0 : ((x >= 19.9) ? 1 : list[Math.round( (x + 10)/step )]);
})();

// The light behind an opaque strip (D347) of half width u0 at x across it (the
// fringes' scale w): the two halves of the wave beside it, summed up in steps.
const STRIP = (() =>
{
   const step = 0.002;
   const n = 10001;
   const c = new Float64Array( n );
   const s = new Float64Array( n );
   for ( let k = 1; k < n; ++k )
   {
      const x = (k - 0.5)*step;
      c[k] = c[k - 1] + step*Math.cos( Math.PI*x*x/2 );
      s[k] = s[k - 1] + step*Math.sin( Math.PI*x*x/2 );
   }
   const At = ( list, x ) => Math.sign( x )*list[Math.min( n - 1, Math.round( Math.abs( x )/step ) )];
   return ( x, u0, w ) =>
   {
      const u = Math.SQRT2*x/w;
      // from - infinity to u - u0 and from u + u0 on: ( 1 + i ) less the strip
      const re = 1 - (At( c, u + u0 ) - At( c, u - u0 ));
      const im = 1 - (At( s, u + u0 ) - At( s, u - u0 ));
      return (re*re + im*im)/2;
   };
})();

// the same seen through a blur (Gaussian, sigma)
function Blurred( x, u0, w, sigma )
{
   let a = 0;
   let b = 0;
   for ( let k = -20; k <= 20; ++k )
   {
      const g = Math.exp( -k*k/50 );
      a += g*STRIP( x + k*sigma/5, u0, w );
      b += g;
   }
   return a/b;
}

function Lattice( extra )
{
   return Object.assign( { id: "L1", K, s: S, discRadius: R, epsilon: EPS, holeEdgeWidth: -1, phi: PHI, maxOrder: 2, gradient: -0.35,
                           edgeWidth: 12, star: { x: N/2, y: N/2, rCore: 0 }, patternCentre: { x: N/2, y: N/2 }, accepted: true,
                           sourceId: "S1", vanes: null, perChannel: [ { channel: 0, accepted: true,
                              amplitudes: Float64Array.from( AMPLITUDES ) } ] }, extra || {} );
}

const ORDERS = [];
for ( let n = -2; n <= 2; ++n )
   for ( let m = -2; m <= 2; ++m )
      if ( m !== 0 || n !== 0 )
         ORDERS.push( [ m, n ] );

// the class of an order in AMPLITUDES: (1,0), (1,1), (2,0), (2,1), (2,2)
function ClassOf( m, n )
{
   const a = Math.max( Math.abs( m ), Math.abs( n ) );
   const b = Math.min( Math.abs( m ), Math.abs( n ) );
   return (a === 1) ? b : 2 + b;
}

/*
 * One reflection added to img: d ({ outer, hole (-1: none), x, y, soft, fall }), its
 * middle moved by (dx, dy) px, times weight. d.side: light that falls across the
 * order's direction too, as the grid's mirror image has it (D397): (2, 1) and
 * (2, -1) lit from opposite sides, none along the grid's own axes.
 */
function Ring( img, m, n, d, dx, dy, weight )
{
   const c = Math.cos( PHI );
   const s = Math.sin( PHI );
   const a = S*(m*c - n*s);
   const b = S*(m*s + n*c);
   const z = Math.sqrt( 1 - a*a - b*b );
   const x0 = N/2 + K*a/z;
   const y0 = N/2 + K*b/z;
   const len = Math.hypot( a, b );
   const side = (d.side || 0)*Math.sign( m*n*(Math.abs( m ) - Math.abs( n )) );
   const Step = t => (t <= 0) ? 0 : ((t >= 1) ? 1 : t);
   const reach = Math.ceil( 1.6*R );
   let mean = 0;
   let count = 0;
   const at = [];
   for ( let j = Math.max( 0, Math.floor( y0 ) - reach ); j <= Math.min( N - 1, y0 + reach ); ++j )
      for ( let i = Math.max( 0, Math.floor( x0 ) - reach ); i <= Math.min( N - 1, x0 + reach ); ++i )
      {
         const x = i - N/2 - dx;
         const y = j - N/2 - dy;
         const h = Math.sqrt( K*K + x*x + y*y );
         const u = (x/h - a)*K/R;
         const v = (y/h - b)*K/R;
         const out = d.outer - Math.hypot( u, v );
         const hole = Math.hypot( u - d.x, v - d.y ) - d.hole;
         const lit = (d.fringe > 0) ? FRESNEL( out/d.fringe )*FRESNEL( hole/d.fringe )*(1 + (d.bump || 0)*Math.exp( -Math.pow( (hole/(hole + out) - 0.7)/0.1, 2 ) )) :
                                      Step( out/d.soft + 0.5 )*Step( hole/d.soft + 0.5 );
         if ( lit < 1e-4 )
            continue;
         // d.vanes: { angles (degrees), half, depth }: dark lines through the hole's middle
         let shade = 1;
         if ( d.vanes !== undefined )
            for ( const g of d.vanes.angles )
               if ( Math.abs( (v - d.y)*Math.cos( g*Math.PI/180 ) - (u - d.x)*Math.sin( g*Math.PI/180 ) ) < d.vanes.half )
                  shade *= 1 - d.vanes.depth;
         // d.strips: { angles, u0, w (radii) }: the same as thin strips cast it;
         // d.arms (D404): how far each arm lies beside its line, two per angle
         if ( d.strips !== undefined )
            d.strips.angles.forEach( ( g, k ) =>
            {
               const c1 = Math.cos( g*Math.PI/180 );
               const s1 = Math.sin( g*Math.PI/180 );
               const arm = (d.arms === undefined) ? 0 : d.arms[((u - d.x)*c1 + (v - d.y)*s1 >= 0) ? 2*k : 2*k + 1];
               shade *= STRIP( (v - d.y)*c1 - (u - d.x)*s1 - arm, d.strips.u0, d.strips.w );
            } );
         const value = shade*lit*Math.exp( -d.fall*(u*a + v*b)/len - side*(v*a - u*b)/len );
         at.push( [ j*N + i, value ] );
         mean += value;
         count += lit;
      }
   for ( const [ q, value ] of at )
      img[q] += weight*AMPLITUDES[ClassOf( m, n )]*value*count/mean;
}

/*
 * The reflection in the middle added to img (an even donut with fringes):
 * d ({ R, x, y (px from the star), hole, fringe (its radii), amplitude }). Returns the
 * ghost the pipeline looked at and did not take, 3 % too small.
 */
function Middle( img, d )
{
   for ( let j = 0; j < N; ++j )
      for ( let i = 0; i < N; ++i )
      {
         const rho = Math.hypot( i - N/2 - d.x, j - N/2 - d.y )/d.R;
         if ( rho < 1.5 )
            img[j*N + i] += d.amplitude*FRESNEL( (1 - rho)/d.fringe )*FRESNEL( (rho - d.hole)/d.fringe );
      }
   return { id: "S1G1", sourceId: "S1", R0: 0.97*d.R, centre: { x: N/2 + d.x, y: N/2 + d.y }, epsilon: 0, gradient: 0, vanes: null,
            selected: false, accepted: false, forced: false, enabled: true,
            perChannel: [ { channel: 0, radius: 0.97*d.R, edgeWidth: 8, amplitude: 0, accepted: false, profile: null } ] };
}

/*
 * o: places ([ [ dx, dy, share ] ]; default one), donut (TRUE), seed,
 * lattice (the fitted lattice's extra fields), clean (no noise), orders,
 * odd (by order: { donut, dx, dy }, what this reflection has of its own),
 * middle (Middle()), glow (of the star: its light at its middle), noise (times
 * the usual: a faint pattern).
 */
function Scene( o )
{
   const img = new Float32Array( N*N );
   for ( const p of o.places || [ [ 0, 0, 1 ] ] )
      for ( const [ m, n ] of o.orders || ORDERS )
      {
         const odd = (o.odd || {})[m + "," + n] || {};
         Ring( img, m, n, Object.assign( {}, TRUE, o.donut || {}, odd.donut || {} ), p[0] + (odd.dx || 0), p[1] + (odd.dy || 0), p[2] );
      }
   const ghosts = [];
   if ( o.middle !== undefined )
      ghosts.push( Middle( img, o.middle ) );
   const light = Float32Array.from( img );
   if ( o.glow > 0 )
      for ( let q = 0; q < img.length; ++q )
         img[q] += o.glow/(1 + Math.pow( Math.hypot( q % N - N/2, Math.floor( q/N ) - N/2 )/40, 2 ));
   let s = o.seed || 1;
   const U = () =>
   {
      s = (s*1103515245 + 12345) % 2147483648;
      return (s + 0.5)/2147483648;
   };
   const noise = Float32Array.from( img, () => 0.01 + 0.0006*(o.noise || 1)*Math.sqrt( -2*Math.log( U() ) )*Math.cos( 2*Math.PI*U() ) );
   for ( let q = 0; q < img.length; ++q )
      img[q] += noise[q];
   const L = Lattice( o.lattice );
   const source = { id: "S1", x: N/2, y: N/2, rCore: 0, lattices: [ L ], ghosts, halo: null };
   return { light, noise, image: img, maps: Q.MLRBuildMaps( [ img ], N, N, FACTOR ),
            result: { sources: [ source ], lattices: [ L ], located: { skyModels: [] } } };
}

const s_kept = {};

function Kept( name, Make )
{
   if ( s_kept[name] === undefined )
      s_kept[name] = Make();
   return s_kept[name];
}

const One = () => Kept( "one", () => Scene( {} ) );
const OneFound = () => Kept( "oneFound", () => Q.MLRFitEdges( One().maps, One().result, Q.MLRNewAdjust( {} ), PLAIN ) );

function Layer( result, adjust )
{
   const plan = Q.MLRRemovalPlan( result.lattices, N, N, 1, { sources: result.sources, adjust } );
   return Q.MLRRenderLatticeLayer( plan, Q.MLRNewTile( 0, 0, N, N, 1 ) )[0];
}

/*
 * What a correction leaves of the scene's light: the RMS over what is lit.
 */
function Left( scene, adjust )
{
   const layer = Layer( scene.result, adjust );
   const middle = Q.MLRRenderGhostLayer( Q.MLRRemovalPlan( scene.result.lattices, N, N, 1, { sources: scene.result.sources, adjust } ), Q.MLRNewTile( 0, 0, N, N, 1 ) );
   if ( middle !== null )
      for ( let q = 0; q < layer.length; ++q )
         layer[q] += middle[0][q];
   let sum = 0;
   let count = 0;
   for ( let q = 0; q < layer.length; ++q )
      if ( scene.light[q] !== 0 || layer[q] !== 0 )
      {
         sum += (scene.light[q] - layer[q])*(scene.light[q] - layer[q]);
         ++count;
      }
   return Math.sqrt( sum/count );
}

const Near = ( a, b, d, what ) => assert.ok( Math.abs( a - b ) <= d, what + ": " + a + ", expected " + b + " +/- " + d );

const LIGHT = [ 1, -0.3, 0, 0, 0, 0, 0, 1, -0.6, 0, 0.1, 0, 0, 0 ];
const ENTRY = { copies: [ [ 0, 0, 1 ] ], hole: [ 0.5, 0.05, 0.05, 0 ], outer: [ 1.06, 0.05 ], orders: [ "1,0" ],
                edges: { centre: [ 0.1, -0.2 ], orders: { "1,0": [ 2, -1, 0.06, -0.04 ].concat( LIGHT ) } } };

function Adjust( entry, more )
{
   return Q.MLRNewAdjust( Object.assign( { stacks: { S1: Object.assign( {}, ENTRY, entry || {} ) } }, more || {} ) );
}

// ----------------------------------------------------------------------------
// The adjust and the drawing
// ----------------------------------------------------------------------------

Test( "edges (D306) in the adjust: kept through JSON; one place only with them; a bad value is an error, named", () =>
{
   const text = Q.MLRAdjustToJSON( Adjust() );
   assert.equal( Q.MLRAdjustToJSON( Q.MLRAdjustFromJSON( text ) ), text, "round trip" );
   assert.deepEqual( JSON.parse( text ).stacks.S1.edges, ENTRY.edges );
   assert.throws( () => Adjust( { edges: undefined } ), /copies must be 2/ );
   const Bad = ( edges, pattern ) => assert.throws( () => Adjust( { edges } ), pattern, JSON.stringify( edges ) );
   const V = ENTRY.edges.orders["1,0"];
   Bad( { centre: [ 3, 0 ], orders: {} }, /edges must be/ );
   Bad( { centre: [ 0, 0 ] }, /edges must be/ );
   Bad( { centre: [ 0, 0 ], orders: { "1,0": V.slice( 1 ) } }, /18 or 26 numbers/ );
   Bad( { centre: [ 0, 0 ], orders: { "0,0": V } }, /18 or 26 numbers/ );
   Bad( { centre: [ 0, 0 ], orders: { "1,0": [ 2, -1, 0.5 ].concat( V.slice( 3 ) ) } }, /18 or 26 numbers/ );
   Bad( { centre: [ 0, 0 ], amounts: { "1,0": 0 }, orders: {} }, /amounts/ );
   Bad( { centre: [ 0, 0 ], amounts: { "x": 1 }, orders: {} }, /amounts/ );
   Bad( { centre: [ 0, 0 ], channel: 1.5, orders: {} }, /channel/ );
   const more = Adjust( { edges: { centre: [ 0, 0 ], channel: 1, amounts: { "1,0": 0.004 }, orders: { "1,0": V } } } );
   assert.deepEqual( JSON.parse( Q.MLRAdjustToJSON( more ) ).stacks.S1.edges, { centre: [ 0, 0 ], channel: 1, amounts: { "1,0": 0.004 }, orders: { "1,0": V } } );
   Bad( { centre: [ 0, 0 ], orders: { "1,0": V.slice( 0, 17 ).concat( [ 99 ] ) } }, /18 or 26 numbers/ );
   Bad( { centre: [ 0, 0 ], orders: { "1,0": V.concat( [ 0, 0, 0, 0 ] ) } }, /18 or 26 numbers/ );
} );

Test( "five harmonics (D401): the light's 26 numbers kept through JSON; without the fourth and fifth drawn as the 18 of before; with them where they say", () =>
{
   const { result } = One();
   const V = ENTRY.edges.orders["1,0"];
   const Wide = ( inner, outer ) => ({ centre: ENTRY.edges.centre, orders: { "1,0": V.slice( 0, 11 ).concat( inner, V.slice( 11 ), outer ) } });
   const none = Adjust( { edges: Wide( [ 0, 0, 0, 0 ], [ 0, 0, 0, 0 ] ) } );
   const text = Q.MLRAdjustToJSON( none );
   assert.equal( JSON.parse( text ).stacks.S1.edges.orders["1,0"].length, 26 );
   assert.equal( Q.MLRAdjustToJSON( Q.MLRAdjustFromJSON( text ) ), text, "round trip" );
   const before = Layer( result, Adjust() );
   const same = Layer( result, none );
   const more = Layer( result, Adjust( { edges: Wide( [ 0, 0, 0.2, 0 ], [ 0, 0, 0.2, 0 ] ) } ) );
   let most = 0;
   for ( let q = 0; q < before.length; ++q )
      most = Math.max( most, Math.abs( before[q] - same[q] ) );
   assert.ok( most < 1e-9, "the same light: " + most );
   // the fifth harmonic: five bright and five dark directions about the order's
   for ( let k = 0; k < 10; ++k )
   {
      const t = PHI + k*Math.PI/5;
      const a = S*Math.cos( PHI ) + (0.1 + 0.8*Math.cos( t ))*R/K;
      const b = S*Math.sin( PHI ) + (-0.2 + 0.8*Math.sin( t ))*R/K;
      const z = Math.sqrt( 1 - a*a - b*b );
      const q = Math.round( N/2 + K*b/z - 1 )*N + Math.round( N/2 + K*a/z + 2 );
      if ( before[q] > 0 && Math.hypot( 0.04 + 0.8*Math.cos( t ), -0.16 + 0.8*Math.sin( t ) ) > 0.56 )
         Near( (more[q] - before[q])/AMPLITUDES[0], (k % 2 === 0) ? 0.2 : -0.2, 0.03, "the light in direction " + k );
   }
} );

Test( "seen in a mirror (D397): which orders are the others' mirror images; there and back is the same light", () =>
{
   // the grid's eight symmetries: (2, 1) turned by quarter turns keeps its side, mirrored it changes
   for ( const [ m, n ] of [ [ 2, 1 ], [ -1, 2 ], [ -2, -1 ], [ 1, -2 ], [ 3, 1 ], [ 3, 2 ] ] )
      assert.equal( Q.MLREdgesMirror( m, n )*Q.MLREdgesMirror( n, m ), -1, m + "," + n );
   for ( const [ m, n ] of [ [ 2, 1 ], [ -1, 2 ], [ -2, -1 ], [ 1, -2 ] ] )
      assert.equal( Q.MLREdgesMirror( m, n ), Q.MLREdgesMirror( 2, 1 ), m + "," + n );
   for ( const [ m, n ] of [ [ 1, 0 ], [ 0, -2 ], [ 1, 1 ], [ -2, 2 ], [ -1, -1 ] ] )
      assert.equal( Q.MLREdgesMirror( m, n ), 1, "its own mirror image: " + m + "," + n );
   const light = Array.from( { length: 22 }, ( q, k ) => k + 1 );
   const seen = Q.MLREdgesMirrored( light, -1 );
   assert.deepEqual( Array.from( Q.MLREdgesMirrored( seen, -1 ) ), light );
   assert.deepEqual( Array.from( Q.MLREdgesMirrored( light, 1 ) ), light );
   for ( const t of [ 0.3, 1.7, 4 ] )
      Near( Q.MLREdgesLightAt( seen, 0.4, Math.cos( t ), Math.sin( t ), 0 ), Q.MLREdgesLightAt( light, 0.4, Math.cos( t ), -Math.sin( t ), 0 ), 1e-9, "the light on the other side" );
} );

Test( "drawn (D306): a reflection has its own place, hole and light, each where the numbers say; Interior: ramp leaves the light away; the others are bit-identical", () =>
{
   const { result } = One();
   const plain = Layer( result, Q.MLRNewAdjust( {} ) );
   const own = Layer( result, Adjust() );
   const c = Math.cos( PHI );
   const s = Math.sin( PHI );
   // the pixel of a point of the reflection, moved by its 2, -1 px
   const At = ( layer, u, v ) =>
   {
      const a = S*c + u*R/K;
      const b = S*s + v*R/K;
      const z = Math.sqrt( 1 - a*a - b*b );
      return layer[Math.round( N/2 + K*b/z - 1 )*N + Math.round( N/2 + K*a/z + 2 )]/AMPLITUDES[0];
   };
   // the light on a circle about its centre, in the order's outward frame
   for ( const deg of [ 0, 60, 120, 180, 240, 300 ] )
   {
      const t = deg*Math.PI/180;
      const u = 0.1 + 0.8*Math.cos( t );
      const v = -0.2 + 0.8*Math.sin( t );
      const w = (0.8 - 0.5)/0.56;
      const Knot = k => LIGHT[k] + LIGHT[k + 1]*Math.cos( t - PHI ) + LIGHT[k + 3]*Math.cos( 2*(t - PHI) );
      if ( Math.hypot( u, v ) < 1 && Math.hypot( u - 0.06, v + 0.04 ) > 0.56 )
         Near( At( own, u, v ), (1 - w)*Knot( 0 ) + w*Knot( 7 ), 0.03, "the light at " + deg + " degrees" );
   }
   // its edges at half height along the image's x, through its middle
   assert.ok( At( own, 1.02, 0 ) > 0.1 && At( own, 1.10, 0 ) === 0, "the outer edge" );
   assert.ok( At( own, 0.06 + 0.46, -0.04 ) === 0 && At( own, 0.06 + 0.54, -0.04 ) > 0.1, "the hole's edge on one side" );
   assert.ok( At( own, 0.06 - 0.46, -0.04 ) === 0 && At( own, 0.06 - 0.54, -0.04 ) > 0.1, "and on the other" );
   const ramp = Layer( result, Adjust( {}, { interior: 0 } ) );
   const g = Q.MLRClassGradient( Q.MLRLatticeGeometry( result.lattices[0] ), { i: 1, j: 0 } );
   Near( At( ramp, 0.8*c, 0.8*s ) - At( ramp, -0.8*c, -0.8*s ), 1.6*g/1.06, 0.03, "the ramp" );
   for ( const [ dx, dy ] of [ [ -K*S*c, -K*S*s ], [ K*S*s, -K*S*c ] ] )
      for ( let k = -80; k <= 80; k += 5 )
      {
         const q = Math.round( N/2 + dy + 0.6*k )*N + Math.round( N/2 + dx + k );
         assert.equal( own[q], plain[q] );
      }
} );

// ----------------------------------------------------------------------------
// The fit
// ----------------------------------------------------------------------------

Test( "found (D306), single donuts: the outer edge, the hole and its place, the crescent's light; what is left falls to under a third", () =>
{
   const found = OneFound();
   assert.ok( found.found && found.edges === true, found.reason );
   const s = found.stack;
   assert.equal( s.copies.length, 1 );
   Near( s.outer[0], TRUE.outer, 0.01, "the outer edge" );
   Near( s.hole[0], TRUE.hole, 0.015, "the hole's edge" );
   Near( s.hole[2], TRUE.x, 0.02, "the hole's place, x" );
   Near( s.hole[3], TRUE.y, 0.02, "the hole's place, y" );
   assert.ok( s.orders.length >= 20, s.orders.length + " reflections drawn so" );
   const adjust = Q.MLRApplyStack( Q.MLRNewAdjust( {} ), found, One().result );
   const before = Left( One(), Q.MLRNewAdjust( {} ) );
   const after = Left( One(), adjust );
   console.log( "      left (RMS): " + (1e6*before).toFixed( 0 ) + "e-6 before, " + (1e6*after).toFixed( 0 ) + "e-6 after" );
   assert.ok( after < before/3, "left: " + before + " -> " + after );
   assert.equal( found.tests.own, 0.1, "all lit alike (D398): next to nothing of its own" );
   assert.equal( s.edges.orders["1,0"].length, 26 );
}, { slow: true } );

Test( "found (D397): (2, 1) and (2, -1) lit from opposite sides, as each other's mirror images", () =>
{
   const scene = Scene( { donut: { side: 0.6 }, seed: 21 } );
   const found = Q.MLRFitEdges( scene.maps, scene.result, Q.MLRNewAdjust( {} ), PLAIN );
   assert.ok( found.found, found.reason );
   // the light across the order's direction on the outer edge, in shares of the mean there
   const Side = o => found.stack.edges.orders[o][4 + 11 + 2]/found.stack.edges.orders[o][4 + 11];
   for ( const o of [ "2,1", "-1,2" ] )
      Near( Side( o ), -0.55, 0.08, "(" + o + ")" );
   for ( const o of [ "2,-1", "1,2", "-2,1" ] )
      Near( Side( o ), 0.55, 0.08, "(" + o + ")" );
   Near( Side( "1,0" ), 0, 0.05, "(1,0)" );
   const before = Left( scene, Q.MLRNewAdjust( {} ) );
   const after = Left( scene, Q.MLRApplyStack( Q.MLRNewAdjust( {} ), found, scene.result ) );
   console.log( "      left (RMS): " + (1e6*before).toFixed( 0 ) + "e-6 before, " + (1e6*after).toFixed( 0 ) + "e-6 after" );
   assert.ok( after < before/8, "left: " + before + " -> " + after );
}, { slow: true } );

Test( "found (D398): three reflections lit unlike the others of their class: the light is their own as far as the parts left out show it", () =>
{
   const scene = Scene( { odd: { "0,1": { donut: { fall: -0.6 } }, "-1,0": { donut: { fall: 0.1 } }, "1,1": { donut: { fall: 0.2 } } }, seed: 22 } );
   const found = Q.MLRFitEdges( scene.maps, scene.result, Q.MLRNewAdjust( {} ), PLAIN );
   assert.ok( found.found, found.reason );
   assert.equal( found.tests.own, 1 );
   const v = found.stack.edges.orders["0,1"];
   Near( v[4 + 11 + 1]/v[4 + 11], 0.6, 0.06, "brighter on the outer side" );
   const after = Left( scene, Q.MLRApplyStack( Q.MLRNewAdjust( {} ), found, scene.result ) );
   console.log( "      left (RMS): " + (1e6*after).toFixed( 0 ) + "e-6" );
   assert.ok( after < 0.00013, "left: " + after + " (0.00043 with next to nothing of their own)" );
}, { slow: true } );

Test( "found (D400): reflections cut by the frame take part and get their own places", () =>
{
   const scene = Scene( { odd: { "2,2": { dx: 2, dy: -1.5 }, "-2,2": { dx: -2, dy: 1 } }, seed: 23 } );
   const log = [];
   // (all but those wholly inside count as cut)
   const found = Q.MLRFitEdges( scene.maps, scene.result, Q.MLRNewAdjust( {} ), Object.assign( {}, PLAIN, { wholeCells: 0.95, log: t => log.push( t ) } ) );
   assert.ok( found.found, found.reason );
   assert.match( log[0], /^(\d+) reflections, \1 for the shape/ );
   const o = found.stack.edges.orders;
   Near( o["2,2"][0], 2, 0.6, "its place, x" );
   Near( o["2,2"][1], -1.5, 0.6, "its place, y" );
   Near( o["-2,2"][0], -2, 0.6, "the other's, x" );
   Near( o["-2,2"][1], 1, 0.6, "the other's, y" );
}, { slow: true } );

// what a correction leaves of the scene's light near (x, y), as far as a frame of width x height shows it
function LeftNear( scene, found, width, height, x, y )
{
   const layer = Layer( scene.result, Q.MLRApplyStack( Q.MLRNewAdjust( {} ), found, scene.result ) );
   let sum = 0;
   for ( let j = Math.floor( y - 1.3*R ); j < Math.min( height, y + 1.3*R ); ++j )
      for ( let i = Math.floor( x - 1.3*R ); i < Math.min( width, x + 1.3*R ); ++i )
         sum += Math.pow( scene.light[j*N + i] - layer[j*N + i], 2 );
   return Math.sqrt( sum );
}

Test( "found (D407): a reflection of which the frame shows a small part has its own light; whether it is drawn so its class says", () =>
{
   const scene = Scene( { odd: { "0,1": { donut: { fall: -0.6 } }, "-1,0": { donut: { fall: 0.1 } }, "2,1": { donut: { fall: -0.6 } } }, seed: 24 } );
   // (2, 1), about (1113, 923), in the frame's corner: an eighth of its patch, a fifteenth of its disc
   const W = 1080;
   const H = 890;
   const img = new Float32Array( W*H );
   for ( let j = 0; j < H; ++j )
      img.set( scene.image.subarray( j*N, j*N + W ), j*W );
   const maps = Q.MLRBuildMaps( [ img ], W, H, FACTOR );
   const Fit = options => Q.MLRFitEdges( maps, scene.result, Q.MLRNewAdjust( {} ), Object.assign( { centre: false }, PLAIN, options ) );
   const found = Fit( {} );
   assert.ok( found.found, found.reason );
   const before = Fit( { minCells: 0.16 } );
   const Row = f => f.rows.find( r => r.order === "2,1" );
   assert.ok( Row( before ) === undefined && Row( found ) !== undefined, "measured" );
   assert.ok( Fit( { minLit: 0.1 } ).rows.every( r => r.order !== "2,1" ), "not when next to nothing of the disc shows" );
   const left = [ before, found ].map( f => LeftNear( scene, f, W, H, 1113, 923 ) );
   console.log( "      left there: " + left.map( v => (1e3*v).toFixed( 1 ) ).join( ", " ) + " e-3 (with its class's light, with its own)" );
   assert.ok( left[1] < 0.5*left[0], "left: " + left.join() );
   // by its class: with every reflection counted as one that shows few cells,
   // all of a class are drawn alike
   const byClass = Fit( { ownCells: 2 } );
   const gains = {};
   const Of = q => q.split( "," ).map( v => Math.abs( Number( v ) ) ).sort().join();
   for ( const r of byClass.rows )
      gains[Of( r.order )] = (gains[Of( r.order )] || 0) + r.gain;
   for ( const r of byClass.rows )
      assert.equal( r.ticked, gains[Of( r.order )] > 0, r.order );
}, { slow: true } );

Test( "found on a stack (D306): two places a few px off and the ramp's donut: the places come right, every donut has the edges", () =>
{
   const places = [ [ 11, -6, 0.6 ], [ -16.5, 9, 0.4 ] ];
   const scene = Scene( { places, seed: 3 } );
   const start = Q.MLRNewAdjust( { stacks: { S1: { copies: [ [ 9, -3, 0.55 ], [ -11, 3.6667, 0.45 ] ], hole: [ EPS, 0.08, 0, 0 ], outer: [ 1.01, 0.08 ],
                                                    orders: ORDERS.map( o => o.join( "," ) ) } } } );
   const found = Q.MLRFitEdges( scene.maps, scene.result, start, PLAIN );
   assert.ok( found.found, found.reason );
   const s = found.stack;
   assert.equal( s.copies.length, 2 );
   Near( s.outer[0], TRUE.outer, 0.015, "the outer edge" );
   Near( s.hole[0], TRUE.hole, 0.02, "the hole's edge" );
   Near( s.copies[0][0] - s.copies[1][0], 27.5, 2, "the places' distance, x" );
   Near( s.copies[0][1] - s.copies[1][1], -15, 2, "the places' distance, y" );
   Near( s.copies[0][2], 0.6, 0.05, "the shares" );
   const before = Left( scene, start );
   const after = Left( scene, Q.MLRApplyStack( start, found, scene.result ) );
   console.log( "      left (RMS): " + (1e6*before).toFixed( 0 ) + "e-6 before, " + (1e6*after).toFixed( 0 ) + "e-6 after" );
   assert.ok( after < before/2, "left: " + before + " -> " + after );
}, { slow: true } );

// D465, D466: a faint pattern of filled discs, lit unevenly; the finer cells
// left out, to be quick
const FAINT = Object.assign( { cellsFine: 0 }, PLAIN );
const Faint = o => Scene( { donut: Object.assign( { hole: -1, x: 0, y: 0 }, o.donut ), noise: 6, seed: 5, places: o.places,
                            lattice: { epsilon: 0, gradient: 0, edgeWidth: 16 } } );

Test( "a faint pattern (D465): the light measured on wider structures, where the parts left out show that it was wrong: what is left halves", () =>
{
   const scene = Faint( { donut: { fall: 1.5 } } );
   const none = Q.MLRNewAdjust( {} );
   const Fit = more => Q.MLRFitEdges( scene.maps, scene.result, none, Object.assign( {}, FAINT, more ) );
   const was = Fit( { lightSmooths: [] } );
   const found = Fit( {} );
   assert.ok( was.found && found.found, was.reason + found.reason );
   assert.equal( was.tests.smooth, undefined );
   assert.ok( found.tests.smooth > 0.2, "on structures of " + found.tests.smooth );
   const before = Left( scene, Q.MLRApplyStack( none, was, scene.result ) );
   const after = Left( scene, Q.MLRApplyStack( none, found, scene.result ) );
   console.log( "      left (RMS): " + (1e6*before).toFixed( 0 ) + "e-6 as before, " + (1e6*after).toFixed( 0 ) + "e-6 now" );
   assert.ok( after < 0.6*before, "left: " + before + " -> " + after );
}, { slow: true } );

Test( "a pattern whose light is right (D465): nothing changes, to the last bit", () =>
{
   const scene = One();
   const was = Q.MLRFitEdges( scene.maps, scene.result, Q.MLRNewAdjust( {} ), Object.assign( {}, FAINT, { lightSmooths: [] } ) );
   const found = Q.MLRFitEdges( scene.maps, scene.result, Q.MLRNewAdjust( {} ), FAINT );
   assert.ok( found.found, found.reason );
   assert.equal( found.tests.smooth, undefined );
   assert.equal( JSON.stringify( found.stack ), JSON.stringify( was.stack ) );
   assert.equal( JSON.stringify( found.rows ), JSON.stringify( was.rows ) );
}, { slow: true } );

Test( "the fine structure has the last word (D467): where it shows the parts left out worse with the light from wider structures, the light stays", () =>
{
   const Fall = fall => ( { donut: { fall } } );
   const scene = Scene( { donut: { hole: -1, x: 0, y: 0, fall: 1.5, side: 0.6 }, odd: { "0,1": Fall( -0.6 ), "-1,0": Fall( 0.1 ), "1,1": Fall( 0.2 ), "2,1": Fall( -0.6 ) },
                          seed: 503, lattice: { epsilon: 0, gradient: 0, edgeWidth: 16 } } );
   const said = [];
   const found = Q.MLRFitEdges( scene.maps, scene.result, Q.MLRNewAdjust( {} ), Object.assign( { log: x => { said.push( x ); } }, FAINT ) );
   assert.ok( found.found, found.reason );
   assert.ok( said.some( x => /^the light on structures of 0\.5 R/.test( x ) ), "the wider structures ask for another light" );
   assert.ok( said.some( x => /new light leaves [\d.]+ more: the light stays as it was$/.test( x ) ), said.filter( x => /fine structure/.test( x ) ).join( "; " ) );
   assert.equal( found.tests.smooth, undefined );
}, { slow: true } );

const START = { copies: [ [ 1, 6, 0.5 ], [ -1, -6, 0.5 ] ], hole: [ 0, 0, 0, 0 ], outer: [ 1.02, 0.08 ], orders: ORDERS.map( o => o.join( "," ) ) };
const LOG_OF_TWO = { groups: [ { turn: 0, share: 0.45 }, { turn: 180, share: 0.55 } ] };

Test( "faint stacked reflections (D466): two places the search was not sure of, told by their edges; the log's shares agree", () =>
{
   const scene = Faint( { donut: { fall: 0.8 }, places: [ [ 2, 9, 0.45 ], [ -1.64, -7.36, 0.55 ] ] } );
   const none = Q.MLRNewAdjust( {} );
   const found = Q.MLRFitFaintStack( scene.maps, scene.result, none, [ START ], Object.assign( { key: "S1", stacking: LOG_OF_TWO }, FAINT ) );
   assert.ok( found.found, found.reason );
   const c = found.stack.copies;
   assert.equal( c.length, 2 );
   Near( c[0][1] - c[1][1], 16.36, 1.5, "the places' distance, y" );
   Near( c[0][0] - c[1][0], 3.64, 1.5, "the places' distance, x" );
   Near( c[0][2], 0.45, 0.04, "the shares" );
   assert.ok( found.log !== null && found.log.agrees );
   assert.ok( found.tests.places.turned.every( v => v < 0 ), "turned: " + found.tests.places.turned );
   const after = Left( scene, Q.MLRApplyStack( none, found, scene.result ) );
   assert.ok( after < 0.25*Left( scene, none ), "left: " + after );
}, { slow: true } );

Test( "faint stacked reflections (D466): a single donut with a wide soft edge is not taken for two", () =>
{
   const scene = Faint( { donut: { fall: 0.8, soft: 0.25 } } );
   const found = Q.MLRFitFaintStack( scene.maps, scene.result, Q.MLRNewAdjust( {} ), [ START ], Object.assign( { key: "S1", stacking: LOG_OF_TWO }, FAINT ) );
   assert.ok( !found.found && found.stack === null, "found" );
   assert.match( found.reason, /^(One place fits|The same places turned)/ );
   assert.match( Q.MLRStackText( Object.assign( {}, found, { edges: false } ) ), /^No stacked reflections: / );
}, { slow: true } );

Test( "faint stacked reflections (D472): the places' fit starts with sharp edges, however soft those of the one donut, or of the search; the soft ones are tried where that is not sure", () =>
{
   const scene = One();
   const none = Q.MLRNewAdjust( {} );
   const was = Q.MLRFitEdges;
   const Starts = ( starts, edge, sure ) =>
   {
      const given = [];
      const one = { copies: [ [ 0, 0, 1 ] ], hole: [ 0, 0, 0, 0 ], outer: [ 1.02, edge ], orders: START.orders };
      Q.MLRFitEdges = ( maps, result, adjust, options ) =>
      {
         if ( options.against === undefined )
            return { found: true, stack: one, tests: {}, reason: "", places: [ [ [ 2, 9, 0.5 ], [ -2, -9, 0.5 ] ] ] };
         const s = adjust.stacks.S1;
         given.push( s );
         const places = { gain: sure( s.outer[1] )*10, sure: sure( s.outer[1] ), apart: 9, turned: [ -50, -50 ] };
         return { found: true, stack: Object.assign( {}, s, { copies: [ [ 2, 90, 0.5 ], [ -2, -90, 0.5 ] ] } ), tests: { places }, reason: "" };
      };
      try
      {
         const f = Q.MLRFitFaintStack( scene.maps, scene.result, none, starts, { key: "S1" } );
         given.push( { outer: [ f.found ? "taken" : "no", f.tests.places.sure ] } );
      }
      finally
      {
         Q.MLRFitEdges = was;
      }
      return given.map( s => s.outer.join( "," ) ).join( " " );
   };
   assert.equal( Starts( [], 0.177, () => 4 ), "1.02,0.05 taken,4", "sure: the soft start is not needed" );
   assert.equal( Starts( [ START ], 0.177, () => 4 ), "1.02,0.05 1.02,0.05 taken,4", "the search's places, and those of the one donut" );
   assert.equal( Starts( [], 0.177, e => (e > 0.05) ? 3.5 : 1 ), "1.02,0.05 1.02,0.177 taken,3.5", "the soft start does better" );
   assert.equal( Starts( [], 0.177, e => (e > 0.05) ? 1 : 2 ), "1.02,0.05 1.02,0.177 no,2", "neither is sure: the better one is told" );
   assert.equal( Starts( [], 0.03, () => 1 ), "1.02,0.03 no,1", "sharp already" );
   assert.equal( START.outer[1], 0.08, "the search's own entry is not touched" );
} );

Test( "the fit from a copy without its stars (D307): the starless maps are what is fitted", () =>
{
   const scene = One();
   // the scene's maps spoiled: only the starless copy holds the reflections
   const flat = Q.MLRBuildMaps( [ new Float32Array( N*N ).fill( 0.01 ) ], N, N, FACTOR );
   const found = Q.MLRFitEdges( flat, scene.result, Q.MLRNewAdjust( {} ), Object.assign( { starless: { mean: scene.maps.mean } }, PLAIN ) );
   assert.ok( found.found, found.reason );
   Near( found.stack.outer[0], TRUE.outer, 0.01, "the outer edge" );
}, { slow: true } );

Test( "not found (D306): donuts as the tool draws them; too few reflections in the image; no pattern", () =>
{
   const L = Lattice();
   const source = { id: "S1", x: N/2, y: N/2, rCore: 0, lattices: [ L ], ghosts: [], halo: null };
   const result = { sources: [ source ], lattices: [ L ], located: { skyModels: [] } };
   const img = Layer( result, Q.MLRNewAdjust( {} ) );
   let s = 5;
   for ( let q = 0; q < img.length; ++q )
   {
      s = (s*1103515245 + 12345) % 2147483648;
      img[q] += 0.01 + 0.0006*Math.sqrt( 12 )*(s/2147483648 - 0.5);
   }
   const adjust = Q.MLRNewAdjust( {} );
   const same = Q.MLRFitEdges( Q.MLRBuildMaps( [ img ], N, N, FACTOR ), result, adjust, PLAIN );
   assert.ok( !same.found && /do not clearly come off better/.test( same.reason ), JSON.stringify( [ same.found, same.reason, same.rows ] ) );
   assert.ok( same.rows.every( q => q.gain < 10 ), "on the parts left out nothing comes off better by chance (D399): " + same.rows.map( q => q.gain.toFixed( 1 ) ).join( " " ) );
   assert.equal( Q.MLRApplyStack( adjust, same, result ), adjust, "nothing is set" );
   assert.equal( Q.MLRStackText( same ), "The edges were left as they are: other edges were fitted, but the reflections do not clearly come off better with them." );
   const few = Lattice( { K: 9000 } );
   const off = Q.MLRFitEdges( One().maps, { sources: [ Object.assign( {}, source, { lattices: [ few ] } ) ], lattices: [ few ], located: { skyModels: [] } },
                              adjust, {} );
   assert.ok( !off.found && /reflections? lies? far enough inside the image|no pattern to look in/.test( off.reason ), off.reason );
   const none = Q.MLRFitEdges( One().maps, { sources: [], lattices: [], located: { skyModels: [] } }, adjust, {} );
   assert.ok( !none.found && /no pattern/.test( none.reason ), none.reason );
}, { slow: true } );

Test( "few (D373): a pattern almost as wide as the image, with fewer than three reflections well inside: from those that show a third of their patch, two at least", () =>
{
   const scene = One();
   const found = Q.MLRFitEdges( scene.maps, scene.result, Q.MLRNewAdjust( {} ), Object.assign( {}, PLAIN, { wholeCells: 1.01 } ) );
   assert.ok( found.found, found.reason );
   assert.ok( found.tests.few >= 2, String( found.tests.few ) );
   Near( found.stack.outer[0], TRUE.outer, 0.01, "the outer edge" );
   const usual = Q.MLRFitEdges( scene.maps, scene.result, Q.MLRNewAdjust( {} ), Object.assign( {}, PLAIN, { rounds: 1 } ) );
   assert.equal( usual.tests.few, undefined, "enough of them lie inside" );
   const none = Q.MLRFitEdges( scene.maps, scene.result, Q.MLRNewAdjust( {} ), Object.assign( {}, PLAIN, { wholeCells: 1.01, fewCells: 1.01 } ) );
   assert.ok( !none.found && none.reason === "Only 0 reflections lie far enough inside the image; the edges need 2.", none.reason );
}, { slow: true } );

Test( "a few only (D399): edges that suit three of the reflections: these are drawn with them, where the tool's own suit they stay", () =>
{
   const L = Lattice();
   const source = { id: "S1", x: N/2, y: N/2, rCore: 0, lattices: [ L ], ghosts: [], halo: null };
   const result = { sources: [ source ], lattices: [ L ], located: { skyModels: [] } };
   // all as the tool draws them, but three, which have the donut of the others' scenes
   const odd = [ [ 1, 0 ], [ 0, 1 ], [ -1, 1 ] ];
   const without = {};
   for ( const o of odd )
      without[o.join( "," )] = { amount: 0 };
   const img = Layer( result, Q.MLRNewAdjust( { reflections: { S1: without } } ) );
   for ( const [ m, n ] of odd )
      Ring( img, m, n, TRUE, 0, 0, 1 );
   const light = Float32Array.from( img );
   let s = 5;
   for ( let q = 0; q < img.length; ++q )
   {
      s = (s*1103515245 + 12345) % 2147483648;
      img[q] += 0.01 + 0.0006*Math.sqrt( 12 )*(s/2147483648 - 0.5);
   }
   const adjust = Q.MLRNewAdjust( {} );
   const maps = Q.MLRBuildMaps( [ img ], N, N, FACTOR );
   const found = Q.MLRFitEdges( maps, result, adjust, PLAIN );
   assert.ok( found.found && found.tests.after < found.tests.before && found.tests.sure >= 3, found.reason + " " + found.tests.sure );
   // (a gain that may be chance is not enough)
   const doubted = Q.MLRFitEdges( maps, result, adjust, Object.assign( {}, PLAIN, { sure: 1.1*found.tests.sure } ) );
   assert.ok( !doubted.found && /do not clearly come off better/.test( doubted.reason ), doubted.reason );
   for ( const o of odd )
      assert.ok( found.stack.orders.includes( o.join( "," ) ) && found.rows.find( q => q.order === o.join( "," ) ).gain > 100, o.join( "," ) );
   assert.ok( 2*found.stack.orders.length < found.rows.length, "most stay as they are: " + found.stack.orders.join( " " ) );
   assert.equal( Array.from( found.stack.orders ).sort().join( " " ), Array.from( found.rows ).filter( q => q.ticked ).map( q => q.order ).sort().join( " " ) );
   const scene = { light, result };
   const after = Left( scene, Q.MLRApplyStack( adjust, found, result ) );
   const before = Left( scene, adjust );
   assert.ok( after < 0.95*before, "left: " + before + " -> " + after );
}, { slow: true } );

Test( "applied (D306): what Analyse had set on those reflections is dropped but the vanes, what was set by hand stays and is said", () =>
{
   const found = OneFound();
   const by = { amount: "suggested", slope: "suggested", nudge: "suggested", edges: "suggested", vane: "suggested" };
   const adjust = Q.MLRNewAdjust( { reflections: { S1: {
      "1,0": { amount: 1.2, slope: 0.3, slopeAngle: 10, nudge: [ 1, 2 ], edge: 0.01, vane: 1.5, by },
      "0,1": { amount: 1.1, edge: 0.02, by: { amount: "hand", edges: "hand" } } } } } );
   const a = Q.MLRApplyStack( adjust, found, One().result );
   assert.deepEqual( JSON.parse( JSON.stringify( a.reflections.S1["1,0"] ) ), { vane: 1.5, by: { vane: "suggested" } } );
   assert.ok( a.reflections.S1["0,1"].amount === 1.1 && a.reflections.S1["0,1"].edge === 0.02, "by hand" );
   const again = Q.MLRFitEdges( One().maps, One().result, Q.MLRNewAdjust( { reflections: { S1: { "0,1": { edge: 0.001 } } } } ), PLAIN );
   assert.equal( again.byHand, 1 );
   assert.ok( Q.MLRStackText( again ).endsWith( "1 of them also has values you set by hand, which stay on top: Reset shows such a reflection without them." ),
              Q.MLRStackText( again ) );
}, { slow: true } );

Test( "the brightness measured again (D306; Refit amplitudes): the fitted light stays, the reflections without it follow", () =>
{
   const found = OneFound();
   assert.deepEqual( Object.keys( found.stack.edges.amounts ).sort(), [ "1,0", "1,1", "2,0", "2,1", "2,2" ] );
   const f = JSON.parse( Q.MLRAdjustToJSON( Q.MLRApplyStack( Q.MLRNewAdjust( {} ), found, One().result ) ) );
   f.stacks.S1.orders = [ "1,0" ];
   const adjust = Q.MLRNewAdjust( f );
   const L = Lattice( { perChannel: [ { channel: 0, accepted: true, amplitudes: Float64Array.from( AMPLITUDES, a => 1.25*a ) } ] } );
   const a = Layer( One().result, adjust );
   const b = Layer( { sources: One().result.sources, lattices: [ L ] }, adjust );
   const At = ( u, v ) => Math.round( N/2 + v )*N + Math.round( N/2 + u );
   const d = K*S/Math.sqrt( 1 - S*S );
   const c = Math.cos( PHI );
   const s = Math.sin( PHI );
   const fitted = At( d*c - 0.8*R*s, d*s + 0.8*R*c );
   const other = At( -d*s - 0.8*R*c, d*c - 0.8*R*s );
   assert.ok( a[fitted] > 0.001 && Math.abs( b[fitted]/a[fitted] - 1 ) < 1e-5, "fitted: " + b[fitted]/a[fitted] );
   Near( b[other]/a[other], 1.25, 1e-5, "the other" );
}, { slow: true } );

Test( "a copy without stars that lacks some of the pattern's light (D457): told by a ring that lost it, not by the star's glow nor by one reflection alone; said in the text", () =>
{
   const scene = Scene( { glow: 0.2, seed: 31 } );
   // the copy: the image without the star's glow, and without these shares of the reflections' light, more on the star's side
   const Copy = shares =>
   {
      const taken = new Float32Array( N*N );
      for ( const o of Object.keys( shares ) )
      {
         const [ m, n ] = o.split( "," ).map( Number );
         Ring( taken, m, n, Object.assign( {}, TRUE, { fall: 1.4 } ), 0, 0, shares[o] );
      }
      return Q.MLRBuildMaps( [ Float32Array.from( scene.light, ( v, q ) => v + scene.noise[q] - taken[q] ) ], N, N, FACTOR, { meanOnly: true } );
   };
   const Took = ( copy, adjust ) => Q.MLREdgesStarsTook( scene.maps, scene.result, adjust || Q.MLRNewAdjust( {} ), null, 0, copy );
   const whole = Took( Copy( {} ) );
   assert.ok( whole !== null && !whole.lost && Math.abs( whole.share ) < 0.03, "the glow alone: " + JSON.stringify( whole ) );
   const lost = Took( Copy( { "1,0": 0.4, "0,1": 0.3, "-1,0": 0.35, "0,-1": 0.25, "1,1": 0.1 } ) );
   assert.ok( lost.lost && lost.ring === "1,0", JSON.stringify( lost ) );
   // a lower bound of the third that was taken: its brightest cells count as a star's
   assert.ok( lost.share > 0.12 && lost.share < 0.33, "share " + lost.share );
   const one = Took( Copy( { "1,0": 0.3 } ) );
   assert.ok( !one.lost, "one alone: " + JSON.stringify( one ) );
   assert.equal( Took( Copy( {} ), Q.MLRNewAdjust( { latticeAmount: 0 } ) ), null, "nothing drawn, nothing to hold it against" );
   const found = { edges: true, found: false, reason: "The edges as they are drawn now fit as well.", took: lost };
   assert.ok( Q.MLRStackText( found ).endsWith( "fit as well. The star removal tool had also taken about " + (100*lost.share).toFixed( 0 ) +
              " % or more of the light of the reflections near the star, so they were measured on the image itself." ), Q.MLRStackText( found ) );
   assert.ok( Q.MLRStackText( Object.assign( {}, found, { took: whole } ) ).endsWith( "fit as well." ) );
   console.log( "      taken: " + [ whole, lost, one ].map( q => (100*q.share).toFixed( 1 ) + " +- " + (100*q.error).toFixed( 1 ) + " %" ).join( ", " ) );
}, { slow: true } );

Test( "the texts (D306): what was fitted, the report's line, the stale rows, and the hint of a log still there after a fit of single donuts", () =>
{
   const found = OneFound();
   const text = Q.MLRStackText( found );
   assert.ok( /^Edges fitted: the outer edge at 10[678] %, the hole's at 5[123] % of the pattern's radius\. \d+ of \d+ measured reflections come off better/.test( text ), text );
   const a = Q.MLRApplyStack( Q.MLRNewAdjust( {} ), found, One().result );
   const line = Q.MLRAdjustStackLines( a )[0];
   assert.ok( /^S1 reflections: edges fitted, the outer edge at 10\d\.\d %, the hole's at 5\d\.\d % of the radius; drawn so: \(/.test( line ), line );
   const analysis = { rows: [ { sourceId: "S1", key: "1,0", stale: false }, { sourceId: "S1", key: "0,1", stale: false } ] };
   const f = JSON.parse( Q.MLRAdjustToJSON( a ) );
   f.stacks.S1.edges.orders["1,0"][0] += 1;
   assert.equal( Q.MLRAnalysisMarkStale( analysis, a, Q.MLRNewAdjust( f ) ), 1, "one reflection's edges changed" );
   assert.ok( analysis.rows[0].stale && !analysis.rows[1].stale );
   const log = { mixed: true, groups: [ { turn: 0, share: 0.4 }, { turn: 180, share: 0.6 } ] };
   assert.ok( Q.MLRStackHint( log, One().result, a, [] ).length > 0, "not searched for stacked ones yet" );
   assert.equal( Q.MLRStackHint( log, One().result, a, [ "S1" ] ), "" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// Fringes, the shared profile, the reflection in the middle (D310 to D312)
// ----------------------------------------------------------------------------

Test( "the edge with fringes (D310): Fresnel's curve, its mean over a box, 1 deep inside, the ramp's place under a wide box", () =>
{
   for ( const x of [ -2, -1, 0, 0.6, 1.22, 1.87, 2.34, 3, 5 ] )
      Near( Q.MLRFringeEdge( 10*x, 0.05, 10 ), FRESNEL( x ), 0.002, "at " + x );
   for ( const d of [ -12, 0, 9, 25 ] )
   {
      let s = 0;
      for ( let k = 0; k < 400; ++k )
         s += FRESNEL( (d + 24*((k + 0.5)/400 - 0.5))/10 )/400;
      Near( Q.MLRFringeEdge( d, 24, 10 ), s, 0.002, "a box of 24 px at " + d );
   }
   assert.equal( Q.MLRFringeEdge( 1000, 5, 10 ), 1 );
   assert.ok( Q.MLRFringeEdge( -300, 5, 10 ) < 1e-3 );
} );

Test( "fringes and profile in the adjust (D310, D311): kept through JSON, drawn; without them the layer is bit-identical; a bad value is an error, named", () =>
{
   const With = more => Adjust( { edges: Object.assign( {}, ENTRY.edges, more ) } );
   const a = With( { fringe: 0.04, radial: [ 1.2, 1, 0.8 ] } );
   const e = JSON.parse( Q.MLRAdjustToJSON( Q.MLRNewAdjust( JSON.parse( Q.MLRAdjustToJSON( a ) ) ) ) ).stacks.S1.edges;
   assert.equal( e.fringe, 0.04 );
   assert.deepEqual( e.radial, [ 1.2, 1, 0.8 ] );
   const one = { sources: [], lattices: [ Lattice() ] };
   const plain = Layer( one, Adjust() );
   assert.deepEqual( Layer( one, With( { fringe: 0 } ) ), plain );
   const At = ( layer, rho ) =>
   {
      const d = K*S/Math.sqrt( 1 - S*S );
      const c = Math.cos( PHI );
      const s = Math.sin( PHI );
      const v = rho*1.06*R;
      return layer[Math.round( N/2 - 1 + d*s + v*c )*N + Math.round( N/2 + 2 + d*c - v*s )];
   };
   const flat = Layer( one, With( { radial: [ 1, 1 ] } ) );
   Near( At( flat, 0.8 )/At( plain, 0.8 ), 1, 1e-6, "a profile of 1" );
   const r = Layer( one, With( { radial: [ 1.2, 1, 0.8 ] } ) );
   Near( At( r, 0.93 )/At( plain, 0.93 ), 1.2 - 0.4*(0.93 - 0.5/1.06)/(1 - 0.5/1.06), 0.02, "the profile's value" );
   const f = Layer( one, With( { fringe: 0.04 } ) );
   assert.ok( At( f, 1.03 ) > 0 && At( plain, 1.03 ) === 0, "light beyond the edge" );
   assert.ok( At( f, 0.95 )/At( plain, 0.95 ) > 1.04, "the first fringe" );
   assert.throws( () => With( { fringe: 0.5 } ), /fringe/ );
   assert.throws( () => With( { radial: [ 1, 9 ] } ), /radial/ );
} );

const DONUT = { at: [ N/2 - 9, N/2 + 4 ], R: 61, outer: [ 1, 0.01 ], hole: [ 0.45, 0.01, 0, 0 ], fringe: 0.05,
                light: [ 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0 ], amounts: [ 0.002 ] };

Test( "D311: the rings-only template of the interior stage, marked radial, is not taken for a profile", () =>
{
   const tpl = { rho0: 0, step: 0.5, count: 3, harmonics: 1, coef: Float64Array.from( [ 1, 0, 0, 1.2, 0, 0, 0.8, 0, 0 ] ), mirror: false };
   for ( const rho of [ 0, 0.3, 0.7, 1 ] )
   {
      const plain = Q.MLRInteriorValue( tpl, rho, 1, 0 );
      assert.equal( Q.MLRInteriorValue( Object.assign( { radial: true }, tpl ), rho, 1, 0 ), plain );
      assert.equal( Q.MLRInteriorValue( Object.assign( { profile: { from: 0, step: 1, v: [ 2, 2 ] } }, tpl ), rho, 1, 0 ), 2*plain );
   }
} );

Test( "the reflection in the middle in the adjust (D312): kept through JSON, drawn in the ghost's place though it was not taken; its box leaves it; a bad value is an error, named", () =>
{
   const img = new Float32Array( N*N );
   const ghost = Object.assign( Middle( img, { R: 61, x: -9, y: 4, hole: 0.45, fringe: 0.05, amplitude: 0.002 } ), { ownZero: true } );
   const result = { sources: [ { id: "S1", x: N/2, y: N/2, rCore: 0, lattices: [ Lattice() ], ghosts: [ ghost ], halo: null } ], lattices: [ Lattice() ] };
   const With = ( donut, more ) => Adjust( { edges: Object.assign( {}, ENTRY.edges, { ghosts: { G59: donut } } ) }, more );
   const Ghosts = adjust => Q.MLRRenderGhostLayer( Q.MLRRemovalPlan( result.lattices, N, N, 1, { sources: result.sources, adjust } ), Q.MLRNewTile( 0, 0, N, N, 1 ) );
   const Empty = layer => layer === null || layer[0].every( v => v === 0 );
   assert.equal( Q.MLRAdjustGhostKey( ghost ), "G59" );
   assert.ok( Empty( Ghosts( Adjust() ) ), "not taken without the fit" );
   const a = Q.MLRNewAdjust( JSON.parse( Q.MLRAdjustToJSON( With( DONUT ) ) ) );
   assert.deepEqual( JSON.parse( JSON.stringify( a.stacks.S1.edges.ghosts.G59 ) ), DONUT );
   const g = Ghosts( a )[0];
   let sum = 0;
   let all = 0;
   for ( let q = 0; q < g.length; ++q )
   {
      sum += (g[q] - img[q])*(g[q] - img[q]);
      all += img[q]*img[q];
   }
   assert.ok( Math.sqrt( sum/all ) < 0.08, "the donut drawn: " + Math.sqrt( sum/all ) );
   assert.ok( Empty( Ghosts( With( DONUT, { centre: { S1: 0 } } ) ) ), "its box unticked" );
   const moved = Ghosts( With( DONUT, { reflections: { S1: { G59: { amount: 0.5 } } } } ) )[0];
   const q = Math.round( N/2 + 4 )*N + Math.round( N/2 - 9 + 0.8*61 );
   Near( moved[q]/g[q], 0.5, 1e-6, "its own amount" );
   for ( const [ bad, what ] of [ [ { R: 0 }, /R =/ ], [ { amounts: [ -1 ] }, /amounts/ ], [ { light: [ 1 ] }, /light/ ], [ { hole: [ 2, 0, 0, 0 ] }, /hole/ ],
                                  [ { vanes: { x: 0, y: 0, width: 0.03, depth: 0.4, blur: 0 } }, /angles/ ] ] )
      assert.throws( () => With( Object.assign( {}, DONUT, bad ) ), what );
   assert.throws( () => Adjust( { edges: Object.assign( {}, ENTRY.edges, { ghosts: { S1: DONUT } } ) } ), /not a centre reflection/ );
} );

// the fringes as wide as K and S say, less a tenth: sqrt( S K/2 ) = 11.4 px
const FRINGED = { fringe: 0.118, bump: 0.35 };
const MIDDLE = { R: 63, x: -7, y: 5, hole: 0.5, fringe: 0.139, amplitude: 0.0035 };
const Fringed = () => Kept( "fringed", () => Scene( { donut: FRINGED, middle: MIDDLE, glow: 0.05, seed: 7 } ) );

Test( "found with fringes and a profile (D310, D311): the edges, the fringes' scale and the bright ring come right, and less is left than without", () =>
{
   const scene = Fringed();
   const Fit = options => Q.MLRFitEdges( scene.maps, scene.result, Q.MLRNewAdjust( {} ), Object.assign( { centre: false, binning: 1 }, options ) );
   const found = Fit( {} );
   assert.ok( found.found, found.reason );
   const s = found.stack;
   // (where an edge lies and how wide its fringes are go together: less is
   // left with the edge 0.013 too far in than with it 0.003, before D436)
   Near( s.outer[0], TRUE.outer, 0.015, "the outer edge" );
   Near( s.hole[0], TRUE.hole, 0.02, "the hole's edge" );
   Near( s.edges.fringe, FRINGED.fringe, 0.02, "the fringes' scale" );
   const v = s.edges.radial;
   const top = v.indexOf( Math.max( ...v.slice( 3, -3 ) ) )/(v.length - 1);
   Near( top, 0.7, 0.1, "the bright ring's place" );
   const plain = Fit( PLAIN );
   const Of = f => { let e = 0; const layer = Layer( scene.result, Q.MLRApplyStack( Q.MLRNewAdjust( {} ), f, scene.result ) );
                     for ( let q = 0; q < layer.length; ++q )
                        if ( Math.hypot( q % N - N/2, Math.floor( q/N ) - N/2 ) > 1.6*R )
                           e += (scene.light[q] - layer[q])*(scene.light[q] - layer[q]);
                     return Math.sqrt( e ); };
   const after = Of( found );
   const before = Of( plain );
   console.log( "      left: " + (after/before).toFixed( 2 ) + " of what the fit without them leaves" );
   assert.ok( after < 0.7*before, "left: " + before + " -> " + after );
}, { slow: true } );

Test( "found on finer cells (D405): the shape fitted on joined cells goes on on the maps' own, and less is left", () =>
{
   const scene = Scene( { donut: Object.assign( {}, FRINGED, { fringe: 0.06 } ), seed: 7 } );
   // (cells of 6 px of a radius of 87: as those of 32 px of a radius of 460)
   const log = [];
   const Fit = options => Q.MLRFitEdges( scene.maps, scene.result, Q.MLRNewAdjust( {} ), Object.assign( { centre: false, binning: 1, cells: 14, log: t => log.push( t ) }, options ) );
   const fine = Fit( {} );
   assert.ok( fine.found, fine.reason );
   assert.ok( /cells of 6 px/.test( log[0] ) && log.some( t => /^on cells of 2 px/.test( t ) ), log[0] );
   log.length = 0;
   const joined = Fit( { cellsFine: 0 } );
   assert.ok( !log.some( t => /^on cells of 2 px/.test( t ) ) );
   const Of = f => Left( scene, Q.MLRApplyStack( Q.MLRNewAdjust( {} ), f, scene.result ) );
   console.log( "      left: " + (1e6*Of( joined )).toFixed( 0 ) + " e-6 on the joined cells, " + (1e6*Of( fine )).toFixed( 0 ) + " on the finer" );
   assert.ok( Of( fine ) < 0.9*Of( joined ), "left" );
}, { slow: true } );

Test( "the reflection around the star (D319): found with the pattern's edges, from the image itself; without the image it is not looked for; none where there is none", () =>
{
   // the edges' fringes narrow beside the donuts, as at full size: sqrt( S K/(2 x 12) ) = 3.3 px
   const Donuts = middle => Scene( { donut: { fringe: 0.03 }, middle, glow: 0.03, seed: 11 } );
   const scene = Donuts( { R: 63, x: -1, y: 1, hole: 0.5, fringe: 0.036, amplitude: 0.0035 } );
   const Fit = ( scene, more ) => Q.MLRFitEdges( scene.maps, scene.result, Q.MLRNewAdjust( {} ),
                                                 Object.assign( { binning: 12, images: { data: [ scene.image ], width: N, height: N } }, more || {} ) );
   const found = Fit( scene );
   assert.ok( found.found, found.reason );
   assert.ok( found.centre !== null && found.centre.rows.length === 1, JSON.stringify( found.centre ) );
   const d = found.stack.edges.ghosts[found.centre.rows[0].key];
   Near( d.R, 63, 1.5, "its radius" );
   Near( d.at[0], N/2 - 1, 1.5, "its place, x" );
   Near( d.at[1], N/2 + 1, 1.5, "its place, y" );
   // its edges are sharper here than a master's, which reads some 10 % bright (MLRStarGhosts.test.js has them soft)
   Near( d.amounts[0]/0.0035, 1, 0.15, "its light" );
   assert.ok( /One reflection was found around the star itself, 6[234] px/.test( Q.MLRStackText( found ) ), Q.MLRStackText( found ) );
   const adjust = Q.MLRApplyStack( Q.MLRNewAdjust( {} ), found, scene.result );
   assert.equal( Q.MLRAdjustGhosts( scene.result.sources[0], adjust ).length, 1, "in the detection's place" );
   assert.ok( Left( scene, adjust ) < Left( scene, Q.MLRNewAdjust( {} ) ) );
   assert.equal( Fit( scene, { images: null } ).centre, null );
   const none = Fit( Donuts( undefined ) );
   assert.ok( none.found && none.centre.rows.length === 0 && none.stack.edges.ghosts === undefined && none.stack.edges.around === undefined, JSON.stringify( none.centre ) );
}, { slow: true } );

Test( "the reflection around the star (D355): looked for about the middle of the pattern as the edges have it, not as the detection had it", () =>
{
   // the detection's middle 6 px off (0.07 of a reflection's radius), as over nebula: farther than a reflection may lie from its place
   const off = { x: 4.5, y: -4 };
   const scene = Scene( { donut: { fringe: 0.03 }, middle: { R: 63, x: -1, y: 1, hole: 0.5, fringe: 0.036, amplitude: 0.0035 }, glow: 0.03, seed: 11 } );
   const L = scene.result.lattices[0];
   const star = Q.MLRStarMoved( L.star, L.K, off.x, off.y );
   L.star = Object.assign( {}, L.star, { a0: star.a0, b0: star.b0 } );
   L.patternCentre = { x: L.patternCentre.x + off.x, y: L.patternCentre.y + off.y };
   const found = Q.MLRFitEdges( scene.maps, scene.result, Q.MLRNewAdjust( {} ), { binning: 12, images: { data: [ scene.image ], width: N, height: N } } );
   assert.ok( found.found, found.reason );
   const o = found.stack.edges.orders;
   Near( (o["1,0"][0] + o["-1,0"][0])/2, -off.x, 1.5, "the pattern put right, x" );
   Near( (o["1,0"][1] + o["-1,0"][1])/2, -off.y, 1.5, "the pattern put right, y" );
   assert.ok( found.centre !== null && found.centre.rows.length === 1, JSON.stringify( found.centre ) );
   const d = found.stack.edges.ghosts[found.centre.rows[0].key];
   Near( d.R, 63, 1.5, "its radius" );
   Near( d.at[0], N/2 - 1, 1.5, "its place, x" );
   Near( d.at[1], N/2 + 1, 1.5, "its place, y" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// Hole size (D309)
// ----------------------------------------------------------------------------

// ----------------------------------------------------------------------------
// The hole and the vanes nobody gave (D316, D317; design 7.48)
// ----------------------------------------------------------------------------

const VANED = { x: 0.05, y: 0, width: 0.02, depth: 0.5, blur: 0, measured: true, angles: [ 40, 130 ] };
const INNER = ORDERS.filter( o => Math.max( Math.abs( o[0] ), Math.abs( o[1] ) ) === 1 );

Test( "vanes' angles in the adjust (D316): kept through JSON; drawn where the lattice has none or found one line, in the hole Fit edges found (D317); by hand and a profile's win; the vane controls act; a bad value is an error, named", () =>
{
   const text = Q.MLRAdjustToJSON( Adjust( { vanes: VANED } ) );
   assert.equal( Q.MLRAdjustToJSON( Q.MLRAdjustFromJSON( text ) ), text, "round trip" );
   assert.deepEqual( JSON.parse( text ).stacks.S1.vanes, VANED );
   for ( const angles of [ [], [ 1, 2, 3 ], [ "40" ], [ NaN ], 40 ] )
      assert.throws( () => Adjust( { vanes: Object.assign( {}, VANED, { angles } ) } ), /vanes\.angles must be one or two angles/, JSON.stringify( angles ) );
   const stackOf = a => Q.MLRStackOrder( a.stacks.S1, "1,0" );
   const Drawn = ( lattice, more ) => { const a = Adjust( { vanes: VANED }, more ); return Q.MLRAdjustLattice( Lattice( lattice ), a, "S1", stackOf( a ) ); };
   const Angles = L => (L.vanes === null) ? null : Array.from( L.vanes.anglesDeg );
   assert.deepEqual( Angles( Drawn( {} ) ), [ 40, 130 ], "the lattice has none" );
   assert.ok( Drawn( {} ).vanes.assumed !== true && Drawn( {} ).vanes.source === "found", "measured" );
   const Lines = ( angles, source ) => ({ vanes: { anglesDeg: angles, width: 0.025, depth: 0.5, flank: 0, mode: "model", source } });
   assert.deepEqual( Angles( Drawn( Lines( [ 131 ], "found" ) ) ), [ 40, 130 ], "one line found" );
   assert.deepEqual( Angles( Drawn( Lines( [ 20, 110 ], "profile" ) ) ), [ 20, 110 ], "a profile's" );
   assert.deepEqual( Angles( Drawn( {}, { handVanes: [ 10, 100 ] } ) ), [ 10, 100 ], "by hand" );
   assert.deepEqual( Angles( Drawn( {}, { vaneAngle: 3 } ) ), [ 43, 133 ], "Vane angle" );
   assert.equal( Drawn( {}, { vaneStrength: 0 } ).vanes, null, "strength 0" );
   const filled = Drawn( { epsilon: 0 } );
   assert.ok( Math.abs( filled.epsilon - ENTRY.hole[0]/ENTRY.outer[0] ) < 1e-12 && filled.holeEdgeWidth > 0 && filled.align["1,0"] !== undefined, "the hole" );
   assert.deepEqual( Angles( filled ), [ 40, 130 ], "in it" );
   const other = Q.MLRStackLattice( Lattice( { epsilon: 0 } ), { copies: ENTRY.copies, hole: ENTRY.hole, outer: ENTRY.outer, orders: [ "1,0" ] } );
   assert.ok( other.epsilon === 0 && other.vanes === null, "not by an entry without fitted edges" );
   // which reflections have a vane amount, and the line under the controls
   const L = Lattice( { epsilon: 0 } );
   const result = { sources: [ { id: "S1", lattices: [ L ], ghosts: [] } ], lattices: [ L ] };
   const a = Adjust( { vanes: VANED } );
   assert.ok( Q.MLRAdjustVanesDrawn( result, a, "S1", "1,0" ) && !Q.MLRAdjustVanesDrawn( result, a, "S1", "0,1" ), "the vane amount" );
   assert.match( Q.MLRStackVaneLine( L, a ), /^Vane shadows at 40\.0\u00B0 and 130\.0\u00B0 \(found in the reflections\)/ );
   assert.deepEqual( Array.from( Q.MLRStackVaneAngles( L, Adjust( { vanes: VANED }, { vaneAngle: -5 } ) ) ), [ 35, 125 ] );
} );

Test( "found (D316, D317): donuts fitted as filled discs, no vane angles: the hole, the cross and its depth come right, and less is left than without", () =>
{
   const scene = Scene( { donut: { vanes: { angles: [ 40, 130 ], half: 0.02, depth: 0.5 } }, lattice: { epsilon: 0, maxOrder: 1 }, orders: INNER } );
   const Fit = options => Q.MLRFitEdges( scene.maps, scene.result, Q.MLRNewAdjust( {} ), Object.assign( { centre: false }, PLAIN, options ) );
   const found = Fit( { findHole: true } );
   assert.ok( found.found, found.reason );
   const s = found.stack;
   Near( s.hole[0], TRUE.hole, 0.03, "the hole's edge" );
   assert.ok( found.hole !== null && found.vanes.found === true && found.vanes.measured, "said" );
   Near( s.vanes.angles[0], 40, 0.7, "a line" );
   Near( s.vanes.angles[1], 130, 0.7, "the other" );
   assert.match( Q.MLRStackText( found ), /have a hole the detection did not see.*The vanes \([^)]*\) are drawn in every one of them, found in the reflections, crossing/ );
   const Of = f => Left( scene, Q.MLRApplyStack( Q.MLRNewAdjust( {} ), f, scene.result ) );
   const plain = Fit( { findVanes: false } );
   assert.ok( plain.hole === null && plain.vanes === null && plain.stack.hole[0] === 0, "asked for neither" );
   const holed = Fit( { findHole: true, findVanes: false } );
   assert.ok( holed.hole !== null && holed.vanes === null, "the hole alone" );
   console.log( "      left: " + [ plain, holed, found ].map( f => (1e6*Of( f )).toFixed( 0 ) ).join( ", " ) + " e-6 (neither, the hole, both); vanes " + JSON.stringify( s.vanes ) );
   assert.ok( Of( holed ) < 0.8*Of( plain ) && Of( found ) < 0.95*Of( holed ), "left" );
   // fitted again from there: the angles stay
   const again = Q.MLRFitEdges( scene.maps, scene.result, Q.MLRApplyStack( Q.MLRNewAdjust( {} ), found, scene.result ), Object.assign( { centre: false, findHole: true }, PLAIN ) );
   assert.ok( !again.found || again.stack.vanes.angles.every( ( a, k ) => Math.abs( a - s.vanes.angles[k] ) < 0.3 ), "again" );
}, { slow: true } );

Test( "found (D406): the line across the one the detection found, whatever is left of that one, which is drawn already", () =>
{
   const Vanes = angles => ({ anglesDeg: angles, width: 0.04, depth: 0.5, flank: 0, mode: "model", source: "found" });
   const left = [];
   for ( const seed of [ 31, 32 ] )
   {
      const scene = Scene( { donut: { vanes: { angles: [ 40, 130 ], half: 0.02, depth: 0.5 } }, lattice: { maxOrder: 1, vanes: Vanes( [ 40 ] ) }, orders: INNER, seed } );
      const f = Q.MLRFitEdges( scene.maps, scene.result, Q.MLRNewAdjust( {} ), Object.assign( { centre: false }, PLAIN ) );
      assert.ok( f.found && f.vanes.anglesDeg.length === 2, "seed " + seed + ": " + JSON.stringify( f.tests.vanes ) );
      Near( f.stack.vanes.angles[0], 40, 0.7, "the line it had" );
      Near( f.stack.vanes.angles[1], 130, 0.7, "the one across" );
      left.push( f.tests.vanes[0].depth );
   }
   // (a little less than nothing: for that the cross was given up)
   assert.ok( Math.min( ...left ) < 0 && left.every( v => Math.abs( v ) < 0.02 ), "left of the first: " + left.join() );
}, { slow: true } );

Test( "drawn in one wavelength (D343): fitted edges leave the lattice's band out, so the vanes stay dark across the smear; a stack without them keeps it", () =>
{
   const L = Lattice( { band: 0.06, passbandSamples: 5, vanes: { anglesDeg: [ 40, 130 ], width: 0.03, depth: 0.6, flank: 0, mode: "model", source: "profile" } } );
   const E = Object.assign( {}, ENTRY, { vanes: VANED } );
   const fitted = Q.MLRStackLattice( L, Q.MLRStackOrder( E, "1,0" ) );
   assert.ok( fitted.band === 0 && fitted.passbandSamples === 1 );
   const plain = Q.MLRStackLattice( L, { copies: [ [ -2, 0, 0.5 ], [ 2, 0, 0.5 ] ], hole: ENTRY.hole, outer: ENTRY.outer, orders: [ "1,0" ] } );
   assert.ok( plain.band === 0.06 && plain.passbandSamples === 5 );
   assert.equal( L.band, 0.06 );
} );

Test( "a profile's vanes turned (D344): measured at the angles the image shows, kept with the ones they were fitted from; another profile, vanes by hand and the angles of a right profile win", () =>
{
   const scene = Scene( { donut: { vanes: { angles: [ 40, 130 ], half: 0.03, depth: 0.6 } }, orders: INNER, lattice: { maxOrder: 1 } } );
   const Vanes = angles => ({ anglesDeg: angles, width: 0.03, depth: 0.6, flank: 0, mode: "model", source: "profile" });
   const Fit = angles =>
   {
      const L = Lattice( { maxOrder: 1, vanes: Vanes( angles ) } );
      const result = { sources: [ Object.assign( {}, scene.result.sources[0], { lattices: [ L ] } ) ], lattices: [ L ], located: scene.result.located };
      return { L, result, found: Q.MLRFitEdges( scene.maps, result, Q.MLRNewAdjust( {} ), Object.assign( { centre: false }, PLAIN ) ) };
   };
   const off = Fit( [ 38.2, 131.6 ] );
   const v = off.found.stack.vanes;
   Near( v.angles[0], 40, 0.4, "a line" );
   Near( v.angles[1], 130, 0.4, "the other" );
   assert.deepEqual( Array.from( v.given ), [ 38.2, 131.6 ] );
   assert.ok( off.found.vanes.measured && off.found.vanes.found === false && Math.abs( off.found.vanes.turned[0] - 1.8 ) < 0.4, JSON.stringify( off.found.vanes ) );
   assert.match( Q.MLRStackText( off.found ), /turned by up to 1\.\d\u00B0 to where the reflections show them/ );
   const a = Q.MLRApplyStack( Q.MLRNewAdjust( {} ), off.found, off.result );
   assert.equal( Q.MLRAdjustToJSON( Q.MLRAdjustFromJSON( Q.MLRAdjustToJSON( a ) ) ), Q.MLRAdjustToJSON( a ), "kept" );
   const Angles = ( L, adjust ) => Array.from( Q.MLRStackVaneAngles( L, adjust ), x => Number( x.toFixed( 6 ) ) );
   assert.deepEqual( Angles( off.L, a ), Array.from( v.angles, x => Number( x.toFixed( 6 ) ) ) );
   assert.deepEqual( Angles( Lattice( { maxOrder: 1, vanes: Vanes( [ 20, 110 ] ) } ), a ), [ 20, 110 ], "another profile" );
   assert.deepEqual( Angles( off.L, Q.MLRNewAdjust( Object.assign( JSON.parse( Q.MLRAdjustToJSON( a ) ), { handVanes: [ 10, 100 ] } ) ) ), [ 10, 100 ], "by hand" );
   const right = Fit( [ 40, 130 ] );
   Near( right.found.stack.vanes.angles[0], 40, 0.3, "a right one stays" );
   const depth = [ off, right ].map( f => f.found.stack.vanes.depth );
   Near( depth[0], depth[1], 0.1, "as dark as from the right angles" );
}, { slow: true } );

Test( "the shadows' profile in the adjust (D347): kept through JSON, drawn as a strip casts it with its bright sides, in place of width and depth; the vane controls and Blur act on it; a bad value is an error, named", () =>
{
   const PROFILE = [ 0.3, 0.06, 0.008 ];
   const L = Lattice( { vanes: { anglesDeg: [ 40, 130 ], width: 0.03, depth: 0.6, flank: 0, mode: "model", source: "profile" } } );
   const result = { lattices: [ L ], sources: [ { id: "S1", x: N/2, y: N/2, lattices: [ L ], ghosts: [] } ] };
   const With = ( vanes, more ) => Adjust( { hole: [ 0.5, 0.05, 0, 0 ], outer: [ 1, 0.05 ], vanes: Object.assign( {}, VANED, { x: 0, angles: undefined }, vanes ),
                                             edges: { centre: [ 0, 0 ], orders: { "1,0": [ 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0 ] } } }, more );
   const a = With( { profile: PROFILE } );
   assert.equal( Q.MLRAdjustToJSON( Q.MLRAdjustFromJSON( Q.MLRAdjustToJSON( a ) ) ), Q.MLRAdjustToJSON( a ) );
   assert.deepEqual( Array.from( a.stacks.S1.vanes.profile ), PROFILE );
   assert.throws( () => With( { profile: [ 0.3, 0.06 ] } ), /vanes\.profile/ );
   assert.throws( () => With( { profile: [ 0.3, 0.9, 0.01 ] } ), /vanes\.profile/ );
   // the share of the light at t radii across the vane at 40 degrees, 0.75 radii out
   const at = Q.MLROrderPosition( 1, 0, Q.MLRLatticeGeometry( L ), 0, 0 );
   const none = Layer( result, With( { depth: 0 } ) );
   const Share = ( layer, t ) =>
   {
      const c = Math.cos( 40*Math.PI/180 );
      const s = Math.sin( 40*Math.PI/180 );
      let sum = 0;
      let count = 0;
      for ( let r = 0.65; r < 0.85; r += 0.004 )
      {
         const q = Math.round( N/2 + at.y + R*(r*s + t*c) )*N + Math.round( N/2 + at.x + R*(r*c - t*s) );
         sum += layer[q]/none[q];
         ++count;
      }
      return sum/count;
   };
   const layer = Layer( result, a );
   for ( const t of [ 0, 0.02, 0.05, 0.065, 0.08 ] )
      // (a pixel is 0.0115 radii here)
      Near( (Share( layer, t ) + Share( layer, -t ))/2, Blurred( t, 0.3, 0.06, 0.0087 ), 0.13, "at " + t );
   assert.ok( Share( layer, 0.07 ) > 1.05, "bright beside it: " + Share( layer, 0.07 ) );
   const half = Layer( result, With( { profile: PROFILE }, { vaneStrength: 0.5 } ) );
   Near( 1 - Share( half, 0 ), 0.5*(1 - Share( layer, 0 )), 0.02, "half as dark" );
   const soft = Layer( result, With( { profile: PROFILE }, { reflections: { S1: { "1,0": { blur: 0.4 } } } } ) );
   assert.ok( Share( soft, 0 ) > Share( layer, 0 ) + 0.05, "blurred: " + Share( soft, 0 ) );
   const without = Layer( result, With( {} ) );
   assert.ok( Math.abs( Share( without, 0.07 ) - 1 ) < 0.01, "as before without a profile" );
   // the overlay marks it where it is half as dark
   const drawn = Q.MLRStackLattice( L, Q.MLRStackOrder( a.stacks.S1, "1,0" ) );
   Near( Q.MLRVaneLinesDrawn( drawn, 1, 0 ).half, 0.034, 0.01, "its half width" );
} );

Test( "found (D347): the shadows of thin strips, with their fringes, measured on the whole image; less is left than without; a call without the image keeps the fit's own", () =>
{
   const strips = { angles: [ 40, 130 ], u0: 0.35, w: 0.055 };
   const scene = Scene( { donut: { fringe: 0.03, soft: 0.03, strips }, orders: INNER, seed: 5,
                          lattice: { maxOrder: 1, vanes: { anglesDeg: [ 40, 130 ], width: 0.03, depth: 0.6, flank: 0, mode: "model", source: "profile" } } } );
   // as in the test of D319: the fringes narrow beside the donuts
   const Fit = more => Q.MLRFitEdges( scene.maps, scene.result, Q.MLRNewAdjust( {} ),
                                      Object.assign( { centre: false, binning: 12, images: { data: [ scene.image ], width: N, height: N } }, more || {} ) );
   const found = Fit();
   assert.ok( found.found, found.reason );
   const p = found.stack.vanes.profile;
   assert.ok( p !== undefined, "measured" );
   Near( p[0], 0.35, 0.08, "the strip's half width" );
   Near( p[1], 0.055, 0.008, "its fringes" );
   // (darkest beside the middle: a strip this thin lets light into its shadow)
   let least = 1;
   for ( let t = 0; t < 0.06; t += 0.002 )
      least = Math.min( least, Blurred( t, p[0], p[1], p[2] ) );
   Near( found.vanes.depth, 1 - least, 0.03, "how dark" );
   const plain = Fit( { vaneShape: false } );
   assert.equal( plain.stack.vanes.profile, undefined );
   const After = f => Left( scene, Q.MLRApplyStack( Q.MLRNewAdjust( {} ), f, scene.result ) );
   assert.ok( After( found ) < 0.9*After( plain ), After( found ) + " against " + After( plain ) );
   assert.equal( Fit( { images: null } ).stack.vanes.profile, undefined );
}, { slow: true } );

Test( "the arms' places in the adjust (D404): kept through JSON; each arm's shadow drawn beside its line, in that reflection alone, while the vanes are at the angles it was measured at; a bad value is an error, named", () =>
{
   const L = Lattice( { vanes: { anglesDeg: [ 40, 130 ], width: 0.03, depth: 0.6, flank: 0, mode: "model", source: "profile" } } );
   const ROW = [ 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0 ];
   const With = ( arms, more ) => Adjust( { hole: [ 0.5, 0.05, 0, 0 ], outer: [ 1, 0.05 ], orders: [ "1,0", "-1,0" ],
                                            vanes: Object.assign( {}, VANED, { x: 0, angles: undefined, profile: [ 0.3, 0.06, 0.008 ] }, arms ),
                                            edges: { centre: [ 0, 0 ], orders: { "1,0": ROW, "-1,0": ROW } } }, more );
   const Arms = ( list, angles ) => ({ arms: { angles: angles || [ 40, 130 ], orders: { "1,0": list } } });
   const a = With( Arms( [ 0.045, 0, 0, -0.03 ] ) );
   assert.equal( Q.MLRAdjustToJSON( Q.MLRAdjustFromJSON( Q.MLRAdjustToJSON( a ) ) ), Q.MLRAdjustToJSON( a ) );
   assert.deepEqual( Array.from( a.stacks.S1.vanes.arms.orders["1,0"] ), [ 0.045, 0, 0, -0.03 ] );
   assert.throws( () => With( Arms( [ 0.045, 0 ] ) ), /vanes\.arms\.orders\[ "1,0" \]/ );
   assert.throws( () => With( Arms( [ 0.2, 0, 0, 0 ] ) ), /vanes\.arms\.orders\[ "1,0" \]/ );
   assert.throws( () => With( { arms: { angles: [ 40, 130, 200 ], orders: {} } } ), /vanes\.arms/ );
   const Draw = ( adjust, lattice ) => Layer( { lattices: [ lattice || L ], sources: [ { id: "S1", x: N/2, y: N/2, lattices: [ lattice || L ], ghosts: [] } ] }, adjust );
   const layer = Draw( a );
   const plain = Draw( With( {} ) );
   // where the light missing across an arm has its middle, radii from the line
   const Middle = ( image, m, angle ) =>
   {
      const at = Q.MLROrderPosition( m, 0, Q.MLRLatticeGeometry( L ), 0, 0 );
      const none = s_none;
      const c = Math.cos( angle*Math.PI/180 );
      const s = Math.sin( angle*Math.PI/180 );
      let sum = 0;
      let mean = 0;
      for ( let t = -0.12; t <= 0.1201; t += 0.004 )
         for ( let r = 0.62; r < 0.9; r += 0.004 )
         {
            const q = Math.round( N/2 + at.y + R*(r*s + t*c) )*N + Math.round( N/2 + at.x + R*(r*c - t*s) );
            const d = Math.max( 0, 0.8 - image[q]/none[q] );
            sum += d;
            mean += d*t;
         }
      return mean/sum;
   };
   const s_none = Draw( With( { depth: 0 } ) );
   const line = [ 40, 220, 130, 310 ].map( g => Middle( plain, 1, g ) );
   const own = [ 40, 220, 130, 310 ].map( g => Middle( layer, 1, g ) );
   // (measured along each arm's own normal: turned round on the second arm of a line)
   [ 0.045, 0, 0, 0.03 ].forEach( ( d, k ) => Near( own[k] - line[k], d, 0.006, "arm " + k ) );
   Near( Middle( layer, -1, 40 ), Middle( plain, -1, 40 ), 1e-9, "another reflection" );
   // vanes at other angles than these were measured at: on their lines
   assert.deepEqual( Draw( With( Arms( [ 0.045, 0, 0, -0.03 ], [ 50, 140 ] ) ) ), plain, "measured at other angles" );
   assert.ok( Q.MLRAdjustStackLines( a ).join( "\n" ).includes( "each arm in its place in 1 of the reflections" ) );
} );

Test( "the arms' places (D404): believed only when each half of an arm bears out the other's: on noise none, halves that say different things none, else those that gain", () =>
{
   const o = { vaneStep: 0.005, vaneMean: 0.09, vaneArms: 0.006, vaneArmsMost: 0.03, sure: 3 };
   const table = Q.MLRVaneTable( { u0: 0.3, wF: 0.05, blur: 0.01 }, 0.003, 0, 0 );
   // At( order, arm, part ): the shadow's place (radii along the row)
   const Find = ( At, noise, seed ) =>
   {
      let s = seed;
      const U = () => ((s = (s*1103515245 + 12345) % 2147483648) + 0.5)/2147483648;
      const rows = [];
      for ( const order of [ "1,0", "0,1", "-1,0", "0,-1", "1,1", "-1,-1" ] )
         for ( let arm = 0; arm < 4; ++arm )
            for ( const part of [ 0, 1 ] )
               rows.push( { order, arm, part, side: (arm % 2 === 0) ? 1 : -1, at: 0, y: Array.from( { length: 53 }, ( unused, t ) =>
                  0.8*(Q.MLRVaneTableAt( table, Math.abs( (t - 26)*o.vaneStep - At( order, arm, part ) ) ) - 1) +
                  noise*Math.sqrt( -2*Math.log( U() ) )*Math.cos( 2*Math.PI*U() ) ) } );
      return Q.MLREdgesArms( rows, table, 4, o, () => {} );
   };
   for ( let seed = 1; seed <= 20; ++seed )
   {
      assert.equal( Find( () => 0, 0.1, seed ), null, "on their lines, noise " + seed );
      assert.equal( Find( ( order, arm, part ) => (part === 0) ? 0.008 : -0.008, 0.1, seed ), null, "halves apart, noise " + seed );
      const own = Find( ( order, arm ) => (order === "1,0" && arm < 2) ? 0.012 : 0, 0.05, seed );
      assert.ok( own !== null, "two arms beside their lines, noise " + seed );
      // (along the line's normal: the second arm's row runs the other way)
      Near( own["1,0"][0], 0.012, 0.003, "arm 0" );
      Near( own["1,0"][1], -0.012, 0.003, "arm 1" );
      for ( const order of Object.keys( own ) )
         if ( order !== "1,0" )
            own[order].forEach( v => Near( v, 0, 0.004, "another, (" + order + ")" ) );
   }
} );

Test( "found (D404): shadows of single arms beside their lines, each reflection its own; less is left than with all on the lines", () =>
{
   const strips = { angles: [ 40, 130 ], u0: 0.35, w: 0.055 };
   const ARMS = { "1,0": [ 0.014, 0, 0, -0.012 ], "-1,0": [ -0.012, 0.014, 0, 0 ], "0,1": [ 0, -0.014, 0.012, 0 ], "1,1": [ 0, 0.013, 0, 0.013 ] };
   const scene = Scene( { donut: { fringe: 0.03, soft: 0.03, strips }, orders: INNER, seed: 5,
                          odd: Object.fromEntries( Object.keys( ARMS ).map( o => [ o, { donut: { arms: ARMS[o] } } ] ) ),
                          lattice: { maxOrder: 1, vanes: { anglesDeg: [ 40, 130 ], width: 0.03, depth: 0.6, flank: 0, mode: "model", source: "profile" } } } );
   const Fit = more => Q.MLRFitEdges( scene.maps, scene.result, Q.MLRNewAdjust( {} ),
                                      Object.assign( { centre: false, binning: 12, images: { data: [ scene.image ], width: N, height: N } }, more || {} ) );
   const found = Fit();
   assert.ok( found.found, found.reason );
   const arms = found.stack.vanes.arms;
   assert.ok( arms !== undefined, "measured" );
   // where every shadow lies, from the middle of its reflection: its line through
   // the hole's middle (each fitted a little beside the true one), and the arm
   const Lies = ( x, y, own, k ) =>
   {
      const g = strips.angles[k >> 1]*Math.PI/180;
      return -x*Math.sin( g ) + y*Math.cos( g ) + own;
   };
   for ( const o of INNER.map( q => q[0] + "," + q[1] ) )
      for ( let k = 0; k < 4; ++k )
      {
         const v = found.stack.edges.orders[o];
         Near( Lies( v[2], v[3], (arms.orders[o] || [ 0, 0, 0, 0 ])[k], k ), Lies( TRUE.x, TRUE.y, (ARMS[o] || [ 0, 0, 0, 0 ])[k], k ), 0.006, "(" + o + ") arm " + k );
      }
   const lines = Fit( { vaneArms: 0 } );
   assert.equal( lines.stack.vanes.arms, undefined );
   const After = f => Left( scene, Q.MLRApplyStack( Q.MLRNewAdjust( {} ), f, scene.result ) );
   assert.ok( After( found ) < 0.95*After( lines ), After( found ) + " against " + After( lines ) );
}, { slow: true } );

Test( "not found (D316, D317): filled discs get no hole, a ring without vanes no cross; vanes by hand or of a profile are not looked for", () =>
{
   const Fit = ( scene, adjust ) => Q.MLRFitEdges( scene.maps, scene.result, Q.MLRNewAdjust( adjust || {} ), Object.assign( { centre: false, findHole: true }, PLAIN ) );
   for ( const fall of [ 0.5, 1 ] )
   {
      const f = Fit( Scene( { donut: { hole: -1, x: 0, y: 0, fall }, lattice: { epsilon: 0, maxOrder: 1 }, orders: INNER } ) );
      assert.ok( f.hole === null && f.vanes === null && (f.stack === null || f.stack.hole[0] === 0), "filled, fall " + fall );
   }
   const ring = Fit( Scene( { lattice: { maxOrder: 1 }, orders: INNER } ) );
   assert.ok( ring.found && ring.vanes === null && ring.stack.vanes === undefined, "a ring" );
   assert.ok( ring.tests.vanes.every( l => l.times < 4 ), JSON.stringify( ring.tests.vanes ) );
   const vaned = Scene( { donut: { vanes: { angles: [ 40, 130 ], half: 0.02, depth: 0.5 } }, lattice: { maxOrder: 1 }, orders: INNER } );
   const hand = Fit( vaned, { handVanes: [ 10, 100 ] } );
   assert.ok( hand.tests.vanes === undefined && hand.stack.vanes.angles === undefined && hand.vanes.anglesDeg.join() === "10,100", "by hand" );
}, { slow: true } );

Test( "the telescope from another image (D323): vanes too faint to be found alone are drawn at its angles; another telescope's hole is left out; its own is handed on", () =>
{
   const faint = Scene( { donut: { vanes: { angles: [ 40, 130 ], half: 0.02, depth: 0.3 } }, lattice: { epsilon: 0, maxOrder: 1 }, orders: INNER, seed: 5 } );
   // vaneLeast: as if too faint to be told from chance by itself
   const Fit = telescope => Q.MLRFitEdges( faint.maps, faint.result, Q.MLRNewAdjust( {} ), Object.assign( { centre: false, findHole: true, vaneLeast: 99, telescope }, PLAIN ) );
   const alone = Fit( null );
   assert.ok( alone.found && alone.hole !== null && alone.vanes === null && alone.helped === null, "alone: " + JSON.stringify( [ alone.vanes, alone.helped ] ) );
   const own = alone.telescope;
   Near( own.hole, TRUE.hole/TRUE.outer, 0.03, "handed on: the hole" );
   assert.ok( own.sigma > 0 && own.vanes === null && own.ghosts.length === 0 && own.star.x === N/2, JSON.stringify( own ) );
   const right = Object.assign( {}, own, { vanes: { angles: [ 40, 130 ], width: 0.02, depth: 0.5 } } );
   const helped = Fit( right );
   assert.ok( helped.helped !== null && helped.helped.vanes && helped.vanes !== null, JSON.stringify( helped.helped ) );
   // (D344: set to where this image shows them, once they show)
   [ 40, 130 ].forEach( ( t, k ) => Near( helped.stack.vanes.angles[k], t, 0.4, "a line" ) );
   helped.helpedBy = "Ha";
   assert.match( Q.MLRStackText( helped ), /The telescope as measured on its Ha image was used/ );
   helped.helpedBy = "";
   assert.match( Q.MLRStackText( helped ), /The telescope as measured on another of its images was used/ );
   const Of = f => Left( faint, Q.MLRApplyStack( Q.MLRNewAdjust( {} ), f, faint.result ) );
   console.log( "      left: " + (1e6*Of( alone )).toFixed( 0 ) + ", helped " + (1e6*Of( helped )).toFixed( 0 ) + " e-6; vanes " + JSON.stringify( helped.stack.vanes ) );
   assert.ok( Of( helped ) < Of( alone ), "less is left" );
   const wrong = Fit( Object.assign( {}, own, { hole: 0.3, vanes: { angles: [ 10, 100 ], width: 0.02, depth: 0.5 } } ) );
   assert.ok( wrong.found && wrong.vanes === null, "another telescope's: " + JSON.stringify( wrong.vanes ) );
   Near( wrong.stack.hole[0], alone.stack.hole[0], 0.01, "its hole" );
   // a pattern whose hole the detection measured
   const { maps, result } = One();
   const Held = telescope => Q.MLRFitEdges( maps, result, Q.MLRNewAdjust( {} ), Object.assign( { telescope }, PLAIN ) );
   const kept = Held( Object.assign( {}, own, { hole: 0.3 } ) );
   assert.ok( kept.found && kept.helped === null, "left out" );
   Near( kept.stack.hole[0], OneFound().stack.hole[0], 0.01, "not moved" );
   Near( Held( own ).stack.hole[0], TRUE.hole, 0.02, "the right one" );
}, { slow: true } );

Test( "the error of a reflection's light (D324): never under the least; more where nebula crosses it; none when nothing is drawn; said in the text", () =>
{
   const n = 4000;
   const r = { n, cells: n, planes: 1, U: new Float64Array( n ), V: new Float64Array( n ), y: new Float64Array( n ), weight: new Float64Array( n ).fill( 1 ) };
   const model = new Float64Array( n ).fill( 1 );
   for ( let t = 0; t < n; ++t )
   {
      r.U[t] = Math.cos( 2*Math.PI*(t + 0.5)/n );
      r.V[t] = Math.sin( 2*Math.PI*(t + 0.5)/n );
      r.y[t] = 1;
   }
   Near( Q.MLREdgesDoubt( r, model ), 0.07, 1e-9, "exact" );
   for ( let t = 0; t < n/8; ++t )
      r.y[t] = 3;
   const crossed = Q.MLREdgesDoubt( r, model );
   assert.ok( crossed > 0.3 && crossed < 0.6, "crossed: " + crossed );
   assert.ok( Number.isNaN( Q.MLREdgesDoubt( r, new Float64Array( n ) ) ), "nothing drawn" );
   const Text = ( list, nebula ) => Q.MLRStackDoubtText( { rows: list.map( sigma => ({ ticked: true, sigma }) ), nebula } );
   assert.equal( Text( [ 0.08, 0.12, 0.4 ], true ), " Their light is known to about \u00B112 %." );
   assert.match( Text( [ 0.3, 0.3 ], true ), /30 %: nebula lies over them\. Masters of this field through other filters would help/ );
   assert.equal( Text( [ 0.3, 0.3 ], false ), " Their light is known to about \u00B130 %." );
   assert.equal( Text( [ NaN ], true ), "" );
} );

Test( "Hole size (D309): the hole's edge moves in or out all round, the outer edge stays; on fitted edges too; held inside the ring; 0 is bit-identical", () =>
{
   const { result } = One();
   const Edges = ( layer, dx, dy ) =>
   {
      // half height on the way out along the line across the order's direction
      const z = Math.sqrt( 1 - S*S );
      const x0 = N/2 + K*S*Math.cos( PHI )/z + dx;
      const y0 = N/2 + K*S*Math.sin( PHI )/z + dy;
      const V = t =>
      {
         const x = x0 - t*Math.sin( PHI );
         const y = y0 + t*Math.cos( PHI );
         const i = Math.floor( x );
         const j = Math.floor( y );
         const fx = x - i;
         const fy = y - j;
         return (layer[j*N + i]*(1 - fx) + layer[j*N + i + 1]*fx)*(1 - fy) + (layer[(j + 1)*N + i]*(1 - fx) + layer[(j + 1)*N + i + 1]*fx)*fy;
      };
      const half = 0.5*V( 0.72*R );
      let t0 = 0.2*R;
      while ( V( t0 ) < half )
         t0 += 0.1;
      let t1 = 0.8*R;
      while ( V( t1 ) > half )
         t1 += 0.1;
      return [ t0/R, t1/R ];
   };
   const Own = v => ( { reflections: { S1: { "1,0": { holeSize: v } } } } );
   const plain = Layer( result, Q.MLRNewAdjust( {} ) );
   assert.deepEqual( Layer( result, Q.MLRNewAdjust( Own( 0 ) ) ), plain, "0" );
   const [ h0, o0 ] = Edges( plain, 0, 0 );
   for ( const v of [ 0.08, -0.08 ] )
   {
      const [ h, o ] = Edges( Layer( result, Q.MLRNewAdjust( Own( v ) ) ), 0, 0 );
      Near( h - h0, v, 0.012, "the hole's edge at " + v );
      Near( o, o0, 0.006, "the outer edge at " + v );
   }
   const flat = { edges: { centre: [ 0, 0 ], orders: { "1,0": [ 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0 ] } }, hole: [ 0.5, 0.05, 0, 0 ] };
   const [ f0, g0 ] = Edges( Layer( result, Adjust( flat ) ), 0, 0 );
   const [ f1, g1 ] = Edges( Layer( result, Adjust( flat, Own( 0.05 ) ) ), 0, 0 );
   Near( f1 - f0, 0.05, 0.012, "the hole's edge of a fitted donut" );
   Near( g1, g0, 0.006, "its outer edge" );
   // held: a tenth of the radius stays hole, a fifth stays ring
   assert.equal( Q.MLRAlignWithOwn( null, 0, 0, 0, R, 0.2, -0.15 ).hole[0], -0.1 );
   Near( Q.MLRAlignWithOwn( null, 0, 0, 0, R, 0.7, 0.15 ).hole[0], 0.1, 1e-12, "held outwards" );
   assert.equal( Q.MLRAlignWithOwn( null, 0, 0, 0, R, 0, 0.1 ).hole[0], 0, "no hole" );
} );

Test( "Hole size in the adjust (D309): by hand only, kept through JSON, copied to its class, named in the report; Analyse measures over it", () =>
{
   const a = Q.MLRAdjustSetReflection( Q.MLRNewAdjust( {} ), "S1", "1,0", { holeSize: 0.031 }, "suggested" );
   assert.deepEqual( JSON.parse( JSON.stringify( a.reflections.S1["1,0"] ) ), { holeSize: 0.031, by: { holeSize: "hand" } } );
   assert.equal( Q.MLRAdjustToJSON( Q.MLRAdjustFromJSON( Q.MLRAdjustToJSON( a ) ) ), Q.MLRAdjustToJSON( a ) );
   const e = Q.MLRAdjustReflection( a, "S1", "1,0" );
   assert.equal( Q.MLRAdjustClassFields( e, 90 ).holeSize, 0.031 );
   assert.ok( Q.MLRAdjustReflectionLines( a ).some( l => l.indexOf( "hole size +3.1 % (by hand)" ) > 0 ), Q.MLRAdjustReflectionLines( a ).join( " | " ) );
   const t = Q.MLRAdjustReflectionTerms( e );
   assert.ok( t.edges === true && t.hs === 0.031 );
   // without what Analyse measures: Hole size stays, the rest is 0
   assert.equal( Q.MLRReflEdgesByHand( t ).hs, 0.031 );
   assert.equal( Q.MLRReflEdgesByHand( Object.assign( {}, t, { hs: 0 } ) ), null );
   const rz = { kind: "disc", edges: Q.MLRReflEdgesByHand( t ), dx: 0, dy: 0 };
   const none = { rim: 0, edge: 0, soft: 0, hx: 0, hy: 0, mx: 0, my: 0 };
   assert.equal( Q.MLRReflEdgeItem( rz, none ).edges.hs, 0.031 );
   assert.equal( Q.MLRReflEdgeItem( rz, Object.assign( {}, none, { edge: 0.01 } ) ).edges.hs, 0.031 );
   assert.ok( Q.MLRAdjustWithoutEdges( a ).reflections.S1["1,0"].holeSize === 0.031 );
   // a ghost's hole
   const g = { cx: 100, cy: 100, R: 50, edgeWidth: 2, epsilon: 0.4 };
   assert.equal( Q.MLRAdjustGhostEdges( g, { rim: 0, edge: 0, soft: 0, hx: 0, hy: 0, hs: 0.05 } ).align.hole[0], 0.05 );
} );

// ----------------------------------------------------------------------------
// EOF MLREdges.test.js - Released 2026-12-25
