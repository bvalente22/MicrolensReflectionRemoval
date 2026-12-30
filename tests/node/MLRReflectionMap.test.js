// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRReflectionMap.test.js - Released 2026-12-29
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
 * D433 (design 7.94): the map of what a reflection has of its own: its values
 * and where they count, kept in the adjust and drawn, and measured in the
 * differences between the exposures' stacks.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const E = PJSRNode.Load( path.join( ROOT, "src", "core", "MLREdges.js" ) ).context;

const N = 1200;
const FACTOR = 2;
const W = N/FACTOR;
const R = 87;
const EPS = 0.45;
const K = 2000;
const S = 0.13;
const PHI = 0.1;
const HARMONICS = 11;      // numbers per ring
const LIGHT = Array.from( { length: 22 }, ( q, k ) => (k === 0) ? 1 : ((k === 11) ? 0.8 : ((k === 1 || k === 12) ? -0.3 : 0)) );
const ANGLES = [ 40, 130 ];
const COPIES = [ [ -13, -2, 0.4 ], [ 10, -7, 0.35 ], [ 7, 13, 0.25 ] ];

const Near = ( a, b, d, what ) => assert.ok( Math.abs( a - b ) <= d, what + ": " + a + ", expected " + b + " +/- " + d );

function Lattice( more )
{
   return Object.assign( { id: "L1", K, s: S, discRadius: R, epsilon: EPS, holeEdgeWidth: -1, phi: PHI, maxOrder: 1, gradient: 0,
            edgeWidth: 4, star: { x: N/2, y: N/2, rCore: 0 }, patternCentre: { x: N/2, y: N/2 }, accepted: true,
            sourceId: "S1", vanes: { anglesDeg: ANGLES, width: 0.03, depth: 0.7, flank: 0, mode: "model", source: "profile" },
            perChannel: [ { channel: 0, accepted: true, amplitudes: Float64Array.from( [ 0.004, 0.003 ] ) } ] }, more || {} );
}

const Count = ( lines, eps ) => E.MLRMapCount( (eps !== undefined) ? eps : EPS, lines );
const Values = ( lines, Of ) => Array.from( { length: Count( lines ) }, ( q, k ) => Of( k ) );

/*
 * A stack whose reflection (1,0) alone is lit, with the map values (or null).
 */
function Entry( values, more )
{
   return Object.assign( { copies: [ [ 0, 0, 1 ] ], hole: [ EPS, 0.05, 0, 0 ], outer: [ 1, 0.05 ], orders: [ "1,0" ],
                           vanes: { x: 0, y: 0, width: 0.03, depth: 0.7, blur: 0, measured: true },
                           edges: Object.assign( { centre: [ 0, 0 ], orders: { "1,0": [ 0, 0, 0, 0 ].concat( LIGHT ) } },
                                                 (values !== null) ? { maps: { angles: ANGLES, orders: { "1,0": values } } } : {} ) }, more || {} );
}

const Adjust = entry => E.MLRNewAdjust( { stacks: { S1: entry } } );

function Layer( adjust, lattice )
{
   const L = lattice || Lattice();
   const plan = E.MLRRemovalPlan( [ L ], N, N, 1, { sources: [ { id: "S1", x: N/2, y: N/2, rCore: 0, lattices: [ L ], ghosts: [], halo: null } ], adjust } );
   return E.MLRRenderLatticeLayer( plan, E.MLRNewTile( 0, 0, W, W, FACTOR ) )[0];
}

/*
 * Where a cell lies in the reflection (1,0): { rho, t (its direction, image axes) }.
 */
function At( q )
{
   const a = S*Math.cos( PHI );
   const b = S*Math.sin( PHI );
   const x = 2*(q % W) + 0.5 - N/2;
   const y = 2*Math.floor( q/W ) + 0.5 - N/2;
   const h = Math.sqrt( K*K + x*x + y*y );
   const u = (x/h - a)*K/R;
   const v = (y/h - b)*K/R;
   return { rho: Math.hypot( u, v ), t: Math.atan2( v, u ) };
}

// ----------------------------------------------------------------------------
// The map
// ----------------------------------------------------------------------------

