// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRExposures.test.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.29
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The exposures of a master (D431; design 7.92): their pixels on the image's
 * cells, their brightness, where the pattern is in each of them, the places and
 * their parts, the differences of the stacks, the edges fitted with them, and
 * what the adjust keeps of it: the light by place, and the parts.
 *
 * The scenes are drawn here by a formula of their own, not by the code under
 * test: every reflection a soft-edged ring lit from one point, which the
 * pattern's place moves the other way; a bright nebula lies over them, the same
 * in all exposures.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const Q = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRExposures.js" ) ).context;
const E = PJSRNode.Load( path.join( ROOT, "src", "core", "MLREdges.js" ) ).context;

const N = 1200;
const FACTOR = 2;
const W = N/FACTOR;
const R = 87;
const EPS = 0.45;
const K = 2000;
const S = 0.13;
const PHI = 0.1;
const AMPLITUDES = [ 0.004, 0.003, 0.0025, 0.002, 0.0015 ];
const PLAIN = { fringes: false, radial: false };

// the three places (px; their mean by share at 0), the camera's turn in the exposures there
const PLACES = [ [ -13, -2, 0.4 ], [ 10, -7, 0.35 ], [ 6.8, 13, 0.25 ] ];

const ORDERS = [];
for ( let n = -2; n <= 2; ++n )
   for ( let m = -2; m <= 2; ++m )
      if ( m !== 0 || n !== 0 )
         ORDERS.push( [ m, n ] );

const Near = ( a, b, d, what ) => assert.ok( Math.abs( a - b ) <= d, what + ": " + a + ", expected " + b + " +/- " + d );

/*
 * Gaussian noise, the same for a seed.
 */
function Noise( seed )
{
   let s = seed;
   const U = () =>
   {
      s = (s*1103515245 + 12345) % 2147483648;
      return (s + 0.5)/2147483648;
   };
   return () => Math.sqrt( -2*Math.log( U() ) )*Math.cos( 2*Math.PI*U() );
}

/*
 * The pattern with its place (dx, dy) px from the lattice's and turned about the
 * star by turn degrees (x towards y), on the cells (means of 2 x 2 pixels by their
 * middle). The light falls off from the star's side; the star stays where it is, so
 * every place has a light of its own.
 */
function Pattern( dx, dy, turn )
{
   const out = new Float32Array( W*W );
   const phi = PHI + turn*Math.PI/180;
   for ( const [ m, n ] of ORDERS )
   {
      const a = S*(m*Math.cos( phi ) - n*Math.sin( phi ));
      const b = S*(m*Math.sin( phi ) + n*Math.cos( phi ));
      const z = Math.sqrt( 1 - a*a - b*b );
      const x0 = N/2 + K*a/z;
      const y0 = N/2 + K*b/z;
      const reach = 1.4*R + 20;
      const hi = Math.max( Math.abs( m ), Math.abs( n ) );
      const lo = Math.min( Math.abs( m ), Math.abs( n ) );
      const amplitude = AMPLITUDES[(hi === 1) ? lo : 2 + lo];
      const Step = t => (t <= 0) ? 0 : ((t >= 1) ? 1 : t);
      for ( let j = Math.max( 0, Math.floor( (y0 - reach)/2 ) ); j < Math.min( W, (y0 + reach)/2 ); ++j )
         for ( let i = Math.max( 0, Math.floor( (x0 - reach)/2 ) ); i < Math.min( W, (x0 + reach)/2 ); ++i )
         {
            const x = 2*i + 0.5 - N/2 - dx;
            const y = 2*j + 0.5 - N/2 - dy;
            const h = Math.sqrt( K*K + x*x + y*y );
            const u = (x/h - a)*K/R;
            const v = (y/h - b)*K/R;
            const lit = Step( (1.03 - Math.hypot( u, v ))/0.05 + 0.5 )*Step( (Math.hypot( u - 0.05, v + 0.03 ) - 0.47)/0.05 + 0.5 );
            if ( lit > 0 )
               out[j*W + i] += amplitude*lit*1.6*Math.exp( -0.8*Math.hypot( u + a*7 + dx/R, v + b*7 + dy/R ) );
         }
   }
   return out;
}

const s_patterns = {};

function Kept( name, Make )
{
   if ( s_patterns[name] === undefined )
      s_patterns[name] = Make();
   return s_patterns[name];
}

// the sky: bands and knots as bright as the reflections, across them
const Nebula = () => Kept( "nebula", () =>
{
   const out = new Float32Array( W*W );
   for ( let j = 0; j < W; ++j )
      for ( let i = 0; i < W; ++i )
         out[j*W + i] = 0.006*Math.exp( -Math.pow( (i - 0.7*j - 60 + 25*Math.sin( j/23 ))/55, 2 ) ) + 0.004*Math.exp( -((i - 420)*(i - 420) + (j - 200)*(j - 200))/3000 ) +
                        0.0015*Math.sin( i/9 )*Math.sin( j/13 + i/40 ) + 0.005*Math.exp( -Math.pow( (Math.hypot( i - 380, j - 330 ) - 60)/7, 2 ) );
   return out;
} );

// D443: a star's glow, brighter than what lies in it
const Glow = () => Kept( "glow", () =>
{
   const out = new Float32Array( W*W );
   for ( let j = 0; j < W; ++j )
      for ( let i = 0; i < W; ++i )
      {
         const r = Math.hypot( 2*i + 0.5 - N/2, 2*j + 0.5 - N/2 );
         out[j*W + i] = 0.05*Math.exp( -r/30 ) + 0.004*Math.exp( -r/90 );
      }
   return out;
} );

