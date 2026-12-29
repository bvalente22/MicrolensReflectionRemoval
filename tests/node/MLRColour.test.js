// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRColour.test.js - Released 2026-12-27
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.5
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The second colour of a broadband filter (D356; design 7.68): a made-up image
 * with the pattern of one colour and, around the same star, the fainter one of
 * another, its grid T times as wide.
 */

"use strict";

const path = require( "path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const Q = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRColour.js" ) ).context;

const N = 1200;
const FACTOR = 2;
const R = 87;
const EPS = 0.45;
const K = 2000;
const S = 0.13;
const PHI = 0.1;
const T = 0.83;
const PART = 0.35;
const MOVED = 4;
// (1,0), (1,1), (2,0), (2,1), (2,2)
const AMPLITUDES = [ 0.004, 0.003, 0.0025, 0.002, 0.0015 ];

const ORDERS = [];
for ( let n = -2; n <= 2; ++n )
   for ( let m = -2; m <= 2; ++m )
      if ( m !== 0 || n !== 0 )
         ORDERS.push( [ m, n ] );

const NEAR = ORDERS.filter( o => Math.max( Math.abs( o[0] ), Math.abs( o[1] ) ) === 1 ).map( o => o.join() ).sort();

function ClassOf( m, n )
{
   const a = Math.max( Math.abs( m ), Math.abs( n ) );
   const b = Math.min( Math.abs( m ), Math.abs( n ) );
   return (a === 1) ? b : 2 + b;
}

function Lattice( extra )
{
   const amplitudes = Float64Array.from( AMPLITUDES );
   return Object.assign( { id: "L1", K, s: S, discRadius: R, epsilon: EPS, holeEdgeWidth: -1, phi: PHI, maxOrder: 2, gradient: -0.35,
                           edgeWidth: 0.1*R, star: { x: N/2, y: N/2, rCore: 0 }, patternCentre: { x: N/2, y: N/2 }, accepted: true, enabled: true,
                           sourceId: "S1", vanes: null, amplitudes, sigma: new Float64Array( 5 ).fill( 1e-5 ),
                           perChannel: [ { channel: 0, accepted: true, amplitudes, sigma: new Float64Array( 5 ).fill( 1e-5 ) } ] }, extra || {} );
}

/*
 * Where order (m,n) of the grid t times as wide lies, px.
 */
function Place( m, n, t )
{
   const c = Math.cos( PHI );
   const s = Math.sin( PHI );
   const a = t*S*(m*c - n*s);
   const b = t*S*(m*s + n*c);
   const z = Math.sqrt( 1 - a*a - b*b );
   return { a, b, x: N/2 + MOVED + K*a/z, y: N/2 + K*b/z };
}

function Ring( img, m, n, t, light )
{
   const { a, b, x: x0, y: y0 } = Place( m, n, t );
   const len = Math.hypot( a, b );
   const Step = v => (v <= 0) ? 0 : ((v >= 1) ? 1 : v);
   const reach = Math.ceil( 1.4*R );
   for ( let j = Math.max( 0, Math.floor( y0 ) - reach ); j <= Math.min( N - 1, y0 + reach ); ++j )
      for ( let i = Math.max( 0, Math.floor( x0 ) - reach ); i <= Math.min( N - 1, x0 + reach ); ++i )
      {
         const x = i - N/2 - MOVED;
         const y = j - N/2;
         const h = Math.sqrt( K*K + x*x + y*y );
         const u = (x/h - a)*K/R;
         const v = (y/h - b)*K/R;
         const rho = Math.hypot( u, v );
         img[j*N + i] += light*Step( (1 - rho)/0.1 + 0.5 )*Step( (rho - EPS)/0.1 + 0.5 )*(1 - 0.35*(u*a + v*b)/len);
      }
}

/*
 * o: part (the second pattern's light, of the first one's; 0: none). All rings
 * lie MOVED px to the right of where the lattice has them.
 */