Test( "a map's values (D433): the rings lie close at the two edges; between two of them it is linear; round them five harmonics; nothing outside; never below no light", () =>
{
   const rings = E.MLRMapRings( EPS );
   assert.equal( rings.count, Count( 0 )/HARMONICS );
   const at = [];
   for ( const z of rings.zones )
      for ( let k = 0; k < z.n; ++k )
         at.push( z.from + k*z.step );
   at.push( 1.1 );
   assert.equal( at.length, rings.count );
   for ( let k = 1; k < at.length; ++k )
      assert.ok( at[k] > at[k - 1] && at[k] - at[k - 1] < 0.07 );
   assert.ok( at.filter( v => Math.abs( v - EPS ) < 0.081 ).length >= 8 && at.filter( v => v > 0.779 ).length === 17, at.join( " " ) );
   const col = new Int32Array( 64 );
   const val = new Float64Array( 64 );
   const map = E.MLRNewMap( EPS, [], Float64Array.from( Values( 0, k => (k % HARMONICS === 0) ? 0.01*Math.floor( k/HARMONICS ) : ((k % HARMONICS === 5) ? 0.1 : ((k % HARMONICS === 6) ? 0.2 : 0)) ) ) );
   for ( const rho of [ 0.38, 0.45, 0.6, 0.77, 0.9, 1, 1.09 ] )
      for ( const t of [ 0, 1, 2.5, -2 ] )
      {
         const n = E.MLRMapTerms( map, rho, Math.cos( t ), Math.sin( t ), col, val );
         let whole = 0;
         for ( let k = 0; k < n; ++k )
            if ( col[k] % HARMONICS === 0 )
               whole += val[k];
         Near( whole, 1, 1e-12, "the two rings' shares" );
         let k = 0;
         while ( at[k + 1] <= rho )
            ++k;
         const expected = 1 + 0.01*(k + (rho - at[k])/(at[k + 1] - at[k])) + 0.1*Math.cos( 3*t ) + 0.2*Math.sin( 3*t );
         Near( E.MLRMapFactor( map, rho, Math.cos( t ), Math.sin( t ) ), expected, 1e-9, "at " + rho + ", " + t );
      }
   assert.equal( E.MLRMapFactor( map, 0.2, 1, 0 ), 1 );
   assert.equal( E.MLRMapFactor( map, 1.2, 1, 0 ), 1 );
   assert.equal( E.MLRMapFactor( E.MLRNewMap( EPS, [], new Float64Array( Count( 0 ) ).fill( -3 ) ), 0.7, 1, 0 ), 0 );
   // a filled disc: from its middle on
   assert.equal( E.MLRMapRings( 0 ).from, 0 );
} );

Test( "a map's arms (D433): each of the four has its own; across it and along it; the line may pass beside the middle", () =>
{
   const col = new Int32Array( 64 );
   const val = new Float64Array( 64 );
   const p = 0.04;
   const map = E.MLRNewMap( EPS, [ { c: 1, s: 0, p }, { c: 0, s: 1, p: 0 } ], new Float64Array( Count( 2 ) ) );
   const first = Count( 0 );
   // the arm along +x, the one along -x, the ones along +y and -y
   const Of = ( x, y ) =>
   {
      const rho = Math.hypot( x, y );
      const n = E.MLRMapTerms( map, rho, x/rho, y/rho, col, val );
      const out = {};
      let sum = 0;
      for ( let k = 0; k < n; ++k )
         if ( col[k] >= first && val[k] > 1e-9 )
         {
            const c = col[k] - first;
            out[Math.floor( c/22 ) + "/" + (Math.floor( c/2 ) % 11) + "/" + (c % 2)] = val[k];
            sum += val[k];
         }
      return { out, sum };
   };
   const right = Of( 0.7, p );
   Near( right.sum, 1, 1e-9, "one arm" );
   assert.ok( Object.keys( right.out ).every( k => k.indexOf( "0/5/" ) === 0 ), JSON.stringify( right.out ) );
   assert.ok( Object.keys( Of( -0.7, p ).out ).every( k => k.indexOf( "1/5/" ) === 0 ) );
   assert.ok( Object.keys( Of( 0, 0.7 ).out ).every( k => k.indexOf( "2/5/" ) === 0 ) );
   assert.ok( Object.keys( Of( 0, -0.7 ).out ).every( k => k.indexOf( "3/5/" ) === 0 ) );
   assert.ok( Object.keys( Of( 0.7, p + 0.03 ).out ).every( k => k.indexOf( "0/7/" ) === 0 ), "2 points of 0.015 to its side" );
   assert.equal( Of( 0.7, p + 0.08 ).sum, 0 );
   assert.ok( Math.abs( Of( 1, p ).out["0/5/1"] - 1 ) < 0.01 && Math.abs( Of( 0.46, p ).out["0/5/0"] - 1 ) < 0.03, "along it" );
} );