/*
 * The donuts around the star itself at place k, the pattern's being (dx, dy) from the
 * lattice's: [ { x, y (px from the star), R, move (of the pattern's), light (at the hole),
 * fall (how much less at the rim, of it), at: how strong at each place } ].
 */
function Donuts( list, k, dx, dy )
{
   const out = new Float32Array( W*W );
   const Step = t => (t <= 0) ? 0 : ((t >= 1) ? 1 : t);
   for ( const d of list )
      for ( let j = 0; j < W; ++j )
         for ( let i = 0; i < W; ++i )
         {
            const x = 2*i + 0.5 - N/2 - d.x - d.move*dx;
            const y = 2*j + 0.5 - N/2 - d.y - d.move*dy;
            const r = Math.hypot( x, y )/d.R;
            if ( r < 1.1 )
               out[j*W + i] += d.light*d.at[k]*Step( (1 - r)/0.05 + 0.5 )*Step( (Math.hypot( x/d.R - 0.03, y/d.R + 0.02 ) - EPS)/0.05 + 0.5 )*(1 - d.fall*Math.max( 0, r - EPS )/(1 - EPS));
         }
   return out;
}

const DONUTS = [ { x: -4, y: 3, R: 86, move: 1, light: 0.004, fall: 0.8, at: [ 1.2, 1, 0.7 ] },
                 { x: 3, y: -2, R: 65, move: 0.75, light: 0.005, fall: 0.6, at: [ 1.1, 1, 0.85 ] } ];

function Lattice()
{
   return { id: "L1", K, s: S, discRadius: R, epsilon: EPS, holeEdgeWidth: -1, phi: PHI, maxOrder: 2, gradient: -0.35,
            edgeWidth: 12, star: { x: N/2, y: N/2, rCore: 0 }, patternCentre: { x: N/2, y: N/2 }, accepted: true,
            sourceId: "S1", vanes: null, perChannel: [ { channel: 0, accepted: true, amplitudes: Float64Array.from( AMPLITUDES ) } ] };
}

/*
 * A master and its exposures: places ([ [ x, y, share, [ [ dx, dy, turn ] of the exposures
 * there, in turns ] ] ]), count (exposures in all). Every exposure has a brightness, a
 * gradient and a noise of its own; the master is their mean by weight.
 */
function Scene( places, count )
{
   const nebula = Nebula();
   const light = new Float64Array( W*W );
   const exposures = [];
   const Gauss = Noise( 7 );
   const angle = places.reduce( ( s, p ) => s + p[2]*p[3].reduce( ( t, q ) => t + q[2], 0 )/p[3].length, 0 );
   places.forEach( ( p, k ) =>
   {
      const n = Math.round( count*p[2] );
      for ( let e = 0; e < n; ++e )
      {
         const q = p[3][e % p[3].length];
         const turn = q[2] - angle;
         const pattern = Kept( [ p[0] + q[0], p[1] + q[1], turn.toFixed( 4 ) ].join( "/" ), () => Pattern( p[0] + q[0], p[1] + q[1], turn ) );
         const cells = new Float32Array( W*W );
         const scale = 1 + 0.3*Math.sin( 5*exposures.length );
         const slope = 0.002*Math.cos( 3*exposures.length );
         for ( let c = 0; c < cells.length; ++c )
            cells[c] = scale*(0.02 + nebula[c] + pattern[c] + 0.0009*Gauss()) + slope*((c % W)/W - 0.5);
         exposures.push( { cells, turn: (k === 2) ? 0 : 180, rotation: -q[2], weight: 1, time: 1000000*exposures.length, at: k } );
         for ( let c = 0; c < light.length; ++c )
            light[c] += pattern[c];
      }
   } );
   const img = new Float32Array( N*N );
   for ( let q = 0; q < light.length; ++q )
      light[q] /= exposures.length;
   for ( let q = 0; q < img.length; ++q )
   {
      const c = (Math.floor( q/N ) >> 1)*W + ((q % N) >> 1);
      img[q] = 0.02 + nebula[c] + light[c] + 0.0003*Gauss();
   }
   const L = Lattice();
   const maps = Q.MLRBuildMaps( [ img ], N, N, FACTOR );
   return { light, exposures, maps, master: maps.mean[0],
            result: { sources: [ { id: "S1", x: N/2, y: N/2, rCore: 0, lattices: [ L ], ghosts: [], halo: null } ], lattices: [ L ], located: { skyModels: [] } } };
}

const Copy = list => list.map( e => Object.assign( {}, e, { cells: Float32Array.from( e.cells ) } ) );
const Still = p => p.concat( [ [ [ 0, 0, 0 ] ] ] );
const Three = () => Kept( "three", () => Scene( PLACES.map( Still ), 40 ) );
const ThreeFound = () => Kept( "threeFound", () => Q.MLRFindExposures( Three().maps, Three().result, Q.MLRNewAdjust( {} ), "S1", Copy( Three().exposures ), Three().master, {} ) );

/*
 * What a correction leaves of a scene's light on the cells: the RMS over what is lit.
 */