function Scene( o )
{
   let s = 1;
   const U = () =>
   {
      s = (s*1103515245 + 12345) % 2147483648;
      return (s + 0.5)/2147483648;
   };
   const light = new Float32Array( N*N );
   for ( const [ m, n ] of ORDERS )
   {
      Ring( light, m, n, 1, AMPLITUDES[ClassOf( m, n )] );
      if ( o.part > 0 )
         Ring( light, m, n, T, o.part*AMPLITUDES[ClassOf( m, n )] );
   }
   const image = Float32Array.from( light, ( v, q ) =>
      0.01 + 0.004*(1 + Math.sin( (q % N)/170 )*Math.cos( Math.floor( q/N )/210 )) + v + 0.0006*Math.sqrt( -2*Math.log( U() ) )*Math.cos( 2*Math.PI*U() ) );
   const L = Lattice();
   const source = { id: "S1", x: N/2, y: N/2, rCore: 0, lattices: [ L ], ghosts: [], halo: null };
   return { light, maps: Q.MLRBuildMaps( [ image ], N, N, FACTOR ),
            result: { sources: [ source ], lattices: [ L ], located: { skyModels: [] } } };
}

const s_kept = {};

function Kept( name, Make )
{
   if ( s_kept[name] === undefined )
      s_kept[name] = Make();
   return s_kept[name];
}

const Plain = () => Q.MLRNewAdjust( {} );
const Near = ( a, b, d, what ) => assert.ok( Math.abs( a - b ) <= d, what + ": " + a + ", expected " + b + " +/- " + d );

/*
 * A scene with the pattern's edges fitted: { scene, adjust }.
 */
const Fitted = part => Kept( "fitted" + part, () =>
{
   const scene = Scene( { part } );
   const fit = Q.MLRFitEdges( scene.maps, scene.result, Plain(), { fringes: false, radial: false, centre: false } );
   assert.ok( fit.found, fit.reason );
   return { scene, adjust: Q.MLRApplyStack( Plain(), fit, scene.result ) };
} );

const Find = ( f, options ) => Q.MLRColourFind( f.scene.maps, f.scene.result, f.adjust, Object.assign( { key: "S1", fringes: false, radial: false }, options || {} ) );
const Found = () => Kept( "found", () => Find( Fitted( PART ) ) );

function Layer( result, adjust )
{
   const plan = Q.MLRRemovalPlan( result.lattices, N, N, 1, { sources: result.sources, adjust } );
   return Q.MLRRenderLatticeLayer( plan, Q.MLRNewTile( 0, 0, N, N, 1 ) )[0];
}

/*
 * What a correction leaves of the scene's light: the RMS over the second
 * pattern's eight reflections next to the star.
 */
function Left( scene, adjust )
{
   const layer = Layer( scene.result, adjust );
   let sum = 0;
   let count = 0;
   for ( const o of NEAR )
   {
      const [ m, n ] = o.split( "," ).map( Number );
      const p = Place( m, n, T );
      for ( let j = Math.ceil( p.y - R ); j <= p.y + R; ++j )
         for ( let i = Math.ceil( p.x - R ); i <= p.x + R; ++i )
            if ( Math.hypot( i - p.x, j - p.y ) <= R )
            {
               const d = scene.light[j*N + i] - layer[j*N + i];
               sum += d*d;
               ++count;
            }
   }
   return Math.sqrt( sum/count );
}

// ----------------------------------------------------------------------------
// In the adjust
// ----------------------------------------------------------------------------

const Drawn = () => Q.MLRNewAdjust( { colours: { S1: { t: T, by: "found" } }, places: { "S1#2": { "1,0": { amounts: [ 0.001 ], slope: 0 } } } } );

Test( "in the adjust: kept through JSON, written only when there is one, a change of its own; a bad value is an error, named", () =>
{
   const text = Q.MLRAdjustToJSON( Plain() );
   assert.ok( !/colours/.test( text ) );
   const a = Drawn();
   assert.deepEqual( JSON.parse( Q.MLRAdjustToJSON( a ) ).colours, { S1: { t: T, by: "found" } } );
   assert.equal( Q.MLRAdjustToJSON( Q.MLRAdjustFromJSON( Q.MLRAdjustToJSON( a ) ) ), Q.MLRAdjustToJSON( a ) );
   assert.ok( !Q.MLRAdjustIsDefault( a ) );
   const Bad = ( colours, pattern ) => assert.throws( () => Q.MLRNewAdjust( { colours } ), pattern, JSON.stringify( colours ) );
   Bad( [], /must be an object/ );
   Bad( { S1: { t: 9, by: "found" } }, /colours\.S1\.t = 9 is outside/ );
   Bad( { S1: { by: "found" } }, /colours\.S1\.t/ );
   const lines = Array.from( Q.MLRAdjustStackLines( a ) );
   assert.ok( lines.some( q => /S1 second colour of the filter: a grid 0\.830 times as wide, found/.test( q ) ), lines.join( "; " ) );
   assert.ok( lines.some( q => /reflections of the second colour: \(1,0\)/.test( q ) ), lines.join( "; " ) );
} );