// ----------------------------------------------------------------------------
// The adjust and the drawing
// ----------------------------------------------------------------------------

Test( "a map in the adjust (D433): kept through JSON; gone with its reflection; a bad value is an error, named", () =>
{
   const values = Values( 2, k => (k % 7) - 3 );
   const adjust = Adjust( Entry( values ) );
   const text = E.MLRAdjustToJSON( adjust );
   assert.equal( E.MLRAdjustToJSON( E.MLRAdjustFromJSON( text ) ), text, "round trip" );
   assert.deepEqual( JSON.parse( text ).stacks.S1.edges.maps, { angles: ANGLES, orders: { "1,0": values } } );
   assert.equal( JSON.parse( E.MLRAdjustToJSON( Adjust( Entry( null ) ) ) ).stacks.S1.edges.maps, undefined );
   const Bad = maps => assert.throws( () =>
   {
      const e = Entry( null );
      e.edges.maps = maps;
      Adjust( e );
   }, /edges\.maps/, JSON.stringify( maps ).slice( 0, 60 ) );
   Bad( { angles: ANGLES, orders: { "1,0": values.slice( 1 ) } } );
   Bad( { angles: [ 40 ], orders: { "1,0": values } } );
   Bad( { angles: ANGLES, orders: { "0,1": values } } );
   Bad( { angles: ANGLES, orders: { "1,0": values.map( v => 100*v ) } } );
   Bad( { angles: "x", orders: {} } );
} );

Test( "a map is drawn (D433): the light times it, ring by ring about the order's direction; the arms' part follows the vanes as they are drawn, and not vanes elsewhere", () =>
{
   const plain = Layer( Adjust( Entry( null ) ) );
   assert.ok( plain.reduce( ( a, v ) => Math.max( a, v ), 0 ) > 1e-3 );
   const none = Layer( Adjust( Entry( Values( 2, () => 0 ) ) ) );
   assert.deepEqual( Array.from( none ), Array.from( plain ), "nothing in it: bit for bit the same" );
   // a map of the rings alone: a mean of 10 %, 20 % along the order's direction
   const rings = Layer( Adjust( Entry( Values( 2, k => (k >= Count( 0 )) ? 0 : ((k % HARMONICS === 0) ? 10 : ((k % HARMONICS === 1) ? 20 : 0)) ) ) ) );
   let cells = 0;
   for ( let q = 0; q < plain.length; ++q )
   {
      const p = At( q );
      if ( plain[q] > 0 && p.rho > 0.4 && p.rho < 1.05 )
      {
         Near( rings[q]/plain[q], 1.1 + 0.2*Math.cos( p.t - PHI ), 1e-4, "at " + p.rho.toFixed( 3 ) );
         ++cells;
      }
   }
   assert.ok( cells > 3000, "cells " + cells );
   // the arm along +40 degrees alone, half the light more on its line
   const arm = Values( 2, k => (k >= Count( 0 ) && k < Count( 0 ) + 22) ? 50 : 0 );
   const On = ( adjust, lattice, angle ) =>
   {
      const with_ = Layer( adjust, lattice );
      const without = Layer( Adjust( Entry( null ) ), lattice );
      let on = 0;
      let off = 0;
      for ( let q = 0; q < with_.length; ++q )
      {
         const p = At( q );
         if ( !(without[q] > 0) || p.rho < 0.5 || p.rho > 0.95 )
            continue;
         const t = p.t - angle*Math.PI/180;
         if ( Math.cos( t ) > 0 && Math.abs( p.rho*Math.sin( t ) ) < 0.07 )
            on = Math.max( on, Math.abs( with_[q]/without[q] - 1.5 ) );
         else if ( !(Math.cos( t ) > 0 && Math.abs( p.rho*Math.sin( t ) ) < 0.08) )
            off = Math.max( off, Math.abs( with_[q]/without[q] - 1 ) );
      }
      return { on, off };
   };
   const here = On( Adjust( Entry( arm ) ), Lattice(), 40 );
   assert.ok( here.on < 1e-3 && here.off < 1e-3, JSON.stringify( here ) );
   const Turned = by => Lattice( { vanes: Object.assign( {}, Lattice().vanes, { anglesDeg: ANGLES.map( a => a + by ) } ) } );
   const near = On( Adjust( Entry( arm ) ), Turned( 1 ), 41 );
   assert.ok( near.on < 1e-3 && near.off < 1e-3, "turned by a degree: with them" );
   const L = Turned( 20 );
   assert.deepEqual( Array.from( Layer( Adjust( Entry( arm ) ), L ) ), Array.from( Layer( Adjust( Entry( null ) ), L ) ), "other vanes: not drawn" );
} );