function Left( scene, adjust )
{
   const plan = Q.MLRRemovalPlan( scene.result.lattices, N, N, 1, { sources: scene.result.sources, adjust } );
   const layer = Q.MLRRenderLatticeLayer( plan, Q.MLRNewTile( 0, 0, W, W, FACTOR ) )[0];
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

// ----------------------------------------------------------------------------
// One exposure
// ----------------------------------------------------------------------------

Test( "an exposure on the image's cells (D431): turned, shifted and scaled as its matrix says; nothing where it does not reach; a registered one as it lies", () =>
{
   const w = 300;
   const h = 200;
   const f = 4;
   const F = ( x, y ) => 0.3 + 0.001*x + 0.002*y + 0.05*Math.sin( x/40 )*Math.cos( y/30 );
   // from the image's coordinates to the exposure's: half a turn and a little more, off its middle
   const t = 180.8*Math.PI/180;
   const M = [ Math.cos( t ), -Math.sin( t ), 292, Math.sin( t ), Math.cos( t ), 205, 0, 0, 1 ];
   const V = Q.MLRExposureInverse( M );
   const data = new Float32Array( w*h );
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x )
         data[y*w + x] = F( V[0]*x + V[1]*y + V[2], V[3]*x + V[4]*y + V[5] );
   const cells = Q.MLRExposureSplat( data, w, h, M, w, h, f );
   assert.equal( cells.length, 75*50 );
   let most = 0;
   let none = 0;
   for ( let j = 0; j < 50; ++j )
      for ( let i = 0; i < 75; ++i )
      {
         const v = cells[j*75 + i];
         if ( v !== v )
            ++none;
         else
            most = Math.max( most, Math.abs( v - F( f*i + 1.5, f*j + 1.5 ) ) );
      }
   assert.ok( most < 0.004, "off by " + most );
   assert.ok( none > 75 && none < 0.1*cells.length, none + " cells without" );
   assert.ok( cells[0] !== cells[0] || cells[cells.length - 1] !== cells[cells.length - 1], "one corner lies outside" );
   // registered: 0 is nothing
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < 10; ++x )
         data[y*w + x] = 0;
   const same = Q.MLRExposureSplat( data, w, h, null, w, h, f );
   assert.ok( same[0] !== same[0] && same[1] !== same[1] && same[2] === same[2] );
   Near( same[60], data.slice( 0, 4*w ).filter( ( v, q ) => Math.floor( (q % w)/4 ) === 60 ).reduce( ( s, v ) => s + v, 0 )/16, 1e-6, "a cell's mean" );
   assert.ok( Q.MLRExposureSplat( data, w, h, [ 0, 0, 0, 0, 0, 0, 0, 0, 1 ], w, h, f ).every( v => v !== v ), "no such matrix" );
} );

Test( "an exposure's brightness made the image's (D431): its scale, its gradient and its noise; another field's is known", () =>
{
   const w = 240;
   const h = 180;
   const Gauss = Noise( 3 );
   const master = new Float32Array( w*h );
   const cells = new Float32Array( w*h );
   const other = new Float32Array( w*h );
   for ( let j = 0; j < h; ++j )
      for ( let i = 0; i < w; ++i )
      {
         const q = j*w + i;
         const u = 2*(i + 0.5)/w - 1;
         const v = 2*(j + 0.5)/h - 1;
         master[q] = 0.1 + 0.05*Math.exp( -((i - 90)*(i - 90) + (j - 70)*(j - 70))/900 ) + 0.02*Math.sin( i/17 )*Math.sin( j/11 );
         cells[q] = 0.6*master[q] + 0.02 + 0.03*u - 0.02*u*v + 0.01*v*v*v + 0.001*Gauss();
         other[q] = 0.1 + 0.05*Math.exp( -((i - 190)*(i - 190) + (j - 140)*(j - 140))/500 ) + 0.02*Math.sin( i/7 + 1 )*Math.sin( j/19 ) + 0.001*Gauss();
      }
   for ( let j = 100; j < 104; ++j )
      for ( let i = 100; i < 104; ++i )
         cells[j*w + i] = 0.9;
   cells[5] = NaN;
   const m = Q.MLRExposureMatch( cells, master, w, h );
   assert.ok( m.ok );
   Near( m.scale, 0.6, 0.01, "its scale" );
   Near( m.noise, 0.001/0.6, 0.0002, "its noise" );
   assert.ok( m.alike > 0.95, "alike " + m.alike );
   assert.ok( cells[5] !== cells[5], "what it has not stays so" );
   let s = 0;
   for ( let q = 0; q < cells.length; ++q )
      if ( cells[q] === cells[q] && cells[q] < 1 )
         s += (cells[q] - master[q])*(cells[q] - master[q])/cells.length;
   assert.ok( Math.sqrt( s ) < 0.0022, "off the image by " + Math.sqrt( s ) );
   assert.ok( !(Q.MLRExposureMatch( other, master, w, h ).alike > 0.5), "another field" );
   assert.equal( Q.MLRExposureMatch( new Float32Array( w*h ).fill( NaN ), master, w, h ).ok, false );
} );

// ----------------------------------------------------------------------------
// The places, their parts and the differences
// ----------------------------------------------------------------------------

Test( "the differences of stacks (D431): as many as there are places but one, no sky in them, the same noise, independent of each other", () =>
{
   for ( const shares of [ [ 0.6, 0.4 ], [ 0.5, 0.3, 0.2 ] ] )
   {
      const rows = Q.MLRExposuresContrasts( shares );
      assert.equal( rows.length, shares.length - 1 );
      rows.forEach( ( a, i ) =>
      {
         Near( a.reduce( ( s, v ) => s + v, 0 ), 0, 1e-12, "the sky" );
         rows.forEach( ( b, j ) => Near( a.reduce( ( s, v, k ) => s + v*b[k]/shares[k], 0 ), (i === j) ? 1 : 0, 1e-12, i + " and " + j ) );
      } );
   }
} );

