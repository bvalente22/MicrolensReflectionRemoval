// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRGrid.test.js - Released 2026-12-26
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.2
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The places of a pattern's grid without a reflection (design 7.60;
 * src/core/MLRGrid.js): which they are, what the detection's look takes
 * (D341), and the reflections added by hand (D342): in the adjust, drawn,
 * measured, taken off again, kept over another detection.
 *
 * The scene is drawn here by a formula of its own: soft-edged rings whose
 * light falls off away from the star, on a sky with broad clouds, and one
 * group of reflections, (2,1), that the lattice handed to the code has at
 * brightness 0. In one scene two of its eight places are empty.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const Q = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRGrid.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;

const N = 1200;
const FACTOR = 2;
const R = 87;
const EPS = 0.45;
const K = 2000;
const S = 0.13;
const PHI = 0.1;
// (1,0), (1,1), (2,0), (2,1), (2,2)
const AMPLITUDES = [ 0.004, 0.003, 0.0025, 0.002, 0.0015 ];
const MISSING = 3;

const ORDERS = [];
for ( let n = -2; n <= 2; ++n )
   for ( let m = -2; m <= 2; ++m )
      if ( m !== 0 || n !== 0 )
         ORDERS.push( [ m, n ] );

function ClassOf( m, n )
{
   const a = Math.max( Math.abs( m ), Math.abs( n ) );
   const b = Math.min( Math.abs( m ), Math.abs( n ) );
   return (a === 1) ? b : 2 + b;
}

const GROUP = ORDERS.filter( o => ClassOf( o[0], o[1] ) === MISSING ).map( o => o.join() );

function Lattice( extra )
{
   const amplitudes = AMPLITUDES.map( ( a, j ) => (j === MISSING) ? 0 : a );
   return Object.assign( { id: "L1", K, s: S, discRadius: R, epsilon: EPS, holeEdgeWidth: -1, phi: PHI, maxOrder: 2, gradient: -0.35,
                           edgeWidth: 0.1*R, star: { x: N/2, y: N/2, rCore: 0 }, patternCentre: { x: N/2, y: N/2 }, accepted: true, enabled: true,
                           sourceId: "S1", vanes: null, amplitudes: Float64Array.from( amplitudes ), sigma: new Float64Array( 5 ).fill( 1e-5 ),
                           perChannel: [ { channel: 0, accepted: true, amplitudes: Float64Array.from( amplitudes ),
                                           sigma: new Float64Array( 5 ).fill( 1e-5 ) } ] }, extra || {} );
}

/*
 * One reflection added to img, moved by (dx, dy) px, light its mean.
 */
function Ring( img, m, n, light, dx, dy )
{
   const c = Math.cos( PHI );
   const s = Math.sin( PHI );
   const a = S*(m*c - n*s);
   const b = S*(m*s + n*c);
   const z = Math.sqrt( 1 - a*a - b*b );
   const x0 = N/2 + K*a/z;
   const y0 = N/2 + K*b/z;
   const len = Math.hypot( a, b );
   const Step = t => (t <= 0) ? 0 : ((t >= 1) ? 1 : t);
   const reach = Math.ceil( 1.4*R );
   for ( let j = Math.max( 0, Math.floor( y0 ) - reach ); j <= Math.min( N - 1, y0 + reach ); ++j )
      for ( let i = Math.max( 0, Math.floor( x0 ) - reach ); i <= Math.min( N - 1, x0 + reach ); ++i )
      {
         const x = i - N/2 - dx;
         const y = j - N/2 - dy;
         const h = Math.sqrt( K*K + x*x + y*y );
         const u = (x/h - a)*K/R;
         const v = (y/h - b)*K/R;
         const rho = Math.hypot( u, v );
         img[j*N + i] += light*Step( (1 - rho)/0.1 + 0.5 )*Step( (rho - EPS)/0.1 + 0.5 )*(1 - 0.35*(u*a + v*b)/len);
      }
}

/*
 * o: lights ( ( m, n ) => its light; default AMPLITUDES), dx (px, all
 * moved), lattice, channels ([ factor ]; default one of 1), seed.
 */