Test( "a map at every place of a stack (D433): the same one, with each place's own light", () =>
{
   const V = [ 0, 0, 0, 0 ].concat( LIGHT, LIGHT.map( v => 0.5*v ) );
   const Two = values =>
   {
      const e = Entry( values, { copies: [ [ -40, 0, 0.6 ], [ 40, 0, 0.4 ] ] } );
      e.edges.orders["1,0"] = V;
      return Layer( Adjust( e ) );
   };
   const plain = Two( null );
   const more = Two( Values( 2, k => (k < Count( 0 ) && k % HARMONICS === 0) ? 10 : 0 ) );
   let most = 0;
   for ( let q = 0; q < plain.length; ++q )
      if ( plain[q] > 1e-4 && At( q ).rho < 1.5 )
         most = Math.max( most, Math.abs( more[q]/plain[q] - 1.1 ) );
   assert.ok( most < 1e-3, "" + most );
} );

Test( "the hole at every place of a stack (D435): kept through JSON; a bad value is an error, named; drawn where the place has it, the outer edge where it was", () =>
{
   const holes = [ [ 0.03, 0 ], [ -0.02, 0.01 ] ];
   const Two = h =>
   {
      const e = Entry( null, { copies: [ [ -40, 0, 0.6 ], [ 40, 0, 0.4 ] ] } );
      if ( h !== null )
         e.edges.holes = h;
      return e;
   };
   const text = E.MLRAdjustToJSON( Adjust( Two( holes ) ) );
   assert.equal( E.MLRAdjustToJSON( E.MLRAdjustFromJSON( text ) ), text, "round trip" );
   assert.deepEqual( JSON.parse( text ).stacks.S1.edges.holes, holes );
   assert.equal( JSON.parse( E.MLRAdjustToJSON( Adjust( Two( null ) ) ) ).stacks.S1.edges.holes, undefined );
   for ( const bad of [ [ [ 0, 0 ] ], [ [ 0.2, 0 ], [ 0, 0 ] ], [ [ 0 ], [ 0 ] ], "x" ] )
      assert.throws( () => Adjust( Two( bad ) ), /edges\.holes/, JSON.stringify( bad ) );
   assert.deepEqual( Array.from( Layer( Adjust( Two( [ [ 0, 0 ], [ 0, 0 ] ] ) ) ) ), Array.from( Layer( Adjust( Two( null ) ) ) ), "0 at both: the same" );
   // each place by itself, against a reflection whose own hole lies there
   const stack = Adjust( Two( holes ) ).stacks.S1;
   for ( let k = 0; k < 2; ++k )
   {
      const alone = E.MLRStackAt( stack, k );
      assert.equal( alone.edges.holes, undefined );
      const own = Entry( null, { copies: alone.copies } );
      own.edges.orders["1,0"] = [ 0, 0 ].concat( holes[k], LIGHT );
      assert.deepEqual( Array.from( Layer( Adjust( alone ) ) ), Array.from( Layer( Adjust( own ) ) ), "place " + k );
   }
   assert.ok( E.MLRStackLightDiffers( stack ) && !E.MLRStackLightDiffers( Adjust( Two( null ) ).stacks.S1 ) );
} );

// ----------------------------------------------------------------------------
// The measurement
// ----------------------------------------------------------------------------

/*
 * A place c of a reflection's record r, turned by so many radians, for
 * MLREdgesDonuts(), as MLREdgesShape() has it.
 */