Test( "the places (D431): by where the pattern is, whatever the camera's side when they lie together; few exposures apart are left out; three at most", () =>
{
   const o = Q.MLR_EXPOSURES_OPTIONS;
   const At = list => list.flatMap( ( [ x, y, n, turn ] ) => Array.from( { length: n }, ( q, k ) => ( { x: x + Math.sin( k ), y: y + Math.cos( 2*k ), turn } ) ) );
   const Groups = list =>
   {
      const all = At( list );
      return Q.MLRExposuresGroups( all.map( e => ( { turn: e.turn, weight: 1 } ) ), all.map( e => [ e.x, e.y ] ), 400, o );
   };
   const three = Groups( [ [ -50, 0, 30, 180 ], [ 40, -20, 25, 180 ], [ 30, 40, 20, 0 ], [ 200, 200, 2, 0 ] ] );
   assert.deepEqual( Array.from( three, g => g.list.length ), [ 30, 25, 20 ] );
   Near( three.reduce( ( s, g ) => s + g.share, 0 ), 1, 1e-9, "the shares" );
   Near( three.reduce( ( s, g ) => s + g.share*g.x, 0 ), 0, 1e-9, "their middle" );
   Near( three[1].x - three[0].x, 90, 1, "their distance" );
   assert.deepEqual( Array.from( three, g => g.turn ), [ 180, 180, 0 ] );
   const one = Groups( [ [ 3, 0, 20, 180 ], [ -3, 0, 20, 0 ] ] );
   assert.equal( one.length, 1 );
   assert.equal( one[0].turn, null, "both sides" );
   assert.equal( Groups( [ [ -90, 0, 20, 0 ], [ 0, 0, 20, 0 ], [ 90, 0, 20, 0 ], [ 0, 90, 10, 0 ], [ 0, 130, 10, 0 ] ] ).length, 3 );
} );

Test( "the parts of a place (D431): exposures that lie together and are turned alike; one where nothing moves; their middle is the place's", () =>
{
   const o = Q.MLR_EXPOSURES_OPTIONS;
   const Parts = ( list, reach ) => Q.MLRExposuresParts( list.map( () => ( { weight: 1 } ) ), list.map( q => [ q[0], q[1] ] ), list.map( q => q[2] ), list.map( ( q, k ) => k ), reach, 400, o );
   const Many = ( n, q ) => Array.from( { length: n }, ( v, k ) => [ q[0] + Math.sin( 3*k ), q[1] + Math.cos( 5*k ), q[2] ] );
   assert.equal( Parts( Many( 20, [ 5, 5, 0.1 ] ), 1100 ).length, 1 );
   const two = Parts( Many( 30, [ 0, 0, 0.7 ] ).concat( Many( 10, [ 0, 0, -0.5 ] ) ), 1100 );
   assert.equal( two.length, 2 );
   Near( two[0][2], 0.7, 1e-9, "the turn" );
   Near( two[0][3], 0.75, 1e-9, "the share" );
   assert.equal( Parts( Many( 30, [ 0, 0, 0.7 ] ).concat( Many( 10, [ 0, 0, -0.5 ] ) ), 100 ).length, 1, "so near the star a turn does not show" );
   const drift = Parts( Array.from( { length: 60 }, ( q, k ) => [ 0.2*k, 1.5*k, 0 ] ), 1100 );
   assert.equal( drift.length, o.parts, "no more than so many" );
   Near( drift.reduce( ( s, p ) => s + p[3]*p[1], 0 ), 0, 1e-9, "the middle" );
   Near( drift.reduce( ( s, p ) => s + p[3], 0 ), 1, 1e-9, "the shares" );
} );

Test( "found in the exposures (D431): where the pattern is in each, under a nebula as bright as it is; the differences hold the reflections alone", () =>
{
   const scene = Three();
   const x = ThreeFound();
   assert.ok( x.found, x.reason );
   assert.equal( x.used, 40 );
   assert.equal( x.refused, 0 );
   assert.deepEqual( Array.from( x.groups, g => g.count ), [ 16, 14, 10 ] );
   x.places.forEach( ( p, k ) =>
   {
      Near( p[0], PLACES[k][0], 1.5, "place " + k + ", x" );
      Near( p[1], PLACES[k][1], 1.5, "place " + k + ", y" );
      Near( p[2], PLACES[k][2], 1e-6, "place " + k + ", share" );
      assert.equal( x.parts[k].length, 1, "it does not move there" );
   } );
   // each difference against the patterns of its places
   for ( const p of x.planes )
   {
      let left = 0;
      let all = 0;
      let count = 0;
      const lit = PLACES.map( q => Kept( "lit " + q, () => Pattern( q[0], q[1], 0 ) ) );
      for ( let q = 0; q < p.data.length; ++q )
         if ( x.usable[q] )
         {
            const is = p.shares.reduce( ( s, v, k ) => s + v*lit[k][q], 0 );
            all += is*is;
            left += (p.data[q] - is)*(p.data[q] - is);
            ++count;
         }
      // the noise of 40 exposures together, and nothing else
      Near( Math.sqrt( left/count )/(0.0009/Math.sqrt( 40 )), 1, 0.15, "what is left of a difference, in units of its noise" );
      assert.ok( all > 2*left, "which is less than the reflections: " + left/all );
   }
   assert.match( Q.MLRExposuresText( x ), /^The 40 exposures were read: the pattern lies at 3 places in them, up to 2[3-7] px apart \(16, 14 and 10 exposures\)\.$/ );
}, { slow: true } );