Test( "taken off whole and put back; one reflection taken off is remembered, and forgotten when it is added again", () =>
{
   const text = Q.MLRAdjustToJSON( Plain() );
   const a = Drawn();
   const own = Q.MLRAdjustColour( a, "S1" );
   assert.ok( own.colour.t === T && own.places["1,0"].amounts[0] === 0.001 && own.stack === null );
   assert.equal( Q.MLRAdjustColour( Plain(), "S1" ), null );
   const none = Q.MLRAdjustTakeColour( a, "S1", null );
   assert.equal( Q.MLRAdjustToJSON( none ), text );
   assert.equal( Q.MLRAdjustToJSON( Q.MLRAdjustTakeColour( none, "S1", own ) ), Q.MLRAdjustToJSON( a ) );
   const less = Q.MLRAdjustSetPlace( a, "S1#2", "1,0", null );
   assert.deepEqual( Array.from( less.colours.S1.off ), [ "1,0" ] );
   const back = Q.MLRAdjustSetPlace( less, "S1#2", "1,0", { amounts: [ 0.001 ] } );
   assert.ok( back.colours.S1.off === undefined || back.colours.S1.off.length === 0 );
} );

Test( "drawn: one ring at t times the angle, the size and the hole the pattern's; the pattern itself as before; nothing without its places", () =>
{
   const L = Lattice();
   const result = { sources: [ { id: "S1", x: N/2, y: N/2, rCore: 0, lattices: [ L ], ghosts: [], halo: null } ], lattices: [ L ] };
   const plain = Layer( result, Plain() );
   const two = Layer( result, Drawn() );
   const p = Place( 1, 0, T );
   p.x -= MOVED;
   let inside = 0;
   for ( let q = 0; q < plain.length; ++q )
   {
      const d = Math.hypot( q % N - p.x, Math.floor( q/N ) - p.y );
      if ( d > 1.3*R )
         assert.equal( two[q], plain[q] );
      else if ( d > 0.65*R && d < 0.8*R )
         inside = Math.max( inside, two[q] - plain[q] );
      else if ( d < 0.25*R )
         Near( two[q], plain[q], 1e-7, "the hole" );
   }
   Near( inside, 0.001, 0.0002, "its light" );
   const bare = Layer( result, Q.MLRNewAdjust( { colours: { S1: { t: T, by: "found" } } } ) );
   assert.ok( bare.every( ( v, q ) => v === plain[q] ) );
   assert.equal( Q.MLRWithColours( [ L ], Drawn() )[1], Q.MLRWithColours( [ L ], Drawn() )[1], "made once" );
} );

// ----------------------------------------------------------------------------
// A click
// ----------------------------------------------------------------------------

Test( "the pattern's vanes for the second grid (D404): all but the places of single arms, which are each reflection's own; the pattern's stay", () =>
{
   const vanes = { x: 0, y: 0, width: 0.03, depth: 0.5, blur: 0, measured: true, angles: [ 40, 130 ], profile: [ 0.3, 0.05, 0.01 ] };
   const first = Object.assign( {}, vanes, { arms: { angles: [ 40, 130 ], orders: { "1,0": [ 0.01, 0, 0, 0 ] } } } );
   assert.equal( JSON.stringify( Q.MLRColourVanes( first ) ), JSON.stringify( vanes ) );
   assert.ok( first.arms !== undefined );
} );