function Tilted( r, c, k, turn )
{
   const x = r.motion[0]*c[0] + r.motion[1]*c[1];
   const y = r.motion[2]*c[0] + r.motion[3]*c[1];
   const m = Math.cos( turn ) - 1;
   const s = Math.sin( turn );
   return E.MLREdgesTilted( r, [ x + m*r.off[0] - s*r.off[1], y + s*r.off[0] + m*r.off[1], c[2], k, turn, x, y ] );
}

Test( "the donut that is fitted is the one that is drawn (D434): the same size, wherever the light's tilt and a turn of the camera put it", () =>
{
   // a pattern beside its star, seen far off the axis: K 1500, the reflection at 14 degrees
   const Big = more => Lattice( Object.assign( { K: 1500, s: 0.24, obliquity: true, kappa: -0.04, vanes: null, patternCentre: { x: N/2 - 30, y: N/2 + 20 } }, more ) );
   const star = E.MLRStarForPatternCentre( N/2, N/2, N/2 - 30, N/2 + 20, 1500 );
   const L = Big( {} );
   const base = E.MLREdgesBase( L, star );
   const p = E.MLROrderPosition( 1, 0, base.geometry, star.a0, star.b0 );
   const o = Object.assign( {}, E.MLR_EDGES_OPTIONS, { clip: 1e9 } );
   const random = new E.MLRRandom( 3 );
   const image = Float64Array.from( { length: W*W }, () => random.gaussian() );
   const r = E.MLREdgesReflection( { E: image, usable: new Uint8Array( W*W ).fill( 1 ), W, H: W, f: FACTOR }, { m: 1, n: 0 }, base, R, 1, o );
   Object.assign( r, { off: [ p.x, p.y ], mirror: 1, motion: E.MLRStackMotion( { lattice: L, star }, 1, 0 ), oblique: 1500 } );
   for ( const [ x, y, degrees, aside ] of [ [ 0, 0, 0 ], [ -40, 5, 0 ], [ 30, 30, 0 ], [ -20, 10, 1.2 ], [ 0, 0, -1.2 ], [ 30, 10, 0, [ 0.04, -0.03 ] ] ] )
   {
      const e = Entry( null, { copies: [ [ x, y, 1 ] ] } );
      delete e.vanes;
      e.edges.fringe = 0.05;
      e.edges.parts = [ [ [ 0, 0, degrees, 1 ] ] ];
      if ( aside !== undefined )
         e.edges.holes = [ aside ];   // D435
      const plan = E.MLRRemovalPlan( [ L ], N, N, 1, { sources: [ { id: "S1", x: N/2, y: N/2, rCore: 0, lattices: [ L ], ghosts: [], halo: null } ], adjust: Adjust( e ) } );
      const drawn = E.MLRRenderLatticeLayer( plan, E.MLRNewTile( 0, 0, W, W, FACTOR ) )[0];
      const g = { ro: 1, wo: 0.05, rh: EPS, wh: 0.05, hx: 0, hy: 0, depth: 0, half: 0, blur: 0, angles: [], centre: [ 0, 0 ], centres: null, holes: (aside !== undefined) ? [ aside ] : null, each: false, fringe: 0.05,
                  strip: null, radial: null, count: 1, places: [ Tilted( r, [ x, y, 1 ], 0, degrees*Math.PI/180 ) ] };
      const fitted = new Float64Array( r.n );
      E.MLREdgesDonuts( r, R, g, ( t, e, h, ct, st ) => { fitted[t] += e*E.MLREdgesLightAt( LIGHT, h, ct, st, 0 ); } );
      let dd = 0;
      let xx = 0;
      r.idx.forEach( ( q, t ) =>
      {
         const v = drawn[(r.tile.y0 + Math.floor( q/r.w ))*W + r.tile.x0 + q % r.w]/0.004;
         dd += (v - fitted[t])*(v - fitted[t]);
         xx += fitted[t]*fitted[t];
      } );
      const rms = Math.sqrt( dd/xx );
      console.log( "      tilt " + x + ", " + y + " px, turned by " + degrees + ((aside !== undefined) ? ", the hole aside" : "") + ": " + (100*rms).toFixed( 2 ) + " % between them" );
      assert.ok( rms < 0.02, "" + rms );
   }
} );