Test( "found where the camera was turned between nights (D431): the turn is allowed for, the places have parts", () =>
{
   const scene = Scene( [ [ -12, -4, 0.5, [ [ 0, 3, 1.2 ], [ 0, -3, -0.8 ] ] ], [ 12, 4, 0.5, [ [ 0, 0, 0 ] ] ] ], 36 );
   const x = Q.MLRFindExposures( scene.maps, scene.result, Q.MLRNewAdjust( {} ), "S1", scene.exposures, scene.master, {} );
   assert.ok( x.found, x.reason );
   assert.equal( x.places.length, 2 );
   const k = (x.places[0][0] < 0) ? 0 : 1;
   Near( x.places[k][0], -12, 1.5, "x" );
   Near( x.places[k][1], -4, 1.5, "y" );
   assert.ok( x.each.turns.every( ( t, i ) => Math.abs( t - (scene.exposures[i].rotation*-1 - 0.1) ) < 1e-9 ), "the pattern turns the other way than the camera" );
   assert.equal( x.parts[1 - k].length, 1 );
   const parts = Array.from( x.parts[k] ).sort( ( a, b ) => a[2] - b[2] );
   assert.equal( parts.length, 2, JSON.stringify( parts ) );
   Near( parts[1][2] - parts[0][2], 2, 1e-6, "the turn between them" );
   Near( parts[1][1] - parts[0][1], 6, 2, "and the shift" );
   Near( parts[0][3], 0.5, 1e-6, "their shares" );
}, { slow: true } );

Test( "not found (D431): too few exposures; another image's; the pattern at one place in all of them, which is said", () =>
{
   const scene = Three();
   const Find = list => Q.MLRFindExposures( scene.maps, scene.result, Q.MLRNewAdjust( {} ), "S1", Copy( list ), scene.master, {} );
   assert.match( Find( scene.exposures.slice( 0, 5 ) ).reason, /only 5 exposures; 8 are needed/ );
   const strange = Copy( scene.exposures.slice( 0, 12 ) );
   for ( let k = 0; k < 6; ++k )
      strange[k].cells.reverse();
   assert.match( Find( strange ).reason, /6 of the 12 exposures do not lie as the image does/ );
   const one = Scene( [ Still( [ 0, 0, 1 ] ) ], 12 );
   const x = Q.MLRFindExposures( one.maps, one.result, Q.MLRNewAdjust( {} ), "S1", one.exposures, one.master, {} );
   assert.equal( x.found, false );
   assert.equal( x.single, true );
   assert.match( Q.MLRExposuresText( x ), /at the same place in all 12 exposures/ );
}, { slow: true } );

// ----------------------------------------------------------------------------
// The edges with them
// ----------------------------------------------------------------------------

Test( "fitted with the exposures (D431): under a bright nebula less is left than from the image alone; the light by place", () =>
{
   const scene = Three();
   const none = Q.MLRNewAdjust( {} );
   const Fit = ( adjust, exposures ) => E.MLRFitEdges( scene.maps, scene.result, adjust, Object.assign( { key: "S1", exposures }, PLAIN ) );
   const found = Fit( none, ThreeFound() );
   assert.ok( found.found, found.reason );
   const s = found.stack;
   assert.equal( s.copies.length, 3 );
   assert.equal( s.edges.centres.length, 3 );
   assert.equal( s.edges.orders["1,0"].length, 4 + 3*22 );
   for ( const p of PLACES )
      assert.ok( s.copies.some( c => Math.hypot( c[0] - p[0], c[1] - p[1] ) < 1.5 && Math.abs( c[2] - p[2] ) < 0.03 ), JSON.stringify( s.copies ) );
   // without them, at the same places
   const start = Q.MLRNewAdjust( { stacks: { S1: { copies: PLACES.map( p => p.slice() ), hole: [ EPS, 0.08, 0, 0 ], outer: [ 1.01, 0.08 ], orders: ORDERS.map( o => o.join( "," ) ) } } } );
   const alone = Fit( start, null );
   const before = Left( scene, none );
   const after = Left( scene, Q.MLRApplyStack( none, found, scene.result ) );
   const other = Left( scene, alone.found ? Q.MLRApplyStack( start, alone, scene.result ) : start );
   console.log( "      left (RMS): " + [ before, other, after ].map( v => (1e6*v).toFixed( 0 ) + "e-6" ).join( ", " ) + " (as detected, from the image alone, with the exposures)" );
   assert.ok( after < before/4 && after < 0.6*other, "left: " + before + " -> " + after + ", alone " + other );
}, { slow: true } );

// ----------------------------------------------------------------------------
// The reflections around the star itself (D443)
// ----------------------------------------------------------------------------

const Rms = ( a, Lit ) =>
{
   let sum = 0;
   let count = 0;
   for ( let q = 0; q < a.length; ++q )
      if ( Lit( q ) )
      {
         sum += a[q]*a[q];
         ++count;
      }
   return Math.sqrt( sum/count );
};

/*
 * A star with donuts around it at the three places, under its glow and the nebula, with
 * no other reflections: { image: [ per channel ], around (the donuts' light in it, cells),
 * placed (MLREdgesAround()'s pupil.placed: two differences of the places' stacks, whose
 * glow is not the same), result }. channels: how bright the donuts are in each; only the
 * first has the nebula.
 */