Test( "a click: the t that has a place there; none on the pattern itself or far from every place", () =>
{
   const L = Lattice();
   const result = { sources: [ { id: "S1", x: N/2, y: N/2, rCore: 0, lattices: [ L ], ghosts: [], halo: null } ], lattices: [ L ] };
   const item = Q.MLRRemovalPlan( result.lattices, N, N, 1, { sources: result.sources, adjust: Plain() } ).items[0];
   for ( const t of [ T, 1.2 ] )
   {
      const p = Place( -1, 0, t );
      const at = Q.MLRColourAt( item, null, p.x - MOVED + 2, p.y - 2 );
      assert.ok( at !== null && at.order === "-1,0", JSON.stringify( at ) );
      Near( at.t, t, 0.02, "t" );
   }
   const on = Place( 1, 0, 1 );
   assert.equal( Q.MLRColourAt( item, null, on.x - MOVED, on.y ), null );
   const far = Place( 0, 1, T );
   assert.equal( Q.MLRColourAt( item, null, far.x - MOVED + 100, far.y ), null );
} );

// ----------------------------------------------------------------------------
// Found by itself
// ----------------------------------------------------------------------------

Test( "found: the second grid's width, its eight reflections next to the star and their brightness; much less is left", () =>
{
   const { scene, adjust } = Fitted( PART );
   const f = Found();
   assert.ok( f.found, f.reason + " " + JSON.stringify( f.search ) );
   Near( f.t, T, 0.008, "t" );
   assert.ok( f.search.ratio >= 1.5 && f.search.rest >= 1.25 );
   assert.deepEqual( Array.from( f.orders ).sort(), NEAR );
   Near( f.part, PART, 0.07, "as bright" );
   assert.ok( f.adjust.colours.S1.by === "found" && Object.keys( f.adjust.places["S1#2"] ).length === 8 && f.adjust.stacks["S1#2"] !== undefined );
   assert.equal( JSON.stringify( f.adjust.stacks.S1 ), JSON.stringify( adjust.stacks.S1 ), "the pattern's own fit stays" );
   const before = Left( scene, adjust );
   const after = Left( scene, f.adjust );
   assert.ok( after < 0.5*before, "left " + after + " of " + before );
   assert.match( Q.MLRColourText( f ), /^A second, smaller grid of 8 fainter reflections is removed too/ );
}, { slow: true } );

Test( "found again from what it left: the same; a reflection taken off by hand stays off", () =>
{
   const f = Fitted( PART );
   const again = Q.MLRColourFind( f.scene.maps, f.scene.result, Found().adjust, { key: "S1", fringes: false, radial: false } );
   assert.equal( Q.MLRAdjustToJSON( again.adjust ), Q.MLRAdjustToJSON( Found().adjust ) );
   const less = Find( f, { off: [ "1,0" ], edges: false } );
   assert.ok( less.found && less.orders.length === 7 && less.orders.indexOf( "1,0" ) < 0 );
}, { slow: true } );

Test( "at a hand's t: refined to where the reflections are, without a search", () =>
{
   const f = Find( Fitted( PART ), { t: T*1.015, edges: false } );
   assert.ok( f.found && f.search === null && f.adjust.colours.S1.by === "hand", f.reason );
   Near( f.t, T, 0.008, "t" );
   // and without the pattern's fitted edges: drawn as the pattern is
   const { scene } = Fitted( PART );
   const bare = Q.MLRColourFind( scene.maps, scene.result, Plain(), { key: "S1", t: T*1.015 } );
   assert.ok( bare.found && bare.adjust.stacks === undefined && bare.orders.length === 8, bare.reason );
   Near( bare.t, T, 0.02, "t" );
   assert.ok( Left( scene, bare.adjust ) < Left( scene, Plain() ), "left" );
}, { slow: true } );

Test( "not found: an image without one; a filter of one wavelength; without the pattern's fitted edges; and then nothing changes", () =>
{
   const one = Fitted( 0 );
   const none = Find( one );
   assert.ok( !none.found && none.adjust === one.adjust && none.reason !== "", JSON.stringify( none.search ) );
   assert.equal( Q.MLRColourText( none ), "" );
   const two = Fitted( PART );
   const L = Lattice( { sFixed: true } );
   const line = { sources: [ Object.assign( {}, two.scene.result.sources[0], { lattices: [ L ] } ) ], lattices: [ L ], located: { skyModels: [] } };
   assert.match( Q.MLRColourFind( two.scene.maps, line, two.adjust, { key: "S1" } ).reason, /one wavelength/ );
   assert.match( Q.MLRColourFind( two.scene.maps, two.scene.result, Plain(), { key: "S1" } ).reason, /edges of the pattern are not fitted/ );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRColour.test.js - Released 2026-12-27