Test( "what is left out of a reflection's cells (D436): a star's remnant is; the brightest parts of a strong reflection are not", () =>
{
   const o = E.MLR_EDGES_OPTIONS;
   const L = Lattice();
   const base = E.MLREdgesBase( L, { x: N/2, y: N/2, a0: 0, b0: 0 } );
   // ten times the light at one side of what it is at the other
   const v = [ 0, 0, 0, 0 ].concat( LIGHT.map( ( c, k ) => (k === 1 || k === 12) ? 0.8 : c ) );
   const e = Entry( null );
   e.edges.orders["1,0"] = v;
   const result = { sources: [ { id: "S1", x: N/2, y: N/2, rCore: 0, lattices: [ L ], ghosts: [], halo: null } ], adjust: Adjust( e ) };
   const light = Layer( result.adjust );
   const item = E.MLRReflItems( E.MLRRemovalPlan( [ L ], N, N, 1, result ), result, result.adjust, 0 ).find( q => q.m === 1 && q.n === 0 );
   const p = E.MLROrderPosition( 1, 0, base.geometry, 0, 0 );
   const star = { i: Math.round( (N/2 + p.x + 0.7*R)/FACTOR ), j: Math.round( (N/2 + p.y)/FACTOR ) };
   const random = new E.MLRRandom( 7 );
   const noise = Float64Array.from( { length: W*W }, () => 0.0002*random.gaussian() );
   // so much of it is drawn by now
   const Cells = ( known, Model ) =>
   {
      const image = noise.map( ( x, q ) => x + (1 - known)*light[q] );
      for ( let j = -2; j <= 2; ++j )
         for ( let i = -2; i <= 2; ++i )
            image[(star.j + j)*W + star.i + i] += 0.02;
      const grid = { E: image, usable: new Uint8Array( W*W ).fill( 1 ), W, H: W, f: FACTOR };
      const r = E.MLREdgesReflection( grid, Object.assign( {}, item, { weight: known*item.weight } ), base, R, 0.004, o, Model );
      const at = new Set( Array.from( r.idx, q => (r.tile.y0 + Math.floor( q/r.w ))*W + r.tile.x0 + q % r.w ) );
      let left = 0;
      let bright = 0;
      const most = light.reduce( ( a, x ) => Math.max( a, x ), 0 );
      light.forEach( ( x, q ) =>
      {
         const far = Math.max( Math.abs( q % W - star.i ), Math.abs( Math.floor( q/W ) - star.j ) ) > 12;   // (the fine structure around it)
         if ( x > 0.7*most && far )
         {
            ++bright;
            left += at.has( q ) ? 0 : 1;
         }
      } );
      return { star: at.has( star.j*W + star.i ), left: left/bright, bright };
   };
   // once with a part of it drawn, and once it has been fitted (Model)
   const Fitted = r => E.MLREdgesFine( r, Float64Array.from( r.idx, q => light[(r.tile.y0 + Math.floor( q/r.w ))*W + r.tile.x0 + q % r.w]/0.004 ) );
   for ( const [ known, Model, most ] of [ [ 0.8, null, 0.05 ], [ 0.95, null, 0.002 ], [ 0.3, Fitted, 0.002 ] ] )
   {
      const c = Cells( known, Model );
      console.log( "      " + 100*known + " % of the light drawn" + ((Model !== null) ? ", all of it fitted" : "") + ": " +
                   (100*c.left).toFixed( 2 ) + " % of the " + c.bright + " brightest cells left out" );
      assert.ok( !c.star, "the star's remnant is still there" );
      assert.ok( c.left <= most, "" + c.left );
   }
} );

/*
 * The record of the reflection (1,0) as MLRFitEdges() has it: an image and two
 * differences of the stacks at COPIES, the reflection drawn with the map values
 * (null: none) in them, a sky of its own in every difference (times sky) and noise.
 */