function StarScene( donuts, channels )
{
   const Gauss = Noise( 11 );
   const glow = Glow();
   const nebula = Nebula();
   const at = PLACES.map( ( p, k ) => Donuts( donuts, k, p[0], p[1] ) );
   const around = Float64Array.from( glow, ( v, q ) => PLACES.reduce( ( s, p, k ) => s + p[2]*at[k][q], 0 ) );
   const image = channels.map( ( times, channel ) =>
   {
      const img = new Float32Array( N*N );
      for ( let q = 0; q < img.length; ++q )
      {
         const c = (Math.floor( q/N ) >> 1)*W + ((q % N) >> 1);
         img[q] = 0.02 + ((channel === 0) ? nebula[c] : 0) + glow[c] + times*around[c] + 0.0003*Gauss();
      }
      return img;
   } );
   const L = Lattice();
   L.perChannel = channels.map( ( v, channel ) => ( { channel, accepted: true, amplitudes: new Float64Array( AMPLITUDES.length ) } ) );
   const placed = { list: [ [ 0.7, -0.7, 0 ], [ 0.4, 0.4, -0.8 ] ].map( ( shares, p ) => ( { shares, E: Float64Array.from( glow, ( v, q ) =>
                       shares.reduce( ( s, w, k ) => s + w*at[k][q], 0 ) + (0.05 - 0.02*p)*v + 0.0003*Gauss() ) } ) ),
                    usable: new Uint8Array( W*W ).fill( 1 ), width: W, height: W, factor: FACTOR, edge: 0.05, holeEdge: 0.05, copies: PLACES };
   return { image, around, placed, result: { sources: [ { id: "S1", x: N/2, y: N/2, rCore: 0, lattices: [ L ], ghosts: [], halo: null } ], lattices: [ L ] } };
}

const PUPIL = { radius: R, toward: [ 0, 0 ], hole: EPS, holeAt: [ 0, 0 ], fringe: 4, angles: [], vanes: null };

Test( "around the star (D443): from the exposures their sizes, places, falling light and strength by place, and how bright they are in another channel; much less is left than from the image alone", () =>
{
   const scene = StarScene( DONUTS, [ 1, 0.5 ] );
   const none = Q.MLRNewAdjust( {} );
   const lines = [];
   const Around = more => E.MLREdgesAround( { data: scene.image, width: N, height: N }, scene.result, none, 0, { x: N/2, y: N/2 }, Object.assign( { copies: null, seeds: [] }, PUPIL, more ), [], t => lines.push( t ) );
   // what a correction with these leaves, in each channel, outside the star's middle
   const Lit = q => scene.around[q] > 0 && Math.hypot( 2*(q % W) + 0.5 - N/2, 2*Math.floor( q/W ) + 0.5 - N/2 ) > 0.3*R;
   const Rest = found =>
   {
      const adjust = Q.MLRNewAdjust( { stacks: { S1: Entry( { "1,0": [ 2, -1, 0, 0 ].concat( LIGHT ) }, { ghosts: found.ghosts, around: found.around } ) } } );
      const plan = Q.MLRRemovalPlan( scene.result.lattices, N, N, 2, { sources: scene.result.sources, adjust } );
      return Q.MLRRenderGhostLayer( plan, Q.MLRNewTile( 0, 0, W, W, FACTOR ) ).map( ( G, c ) => Rms( scene.around.map( ( v, q ) => [ 1, 0.5 ][c]*v - G[q] ), Lit ) );
   };
   const found = Around( { placed: scene.placed } );
   const ghosts = Object.values( found.ghosts || {} );
   assert.equal( ghosts.length, 2, lines.join( "\n" ) );
   assert.equal( found.rows.map( r => r.places ).join(), "3,3" );
   for ( const d of DONUTS )
   {
      const g = ghosts.reduce( ( a, b ) => (Math.abs( b.R - d.R ) < Math.abs( a.R - d.R )) ? b : a );
      Near( g.R/d.R, 1, 0.03, "size" );
      Near( g.at[0] - N/2, d.x, 2, "x" );
      Near( g.at[1] - N/2, d.y, 2, "y" );
      Near( g.hole[0], EPS, (d.move === 1) ? 0.04 : 0.1, "hole" );   // (the small one's edge is in the star's glow)
      Near( g.amounts[1]/g.amounts[0], 0.5, 0.25, "the other channel" );
      assert.equal( g.own === true, d.move === 1 );
      assert.ok( g.light[7] < 0.6*g.light[0], "the light falls: " + g.light.join( " " ) );
      // where each place's donut lies and how strong it is there
      const sum = PLACES.reduce( ( s, p, k ) => s + p[2]*d.at[k], 0 );
      PLACES.forEach( ( p, k ) =>
      {
         const c = g.copies[k];
         assert.ok( Math.hypot( c[0]*g.R - d.move*p[0], c[1]*g.R - d.move*p[1] ) < 2.5, "place " + k + ": " + JSON.stringify( g.copies ) );
         Near( c[2], p[2]*d.at[k]/sum, 0.05, "strength at place " + k );
      } );
   }
   const alone = Around( { copies: PLACES } );
   const all = Rms( scene.around, Lit );
   const left = [ all, (alone === null || alone.ghosts === null) ? all : Rest( alone )[0] ].concat( Rest( found ) );
   console.log( "      left (RMS): " + left.map( v => (1e6*v).toFixed( 0 ) + "e-6" ).join( ", " ) + " (all of it, from the image alone, from the exposures, the other channel)" );
   assert.ok( left[2] < 0.2*all && left[2] < 0.6*left[1] && left[3] < 0.25*all, left.join( ", " ) );
}, { slow: true } );

Test( "around the star (D443): none where there is none; none told where too little of the image is there", () =>
{
   const placed = StarScene( [], [] ).placed;
   const options = Object.assign( { star: { x: N/2, y: N/2 }, edge: 0.05, holeEdge: 0.05, copies: PLACES }, PUPIL );
   assert.equal( E.MLRFitPlacedGhosts( placed, options ).length, 0 );
   assert.equal( E.MLRFitPlacedGhosts( Object.assign( placed, { usable: placed.usable.map( ( v, q ) => (q % W < W/2 - 60) ? 1 : 0 ) } ), options ), null );
}, { slow: true } );