function Scene( o )
{
   let s = o.seed || 1;
   const U = () =>
   {
      s = (s*1103515245 + 12345) % 2147483648;
      return (s + 0.5)/2147483648;
   };
   const light = new Float32Array( N*N );
   for ( const [ m, n ] of ORDERS )
      Ring( light, m, n, (o.lights !== undefined) ? o.lights( m, n ) : AMPLITUDES[ClassOf( m, n )], o.dx || 0, 0 );
   const images = (o.channels || [ 1 ]).map( k => Float32Array.from( light, ( v, q ) =>
      0.01 + 0.004*(1 + Math.sin( (q % N)/170 )*Math.cos( Math.floor( q/N )/210 )) + k*v +
      0.0006*Math.sqrt( -2*Math.log( U() ) )*Math.cos( 2*Math.PI*U() ) ) );
   const L = Lattice( o.lattice );
   const source = { id: "S1", x: N/2, y: N/2, rCore: 0, lattices: [ L ], ghosts: [], halo: null };
   return { light, images, maps: Q.MLRBuildMaps( images, N, N, FACTOR ),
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

const Plain = () => Q.MLRNewAdjust( {} );
const Near = ( a, b, d, what ) => assert.ok( Math.abs( a - b ) <= d, what + ": " + a + ", expected " + b + " +/- " + d );

/*
 * The detection's look on a scene, on lattices of its own: { filled, L }.
 */
function Look( scene, lattice, kept )
{
   const L = Lattice( lattice );
   const source = Object.assign( {}, scene.result.sources[0], { lattices: [ L ] } );
   const filled = Q.MLRGridLook( { maps: scene.maps, sources: [ source ], lattices: [ L ], located: scene.result.located, flags: null, options: {} }, kept || {} );
   return { filled, L };
}

// ----------------------------------------------------------------------------
// The places
// ----------------------------------------------------------------------------

Test( "places: those of the grid inside the image without a reflection, where the grid has them; none taken twice, none of a pattern that is not removed", () =>
{
   const { result } = One();
   const places = Q.MLRGridPlaces( result, Plain(), N, N );
   assert.deepEqual( Array.from( places, p => p.order ).sort(), GROUP.slice().sort() );
   const p = places.find( q => q.order === "2,1" );
   const a = S*(2*Math.cos( PHI ) - Math.sin( PHI ));
   const b = S*(2*Math.sin( PHI ) + Math.cos( PHI ));
   const z = Math.sqrt( 1 - a*a - b*b );
   Near( p.x, N/2 + K*a/z, 0.01, "x" );
   Near( p.y, N/2 + K*b/z, 0.01, "y" );
   assert.ok( p.key === "S1" && p.cls === "2,1" && p.R === R && p.hole === EPS*R && p.seen > 0.1 && p.seen <= 1, JSON.stringify( p ) );
   // the one that leaves the image is cut
   const Out = q => Math.max( R - q.x, R - q.y, q.x + R - (N - 1), q.y + R - (N - 1) );
   assert.ok( places.some( q => Out( q ) > 1 ) && places.every( q => (Out( q ) > 1) ? q.seen < 1 : (Out( q ) > 0 || q.seen === 1) ), "what is seen" );
   const added = Q.MLRAdjustSetPlace( Plain(), "S1", "2,1", { amounts: [ 0.002 ] } );
   assert.equal( Q.MLRGridPlaces( result, added, N, N ).length, places.length - 1, "one added" );
   const none = { sources: result.sources, lattices: [ Lattice( { accepted: false } ) ] };
   assert.equal( Q.MLRGridPlaces( none, Plain(), N, N ).length, 0 );
   assert.equal( Q.MLRGridPlaces( null, Plain(), N, N ).length, 0 );
} );

// ----------------------------------------------------------------------------
// D341: the detection's look
// ----------------------------------------------------------------------------

Test( "D341: a group at brightness 0 whose reflections are in the image takes their brightness; the others and the place stay; said in words", () =>
{
   const kept = {};
   const { filled, L } = Look( One(), {}, kept );
   assert.equal( filled, 1 );
   Near( L.amplitudes[MISSING]/AMPLITUDES[MISSING], 1, 0.12, "its brightness" );
   assert.ok( L.perChannel[0].amplitudes === L.amplitudes && L.perChannel[0].sigma === L.sigma && L.sigma[MISSING] > 0 );
   AMPLITUDES.forEach( ( a, j ) => { if ( j !== MISSING ) assert.equal( L.amplitudes[j], a ); } );
   assert.deepEqual( [ L.K, L.s, L.discRadius, L.epsilon, L.patternCentre.x ], [ K, S, R, EPS, N/2 ] );
   assert.ok( L.byEdges.length === 1 && L.byEdges[0].cls === "2,1" && L.byEdges[0].was === 0 && L.byEdges[0].ratio > 2, JSON.stringify( L.byEdges ) );
   assert.equal( Q.MLRGridText( L ), "Found by the edges of its reflections, where the fit of the brightness saw nothing: group (2,1)." );
   assert.equal( Q.MLRGridText( Lattice() ), "" );
   // on the pipeline's second build of the same patterns nothing is measured again
   const keys = Object.keys( kept );
   const again = Look( One(), {}, kept );
   assert.ok( keys.length === 1 && Object.keys( kept ).length === 1 && again.filled === 1 );
   assert.deepEqual( Array.from( again.L.amplitudes ), Array.from( L.amplitudes ) );
}, { slow: true } );

Test( "D341: places with nothing in them stay empty; one much weaker than it should be takes its brightness; a complete pattern, two places and one not removed are left alone", () =>
{
   const empty = Kept( "empty", () => Scene( { lights: ( m, n ) => (ClassOf( m, n ) === MISSING) ? 0 : AMPLITUDES[ClassOf( m, n )] } ) );
   const none = Look( empty );
   assert.ok( none.filled === 0 && none.L.amplitudes[MISSING] === 0 && none.L.byEdges === undefined, JSON.stringify( none.L.byEdges ) );
   assert.ok( none.L.gridLook.rows.every( q => q.seen === false && q.ratio < 1.75 ), JSON.stringify( none.L.gridLook.rows.map( q => q.ratio ) ) );
   const With = v => { const a = Float64Array.from( AMPLITUDES ); a[MISSING] = v; return { amplitudes: a, perChannel: [ { channel: 0, accepted: true, amplitudes: a, sigma: new Float64Array( 5 ) } ] }; };
   const weak = Look( One(), With( 0.0002 ) );
   assert.ok( weak.filled === 1 && Math.abs( weak.L.amplitudes[MISSING]/AMPLITUDES[MISSING] - 1 ) < 0.12, "weak: " + weak.L.amplitudes[MISSING] );
   assert.match( Q.MLRGridText( weak.L ), /saw next to nothing: group \(2,1\)/ );
   const whole = Look( One(), With( 0.0019 ) );
   assert.ok( whole.filled === 0 && whole.L.amplitudes[MISSING] === 0.0019 );
   assert.equal( Look( One(), { copies: [ { dx: 20, dy: 0, weight: 0.5 } ] } ).filled, 0 );
   assert.equal( Look( One(), { accepted: false } ).filled, 0 );
}, { slow: true } );

Test( "D462: a bright inner group is not refused for being brighter than the faint outer reflections; a place is judged by its own ring", () =>
{
   // as on a refractor's master of a nebula: the inner ring much brighter than
   // the outer reflections, of which there are more
   const lights = [ 0.0042, 0.0045, 0.0009, 0.0009, 0.0008 ];
   const scene = Scene( { lights: ( m, n ) => lights[ClassOf( m, n )] } );
   const amplitudes = lights.map( ( a, j ) => (j === 1) ? 0 : a );
   const { filled, L } = Look( scene, { amplitudes: Float64Array.from( amplitudes ),
                                        perChannel: [ { channel: 0, accepted: true, amplitudes: Float64Array.from( amplitudes ), sigma: new Float64Array( 5 ).fill( 1e-5 ) } ] } );
   const g = L.gridLook;
   const row = g.rows.find( q => q.order === "1,1" );
   assert.ok( row.light > Q.MLR_GRID_OPTIONS.never*g.usual, "brighter than three times the usual one: " + JSON.stringify( [ row.light, g.usual ] ) );
   assert.ok( row.usual > 3*g.usual, "its ring's is the inner reflections': " + row.usual );
   assert.equal( filled, 1 );
   Near( L.amplitudes[1], 0.0045, 0.0007, "the group's brightness, not held at one and a half times the usual one" );
   // the ring: the nearest one not farther out, never of its own group
   const known = [ [ "1,0", "1,0", 5 ], [ "0,1", "1,0", 7 ], [ "-1,0", "1,0", 6 ], [ "2,0", "2,0", 2 ], [ "2,1", "2,1", 1 ] ]
                 .map( q => ( { order: q[0], cls: q[1], light: q[2] } ) );
   assert.equal( Q.MLRGridExpected( known, "1,1", "1,1" ), 6 );
   assert.equal( Q.MLRGridExpected( known, "2,2", "2,2" ), 1 );
   assert.equal( Q.MLRGridExpected( known, "2,1", "2,1" ), 2 );
   assert.equal( Q.MLRGridExpected( known, "1,0", "1,0" ), 0, "nothing nearer the star" );
   assert.equal( Q.MLRGridUsual( { usual: 6 }, 2 ), 6 );
   assert.equal( Q.MLRGridUsual( { usual: 1 }, 2 ), 2, "never less than before" );
} );

Test( "D341: a colour image: the other channels take it in the pattern's own proportions", () =>
{
   const scene = Kept( "colour", () => Scene( { channels: [ 1, 0.5 ] } ) );
   const half = Float64Array.from( AMPLITUDES, ( a, j ) => (j === MISSING) ? 0 : a/2 );
   const first = Lattice().perChannel[0];
   const { filled, L } = Look( scene, { perChannel: [ first, { channel: 1, accepted: true, amplitudes: half, sigma: new Float64Array( 5 ) } ] } );
   assert.equal( filled, 1 );
   Near( L.perChannel[1].amplitudes[MISSING]/L.perChannel[0].amplitudes[MISSING], 0.5, 1e-9, "the second channel" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// D342: added by hand
// ----------------------------------------------------------------------------

Test( "places in the adjust (D342): kept through JSON, written only when there is one, a change of its own; a bad value is an error, named", () =>
{
   const text = Q.MLRAdjustToJSON( Plain() );
   assert.ok( !/places/.test( text ) && Q.MLRAdjustIsDefault( Plain() ) );
   const a = Q.MLRAdjustSetPlace( Plain(), "S1", "2,1", { amounts: [ 0.002 ], slope: -0.4 } );
   assert.deepEqual( JSON.parse( Q.MLRAdjustToJSON( a ) ).places, { S1: { "2,1": { amounts: [ 0.002 ], slope: -0.4 } } } );
   assert.equal( Q.MLRAdjustToJSON( Q.MLRAdjustFromJSON( Q.MLRAdjustToJSON( a ) ) ), Q.MLRAdjustToJSON( a ) );
   assert.ok( !Q.MLRAdjustIsDefault( a ) );
   assert.equal( Q.MLRAdjustToJSON( Q.MLRAdjustSetPlace( a, "S1", "2,1", null ) ), text, "taken off again" );
   assert.deepEqual( Array.from( Q.MLRAdjustStackLines( a ) ), [ "S1 reflections added by hand: (2,1)" ] );
   const Bad = ( places, pattern ) => assert.throws( () => Q.MLRNewAdjust( { places } ), pattern, JSON.stringify( places ) );
   Bad( [], /must be an object/ );
   Bad( { "S 1": {} }, /not a source id/ );
   Bad( { S1: { "0,0": { amounts: [ 1 ] } } }, /is not "m,n"/ );
   Bad( { S1: { "x": { amounts: [ 1 ] } } }, /is not "m,n"/ );
   Bad( { S1: { "2,1": { amounts: [] } } }, /amounts/ );
   Bad( { S1: { "2,1": { amounts: [ 0 ] } } }, /amounts/ );
   Bad( { S1: { "2,1": { amounts: [ -1 ] } } }, /amounts/ );
   Bad( { S1: { "2,1": { amounts: [ 1 ], slope: 9 } } }, /slope/ );
} );

Test( "drawn (D342): the added reflection alone, as its group would draw it; its own values act on it; left to the group once that has a brightness", () =>
{
   const { result } = One();
   const a = Q.MLRAdjustSetPlace( Plain(), "S1", "2,1", { amounts: [ 0.002 ], slope: -0.35 } );
   const plain = Layer( result, Plain() );
   const own = Layer( result, a );
   const amplitudes = Float64Array.from( AMPLITUDES );
   const full = { sources: result.sources, lattices: [ Lattice( { amplitudes, perChannel: [ { channel: 0, accepted: true, amplitudes } ] } ) ] };
   const group = Layer( full, Plain() );
   const at = Q.MLRGridPlaces( result, Plain(), N, N ).find( p => p.order === "2,1" );
   let inside = 0;
   for ( let j = 0; j < N; j += 3 )
      for ( let i = 0; i < N; i += 3 )
      {
         const q = j*N + i;
         if ( Math.hypot( i - at.x, j - at.y ) < 1.3*R )
         {
            assert.ok( Math.abs( own[q] - group[q] ) < 1e-9, "as its group" );
            inside += own[q] - plain[q];
         }
         else
            assert.equal( own[q], plain[q] );
      }
   assert.ok( inside > 0 );
   const half = Layer( result, Q.MLRAdjustSetReflection( a, "S1", "2,1", { amount: 0.5 }, "hand" ) );
   const q = Math.round( at.y )*N + Math.round( at.x + 0.7*R );
   Near( (half[q] - plain[q])/(own[q] - plain[q]), 0.5, 1e-4, "its own Amount" );
   assert.deepEqual( Array.from( Layer( full, a ).filter( ( v, k ) => k % 997 === 0 ) ), Array.from( group.filter( ( v, k ) => k % 997 === 0 ) ), "drawn once" );
   const items = Q.MLRRemovalPlan( result.lattices, N, N, 1, { sources: result.sources, adjust: a } ).items;
   assert.ok( items[0].classes.length === 6 && items[0].classes[5].added === true && !items[0].classes[3].orders.some( o => o.join() === "2,1" ) );
} );

Test( "added (D342): at the brightness measured there, and less is left; where nothing is, or too little is seen, it says so; no free place, nothing", () =>
{
   const scene = Kept( "two", () => Scene( { lights: ( m, n ) => ((m === -2 && n === -1) ? 0 : AMPLITUDES[ClassOf( m, n )]) } ) );
   const Add = ( a, order ) => Q.MLRGridAdd( scene.maps, scene.result, a, { key: "S1", order } );
   const r = Add( Plain(), "2,1" );
   assert.equal( r.how, "seen", JSON.stringify( r.row ) );
   Near( r.light/AMPLITUDES[MISSING], 1, 0.12, "its brightness" );
   const e = r.adjust.places.S1["2,1"];
   Near( e.slope, -0.35, 0.15, "its slope" );
   const one = Add( r.adjust, "1,2" );
   assert.ok( Left( scene, one.adjust ) < Left( scene, r.adjust ) && Left( scene, r.adjust ) < Left( scene, Plain() ), "left" );
   assert.match( Q.MLRGridAddText( "S1 (2,1)", r ), /^S1 \(2,1\) added: its edges are in the image, at \d+ % of the usual brightness/ );
   const dark = Add( Plain(), "-2,-1" );
   assert.ok( dark.how !== "seen" && dark.light <= 0.3*dark.usual, JSON.stringify( [ dark.how, dark.light, dark.usual ] ) );
   assert.match( Q.MLRGridAddText( "S1 (-2,-1)", dark ), /set its Amount by eye/ );
   assert.ok( Add( Plain(), "1,0" ).how === "" && Add( r.adjust, "2,1" ).how === "" );
   assert.match( Q.MLRGridAddText( "S1 (1,0)", Add( Plain(), "1,0" ) ), /^Nothing was added/ );
   // masked out but for a sliver: the usual brightness
   const at = Q.MLRGridPlaces( scene.result, Plain(), N, N ).find( p => p.order === "2,1" );
   const maps = Q.MLRBuildMaps( [ scene.images[0].map( ( v, q ) => (Math.hypot( q % N - at.x, Math.floor( q/N ) - at.y ) < 1.45*R) ? 0 : v ) ], N, N, FACTOR );
   const guess = Q.MLRGridAdd( maps, scene.result, Plain(), { key: "S1", order: "2,1" } );
   assert.ok( guess.how === "guess" && guess.light === guess.usual, JSON.stringify( [ guess.how, guess.row ] ) );
}, { slow: true } );

Test( "added to a pattern with fitted edges (D342): it takes over the others' place, hole and edges; Fit edges then fits it with them; taken off, nothing of it is left", () =>
{
   const scene = Kept( "moved", () => Scene( { dx: 4 } ) );
   const options = { fringes: false, radial: false, centre: false };
   const fit = Q.MLRFitEdges( scene.maps, scene.result, Plain(), options );
   assert.ok( fit.found, fit.reason );
   const a = Q.MLRApplyStack( Plain(), fit, scene.result );
   assert.equal( a.stacks.S1.edges.orders["2,1"], undefined );
   const r = Q.MLRGridAdd( scene.maps, scene.result, a, { key: "S1", order: "2,1" } );
   assert.equal( r.how, "seen" );
   const v = r.adjust.stacks.S1.edges.orders["2,1"];
   Near( v[0], 4, 1.5, "moved as the others, x" );
   Near( v[1], 0, 1.5, "and y" );
   Near( v[4], 1, 1e-9, "its light" );
   assert.ok( v[5] < -0.1 && r.adjust.stacks.S1.orders.indexOf( "2,1" ) >= 0 );
   assert.ok( Left( scene, r.adjust ) < Left( scene, a ), "left" );
   // fitted with the others
   const bare = Q.MLRAdjustSetPlace( Plain(), "S1", "2,1", { amounts: r.adjust.places.S1["2,1"].amounts.map( q => 0.7*q ) } );
   const again = Q.MLRFitEdges( scene.maps, scene.result, bare, options );
   const w = again.stack.edges.orders["2,1"];
   Near( 0.7*r.light*w[4], AMPLITUDES[MISSING], 0.15*AMPLITUDES[MISSING], "the light it is fitted to have, its own brightness the unit" );
   const off = Q.MLRAdjustSetPlace( Q.MLRAdjustSetReflection( r.adjust, "S1", "2,1", { amount: 1.3 }, "hand" ), "S1", "2,1", null );
   assert.equal( Q.MLRAdjustToJSON( off ), Q.MLRAdjustToJSON( a ) );
}, { slow: true } );

Test( "kept (D342): over another detection that finds the pattern on the same place; dropped with a note where it moved; no reason to measure the brightness again", () =>
{
   const Result = ( id, dx ) =>
   {
      const L = Lattice( { sourceId: id, patternCentre: { x: N/2 + dx, y: N/2 } } );
      return { sources: [ { id, x: N/2, y: N/2, lattices: [ L ], ghosts: [] } ], lattices: [ L ] };
   };
   const a = P.MLRAdjustSetPlace( P.MLRNewAdjust( {} ), "S1", "2,1", { amounts: [ 0.002 ] } );
   const saved = P.MLRSourceFingerprints( Result( "S1", 0 ), a );
   assert.ok( saved.S1 !== undefined );
   assert.equal( P.MLRAdjustToJSON( P.MLRAdjustKeepReflections( a, saved, Result( "S1", 1 ), 2 ).adjust ), P.MLRAdjustToJSON( a ) );
   assert.deepEqual( Object.keys( P.MLRAdjustKeepReflections( a, saved, Result( "S3", 1 ), 2 ).adjust.places ), [ "S3" ] );
   const moved = P.MLRAdjustKeepReflections( a, saved, Result( "S1", 200 ), 2 );
   assert.ok( moved.adjust.places === undefined && moved.notes.some( n => /reflections added to S1 were dropped/.test( n ) ), moved.notes.join() );
} );

// ----------------------------------------------------------------------------
// EOF MLRGrid.test.js - Released 2026-12-26