function Record( values, sky, noise, o )
{
   const L = Lattice();
   const star = { x: N/2, y: N/2, a0: 0, b0: 0 };
   const base = E.MLREdgesBase( L, star );
   const random = new E.MLRRandom( 5 );
   const shares = [ [ 0.8, -0.8, 0 ], [ 0.5, 0.5, -1 ] ];
   const at = COPIES.map( c => Layer( Adjust( Entry( values, { copies: [ [ c[0], c[1], 1 ] ] } ) ) ) );
   const image = Float64Array.from( at[0], ( v, q ) => at.reduce( ( s, l, k ) => s + COPIES[k][2]*l[q], 0 ) + noise*random.gaussian() );
   const usable = new Uint8Array( W*W ).fill( 1 );
   const planes = [ { E: image, shares: null, noise: o.shapeNoise } ].concat( shares.map( ( w, p ) => ( {
      E: Float64Array.from( at[0], ( v, q ) => at.reduce( ( s, l, k ) => s + w[k]*l[q], 0 ) + noise*random.gaussian() +
                                               sky*Math.sin( (q % W)/11 + p )*Math.sin( Math.floor( q/W )/13 ) ),
      shares: w.map( ( v, k ) => v/COPIES[k][2] ), now: w, noise: o.exposureNoise } ) ) );
   const r = E.MLREdgesReflection( { E: image, usable, W, H: W, f: FACTOR, planes, discs: COPIES.map( () => [] ) }, { m: 1, n: 0 }, base, R, 0.004, o );
   const p = E.MLROrderPosition( 1, 0, base.geometry, 0, 0 );
   Object.assign( r, { off: [ p.x, p.y ], mirror: 1, at: [ 1, 0 ], motion: E.MLRStackMotion( { lattice: L, star }, 1, 0 ) } );
   const angles = ANGLES.map( a => a*Math.PI/180 );
   const g = { ro: 1, wo: 0.05, rh: EPS, wh: 0.05, hx: 0, hy: 0, depth: 0.7, half: 0.03, blur: 0, angles, centre: [ 0, 0 ], centres: null, holes: null, each: false, fringe: 0,
               strip: null, radial: null, count: 3, places: COPIES.map( ( c, k ) => Tilted( r, c, k, 0 ) ) };
   return { r, g, lines: angles.map( a => ( { c: Math.cos( a - PHI ), s: Math.sin( a - PHI ), p: 0 } ) ) };
}

Test( "a map is measured in the differences (D433): what the reflection has of its own is found under the noise and an uneven sky; without it, a map is no more than noise makes one", () =>
{
   const o = Object.assign( {}, E.MLR_EDGES_OPTIONS );
   const Measure = ( values, sky, noise ) =>
   {
      const q = Record( values, sky, noise, o );
      return E.MLREdgesMap( q.r, R, q.g, Float64Array.from( LIGHT ), EPS, COPIES.map( () => q.lines ), o );
   };
   // rings and the arm along 40 degrees
   const mean = k => k < Count( 0 ) && k % HARMONICS === 0;
   const truth = Values( 2, k => mean( k ) ? Math.round( 15*Math.sin( Math.floor( k/HARMONICS )/2 ) ) : ((k >= Count( 0 ) && k < Count( 0 ) + 22) ? 25 : 0) );
   const found = Measure( truth, 0.0002, 0.0002 );
   let xy = 0;
   let xx = 0;
   let yy = 0;
   const rings = E.MLRMapRings( EPS );
   const At = k => rings.zones.reduce( ( at, z ) => (k >= z.first) ? z.from + (k - z.first)*z.step : at, 0 );
   // (only where there is light can anything be found)
   const Lit = k => k >= Count( 0 ) || (At( Math.floor( k/HARMONICS ) ) > EPS && At( Math.floor( k/HARMONICS ) ) < 1);
   for ( let k = 0; k < truth.length; ++k )
      if ( Lit( k ) && (mean( k ) || truth[k] !== 0) )
      {
         xy += 0.01*truth[k]*found.values[k];
         xx += 1e-4*truth[k]*truth[k];
         yy += found.values[k]*found.values[k];
      }
   console.log( "      its likeness to the true one " + (xy/Math.sqrt( xx*yy )).toFixed( 3 ) + ", its size " + (xy/xx).toFixed( 2 ) + "; times what noise gives " + found.times.toFixed( 1 ) );
   assert.ok( xy/Math.sqrt( xx*yy ) > 0.85 && xy/xx > 0.6 && xy/xx < 1.15 );
   assert.ok( found.times > 2*o.mapLeast, "" + found.times );
   const none = Measure( null, 0.0002, 0.0002 );
   assert.ok( none.times < o.mapLeast, "nothing of its own: " + none.times );
   assert.ok( none.values.every( v => Math.abs( v ) < 0.25 ), "" + none.values.reduce( ( a, v ) => Math.max( a, Math.abs( v ) ), 0 ) );
} );

// ----------------------------------------------------------------------------
// EOF MLRReflectionMap.test.js - Released 2026-12-29