Test( "around the star (D443): a donut's entry is one the adjust takes; its light at every place is in its shares, and its mean what was asked for", () =>
{
   const options = { star: { x: N/2, y: N/2 }, radius: R, copies: PLACES, angles: [ 45, 135 ], vanes: { width: 0.02, depth: 0.8 } };
   const d = { x: -4, y: 3, R: 65.2, hole: 0.44, hx: 0.03, hy: -0.02, holeEdge: 0.04, outerEdge: 0.03, fringe: 0.06, move: 0.75, light: [ 0.005, 0.0005, 0, 0.001, 0, 0.0002 ],
               strength: [ 1.2, 1, 0.7 ], radial: null, amount: 0.003, sigma: 0.0001, z: 30, own: false };
   const e = E.MLRPlacedGhostEntry( d, [ 0.003 ], options );
   const adjust = Q.MLRNewAdjust( { stacks: { S1: Entry( { "1,0": [ 2, -1, 0, 0 ].concat( LIGHT ) }, { ghosts: { G65: e }, around: [ 40, 120 ] } ) } } );
   assert.equal( JSON.stringify( Q.MLRAdjustFromJSON( Q.MLRAdjustToJSON( adjust ) ).stacks.S1.edges.ghosts ), JSON.stringify( adjust.stacks.S1.edges.ghosts ) );
   Near( e.copies.reduce( ( s, c ) => s + c[2], 0 ), 1, 1e-3, "shares" );
   Near( e.copies[0][2]/e.copies[2][2], (0.4*1.2)/(0.25*0.7), 0.01, "strength" );
   Near( e.copies[1][0]*e.R, 0.75*PLACES[1][0], 0.01, "moved" );
   assert.ok( e.weak === undefined && e.own === undefined && e.vanes.angles.length === 2 );
   assert.ok( E.MLRPlacedGhostEntry( Object.assign( {}, d, { z: 3, own: true } ), [ 0.003 ], options ).weak === true );
} );

// ----------------------------------------------------------------------------
// The adjust and the drawing
// ----------------------------------------------------------------------------

const LIGHT = Array.from( { length: 22 }, ( q, k ) => (k === 0) ? 1 : ((k === 11) ? 0.8 : ((k === 1 || k === 12) ? -0.3 : 0)) );

function Entry( orders, more )
{
   return { copies: [ [ -12, 0, 0.6 ], [ 18, 0, 0.4 ] ], hole: [ 0.5, 0.05, 0.05, 0 ], outer: [ 1.03, 0.05 ], orders: Object.keys( orders ),
            edges: Object.assign( { centre: [ 0, 0 ] }, more || {}, { orders } ) };
}

const Adjust = entry => Q.MLRNewAdjust( { stacks: { S1: entry } } );

function Layer( adjust, lattice )
{
   const L = Object.assign( Lattice(), lattice || {} );
   const plan = Q.MLRRemovalPlan( [ L ], N, N, 1, { sources: [ { id: "S1", x: N/2, y: N/2, rCore: 0, lattices: [ L ], ghosts: [], halo: null } ], adjust } );
   return Q.MLRRenderLatticeLayer( plan, Q.MLRNewTile( 0, 0, W, W, FACTOR ) )[0];
}

function Most( a, b )
{
   let most = 0;
   for ( let q = 0; q < a.length; ++q )
      most = Math.max( most, Math.abs( a[q] - b[q] ) );
   return most;
}

Test( "the light by place in the adjust (D431): kept through JSON; every place drawn with its own; the same light everywhere is drawn as before; a bad value is an error, named", () =>
{
   const V = [ 2, -1, 0, 0 ];
   const Two = ( a, b ) => Adjust( Entry( { "1,0": V.concat( a, b ) }, { centres: [ [ 0.1, 0 ], [ -0.1, 0 ] ] } ) );
   const half = LIGHT.map( v => 0.5*v );
   const adjust = Two( LIGHT, half );
   const text = Q.MLRAdjustToJSON( adjust );
   assert.equal( Q.MLRAdjustToJSON( Q.MLRAdjustFromJSON( text ) ), text, "round trip" );
   assert.equal( JSON.parse( text ).stacks.S1.edges.orders["1,0"].length, 48 );
   assert.deepEqual( JSON.parse( text ).stacks.S1.edges.centres, [ [ 0.1, 0 ], [ -0.1, 0 ] ] );
   // the first place's light is that of a stack lit so everywhere, the second's half of it
   const first = Layer( Two( LIGHT, LIGHT.map( () => 0 ) ) );
   const second = Layer( Two( LIGHT.map( () => 0 ), LIGHT ) );
   const both = Layer( adjust );
   const plain = Layer( Q.MLRNewAdjust( {} ) );
   const nothing = Layer( Two( LIGHT.map( () => 0 ), LIGHT.map( () => 0 ) ) );
   assert.ok( Most( both, Float64Array.from( first, ( v, q ) => v + 0.5*(second[q] - nothing[q]) ) ) < 1e-7, "each place its own light" );
   assert.ok( Most( first, plain ) > 1e-4 );
   const same = Layer( Adjust( Entry( { "1,0": V.concat( LIGHT ) } ) ) );
   const twice = Layer( Adjust( Entry( { "1,0": V.concat( LIGHT, LIGHT ) } ) ) );
   assert.ok( Most( same, twice ) < 1e-9, "the same light at both" );
   const Bad = ( orders, more, pattern ) => assert.throws( () => Adjust( Entry( orders, more ) ), pattern );
   Bad( { "1,0": V.concat( LIGHT, LIGHT, LIGHT ) }, {}, /edges\.orders/ );
   Bad( { "1,0": V.concat( LIGHT, LIGHT ) }, { centres: [ [ 0, 0 ] ] }, /centres/ );
   Bad( { "1,0": V.concat( LIGHT, LIGHT ) }, { centres: [ [ 0, 0 ], [ 9, 0 ] ] }, /centres/ );
} );

Test( "the parts in the adjust (D431): kept through JSON; each drawn where it lies, turned about the star with its vanes; one part that does not move changes nothing; a bad value is an error, named", () =>
{
   const V = [ 0, 0, 0, 0 ].concat( LIGHT );
   const orders = { "1,0": V, "2,0": V };
   const Of = parts => Entry( orders, (parts !== null) ? { parts } : {} );
   const still = [ [ [ 0, 0, 0, 1 ] ], [ [ 0, 0, 0, 1 ] ] ];
   const moved = [ [ [ 0, 5, 1, 0.5 ], [ 0, -5, -1, 0.5 ] ], [ [ 0, 0, 0, 1 ] ] ];
   const text = Q.MLRAdjustToJSON( Adjust( Of( moved ) ) );
   assert.equal( Q.MLRAdjustToJSON( Q.MLRAdjustFromJSON( text ) ), text, "round trip" );
   assert.deepEqual( JSON.parse( text ).stacks.S1.edges.parts, moved );
   assert.ok( Most( Layer( Adjust( Of( null ) ) ), Layer( Adjust( Of( still ) ) ) ) < 1e-9, "nothing moves" );
   // the first place alone is lit, with vanes; its parts against two patterns
   // that are moved and turned themselves (less all that is not these two reflections)
   const Lit = ( light, y, turn, parts ) =>
   {
      const own = [ 0, 0, 0, 0 ].concat( light, LIGHT.map( () => 0 ) );
      const entry = Entry( { "1,0": own, "2,0": own }, (parts !== null) ? { parts } : {} );
      entry.copies[0][1] = y;
      entry.vanes = { x: 0.05, y: 0, width: 0.04, depth: 0.8, blur: 0, measured: true };
      return Layer( Adjust( entry ), { phi: PHI + turn*Math.PI/180, vanes: { anglesDeg: [ 40 + turn, 130 + turn ], halfWidth: 0.02, depth: 0.8, x: 0.05, y: 0 } } );
   };
   const Alone = ( y, turn, parts ) =>
   {
      const none = Lit( LIGHT.map( () => 0 ), y, turn, parts );
      return Lit( LIGHT, y, turn, parts ).map( ( v, q ) => v - none[q] );
   };
   const both = Alone( 0, 0, moved );
   const up = Alone( 5, 1, null );
   const down = Alone( -5, -1, null );
   const mean = up.map( ( v, q ) => 0.5*(v + down[q]) );
   assert.ok( both.reduce( ( a, v ) => Math.max( a, v ), 0 ) > 5e-4 );
   assert.ok( Most( both, mean ) < 1e-6, "drawn as the two of them: " + Most( both, mean ) );
   assert.ok( Most( both, Alone( 0, 0, null ) ) > 1e-4, "and not as one" );
   const Bad = parts => assert.throws( () => Adjust( Of( parts ) ), /parts/, JSON.stringify( parts ) );
   Bad( [ [ [ 0, 0, 0, 1 ] ] ] );
   Bad( [ [ [ 0, 0, 0, 0.5 ] ], [ [ 0, 0, 0, 1 ] ] ] );
   Bad( [ [ [ 0, 0, 40, 1 ] ], [ [ 0, 0, 0, 1 ] ] ] );
   Bad( [ [], [ [ 0, 0, 0, 1 ] ] ] );
} );

Test( "the parts in the outline and the analysis's items (D431): the places are outlined, not their parts; the items' model is what is drawn", () =>
{
   const V = [ 0, 0, 0, 0 ].concat( LIGHT );
   const adjust = Adjust( Entry( { "1,0": V }, { parts: [ [ [ 0, 5, 1, 0.5 ], [ 0, -5, -1, 0.5 ] ], [ [ 0, 0, 0, 1 ] ] ] } ) );
   const L = Lattice();
   const sources = [ { id: "S1", x: N/2, y: N/2, rCore: 0, lattices: [ L ], ghosts: [], halo: null } ];
   const plan = Q.MLRRemovalPlan( [ L ], N, N, 1, { sources, adjust } );
   const own = plan.items[0].stack.own["1,0"];
   assert.equal( own.places.length, 2 );
   assert.equal( own.copies.length, 3 );
   Near( own.copies.reduce( ( s, c ) => s + c.weight, 0 ), 1, 1e-9, "their weights" );
   Near( own.copies[0].geometry.phi - own.copies[2].geometry.phi, Math.PI/180, 1e-9, "turned" );
   const rr = Q.MLRReflItems( plan, { sources, lattices: [ L ] }, adjust, 0 ).find( q => q.m === 1 && q.n === 0 );
   assert.equal( rr.centres.length, 3 );
   // turned by one degree about the star: a first-order reflection moves by 4.6 px across
   Near( rr.centres[0].y - rr.centres[1].y, 10 + 2*K*S/Math.sqrt( 1 - S*S )*Math.PI/180*Math.cos( PHI ), 0.5, "the parts' distance" );
} );
