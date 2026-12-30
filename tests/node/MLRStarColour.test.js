// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRStarColour.test.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.31
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The star's colour by photometry (D440, D441, design section 14.9), on
 * made-up stars: black bodies seen through passbands other than the
 * script's, in an image whose balance is not known.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const M = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRStarColour.js" ) ).context;
const Plain = x => JSON.parse( JSON.stringify( x ) );

const N = 685;
const BANDS = M.MLRStarBands( 336, 1, N );
let s_Seed = 1;
const Random = () => (s_Seed = (s_Seed*16807) % 2147483647)/2147483647;
const Noise = () => (Random() + Random() + Random() + Random() - 2)*1.73;

/*
 * The photons of a black body of T kelvin per nm.
 */
function Body( T )
{
   return Float32Array.from( { length: N }, ( _, i ) => 1e9/(Math.pow( (336 + i)/500, 4 )*(Math.exp( 14387769/((336 + i)*T) ) - 1)) );
}

/*
 * The colours through filters of the edges [ [ from, to ], ... ] (red, green,
 * blue), with sharp edges and a flat sensor, times a balance.
 */
function Through( flux, edges, balance )
{
   const s = edges.map( e => flux.reduce( ( v, f, i ) => v + ((336 + i >= e[0] && 336 + i < e[1]) ? f : 0), 0 ) );
   return [ Math.log( balance[0]*s[0]/s[1] ), Math.log( balance[2]*s[2]/s[1] ) ];
}
const FILTERS = [ [ 596, 700 ], [ 500, 575 ], [ 388, 498 ] ];
const BALANCE = [ 0.8, 1, 1.7 ];

function Field( n, from, to, edges, noise )
{
   s_Seed = 77;
   return Array.from( { length: n }, ( _, k ) =>
   {
      const flux = Body( from + (to - from)*k/(n - 1) );
      const c = Through( flux, edges, BALANCE );
      return { G: 11 + k/n, green: Math.pow( 10, 0.4*(16 - 11 - k/n) ), colours: M.MLRStarSpectrumColours( flux, BANDS ), sigma: [ 0.01, 0.01 ],
               measured: c.map( v => v + noise*Noise() + ((k % 12 === 5) ? 0.4 : 0) ) };
   } );
}

Test( "star colour: a hot spectrum is bluer than a cool one in both sets; the index gives the same order; no light, no colour", () =>
{
   const hot = Plain( M.MLRStarSpectrumColours( Body( 15000 ), BANDS ) );
   const cool = Plain( M.MLRStarSpectrumColours( Body( 4500 ), BANDS ) );
   const [ blue, red ] = [ -0.2, 1.2 ].map( i => Plain( M.MLRStarIndexColours( i ) ) );
   for ( let k = 0; k < 2; ++k )
   {
      assert.ok( hot[k][0] < cool[k][0] && hot[k][1] > cool[k][1], "spectra, set " + k );
      assert.ok( blue[k][0] < red[k][0] && blue[k][1] > red[k][1], "index, set " + k );
      // the sun: a black body of 5780 K, BP - RP 0.82
      const sun = Plain( M.MLRStarSpectrumColours( Body( 5780 ), BANDS ) )[k];
      const same = Plain( M.MLRStarIndexColours( 0.82 ) )[k];
      assert.ok( Math.abs( sun[0] - same[0] ) < 0.06 && Math.abs( sun[1] - same[1] ) < 0.12, "the sun, set " + k + ": " + sun + " / " + same );
   }
   assert.equal( M.MLRStarSpectrumColours( new Float32Array( N ), BANDS ), null );
   // ends of the table
   assert.deepEqual( Plain( M.MLRStarIndexColours( -3 ) ), Plain( M.MLRStarIndexColours( -0.45 ) ) );
   assert.deepEqual( Plain( M.MLRStarIndexColours( 9 ) ), Plain( M.MLRStarIndexColours( 3.6 ) ) );
   // the same star with samples of 2 nm (Gaia DR3)
   const half = M.MLRStarSpectrumColours( Body( 7000 ).filter( ( v, i ) => i % 2 === 0 ), M.MLRStarBands( 336, 2, 343 ) );
   const all = M.MLRStarSpectrumColours( Body( 7000 ), BANDS );
   assert.ok( [ 0, 1 ].every( k => [ 0, 1 ].every( c => Math.abs( half[k][c] - all[k][c] ) < 0.005 ) ) );
} );

Test( "star colour: from a field of cool stars seen through other filters, with outliers, a hot star's colour within 5 %", () =>
{
   const field = M.MLRStarFit( Field( 120, 3800, 7500, FILTERS, 0.02 ) );
   assert.ok( field.ok, field.reason );
   assert.equal( M.MLR_STAR_SETS[field.set].key, "filters" );
   assert.ok( Math.abs( field.zero - 16 ) < 0.02, "zero " + field.zero );
   for ( const T of [ 5000, 9000, 20000 ] )
   {
      const p = M.MLRStarPredict( field, M.MLRStarSpectrumColours( Body( T ), BANDS ) );
      const truth = Through( Body( T ), FILTERS, BALANCE );
      for ( let c = 0; c < 2; ++c )
      {
         assert.ok( Math.abs( p.ln[c] - truth[c] ) < 0.05, T + " K, colour " + c + ": " + p.ln[c] + " " + truth[c] );
         assert.ok( p.error[c] > 0 && (T > 9000 || p.error[c] < 0.04), T + " K: error " + p.error[c] );
      }
   }
   // a sensor's own wide passbands: the other set
   const wide = Array.from( { length: 60 }, ( _, k ) =>
   {
      const c = M.MLRStarSpectrumColours( Body( 3800 + 80*k ), BANDS );
      return { G: 12, green: 1, colours: c, sigma: [ 0.01, 0.01 ], measured: [ c[1][0] + 0.1, c[1][1] - 0.2 ] };
   } );
   assert.equal( M.MLR_STAR_SETS[M.MLRStarFit( wide ).set].key, "sensor" );
} );

Test( "star colour: no answer from too few stars, or through filters that are not red, green and blue", () =>
{
   assert.match( M.MLRStarFit( Field( 19, 4000, 9000, FILTERS, 0.01 ) ).reason, /too few stars.*19/ );
   for ( const narrow of [ [ [ 669, 675 ], [ 653, 659 ], [ 498, 504 ] ], [ [ 653, 659 ], [ 498, 504 ], [ 498, 504 ] ] ] )
      assert.match( M.MLRStarFit( Field( 80, 3800, 9000, narrow, 0.01 ) ).reason, /red, green and blue/ );
} );

Test( "star colour: which of Gaia's colours: the index under G 4, where it is sure; the spectrum from G 4 on, unless the two disagree", () =>
{
   const spectrum = Plain( M.MLRStarIndexColours( 0.5 ) );
   const By = o => { const c = M.MLRStarChoose( Object.assign( { G: 6, index: 0.5, sure: true, spectrum }, o ) ); return (c === null) ? null : c.by; };
   assert.equal( By( {} ), "spectrum" );
   assert.equal( By( { G: 3.9 } ), "index" );
   assert.equal( By( { G: 3.9, sure: false } ), null );
   assert.equal( By( { G: 3.9, index: null } ), null );
   assert.equal( By( { sure: false } ), "spectrum" );
   assert.equal( By( { index: 0.9 } ), "index" );
   assert.equal( By( { spectrum: null } ), "index" );
   assert.equal( By( { spectrum: null, sure: false } ), "index" );
   assert.equal( By( { index: null } ), "spectrum" );
   assert.equal( By( { index: null, spectrum: null } ), null );
} );

Test( "star colour: the star is the brightest source that is bright enough; a partner counts with its light; a very red or unsure one is in doubt", () =>
{
   const field = M.MLRStarFit( Field( 120, 3800, 9500, FILTERS, 0.01 ) );
   const S = ( G, index ) => ( { G, index, sure: true, spectrum: null } );
   const Colour = ( list, most ) => Plain( M.MLRStarColour( field, list, most ) );
   const one = Colour( [ S( 12, 1.5 ), S( 3, 0 ) ], 6 );
   assert.ok( one.ok && one.G === 3 && one.index === 0 && one.by === "index" && one.colour[1] === 1 && one.error >= 0.03, JSON.stringify( one ) );
   assert.equal( M.MLRStarDoubt( one ), "" );
   // only a star far too faint for the light in the image is there
   assert.match( Colour( [ S( 12, 1.5 ) ], 6 ).reason, /no entry/ );
   assert.match( Colour( [], 6 ).reason, /no entry/ );
   assert.match( Colour( [ S( 3, null ) ], 6 ).reason, /no usable colour/ );
   // two alike: the mean of the two; five magnitudes fainter: nothing
   const other = Colour( [ S( 3, 1 ) ], 6 );
   const both = Colour( [ S( 3, 0 ), S( 3, 1 ) ], 6 );
   assert.ok( Math.abs( both.colour[0] - (one.colour[0] + other.colour[0])/2 ) < 1e-9, both.colour.join( " " ) );
   assert.deepEqual( Colour( [ S( 3, 0 ), S( 6.5, 1 ) ], 6 ).colour, one.colour );
   const red = Colour( [ S( 3, 2.4 ) ], 6 );
   assert.ok( red.ok );
   assert.match( M.MLRStarDoubt( red ), /very red/ );
   assert.match( M.MLRStarDoubt( Object.assign( {}, one, { error: 0.2 } ) ), /20 %/ );
} );

Test( "star colour: the stars of an image: their colours to a percent; without the faint, the saturated, the ones with a neighbour and those at the border", () =>
{
   const W = 700, H = 600;
   const stars = [];
   s_Seed = 5;
   for ( let j = 0; j < 7; ++j )
      for ( let i = 0; i < 8; ++i )
         stars.push( { x: 50 + 80*i + 6*Random(), y: 50 + 80*j + 6*Random(), G: 12, c: [ 0.5 + Random(), 1, 0.5 + Random() ], light: 0.08 + 0.3*Random() } );
   Object.assign( stars[3], { light: 0.0006, G: 18 } );                       // too faint
   Object.assign( stars[9], { light: 1.4, G: 9 } );                           // saturated
   stars.push( { x: stars[20].x + 12, y: stars[20].y, G: 13, c: [ 2, 1, 0.3 ], light: 0.1 } );
   stars.push( { x: 6, y: 300, G: 12, c: [ 1, 1, 1 ], light: 0.2 } );         // at the border
   const image = [ 0, 1, 2 ].map( c => Float32Array.from( { length: W*H }, () => 0.002*(c + 1) + 1e-4*Noise() ) );
   for ( const s of stars )
      for ( let c = 0; c < 3; ++c )
         for ( let y = Math.max( 0, Math.round( s.y ) - 20 ); y <= Math.min( H - 1, Math.round( s.y ) + 20 ); ++y )
            for ( let x = Math.max( 0, Math.round( s.x ) - 20 ); x <= Math.min( W - 1, Math.round( s.x ) + 20 ); ++x )
               image[c][y*W + x] = Math.min( 1, image[c][y*W + x] + s.light*s.c[c]*Math.exp( -((x - s.x)*(x - s.x) + (y - s.y)*(y - s.y))/(2*2.2*2.2) ) );
   const levels = [ 1, 1, 1 ];
   const r = M.MLRStarApertureRadius( image, W, H, stars, levels, 10 );
   assert.ok( r > 6 && r < 13, "aperture " + r );
   const alone = M.MLRStarAlone( stars, 2.6*r );
   assert.deepEqual( stars.map( ( s, k ) => alone[k] ? -1 : k ).filter( k => k >= 0 ), [ 20, 56 ] );
   const found = M.MLRStarPhotometry( image, W, H, stars.filter( ( s, k ) => alone[k] ), levels, r );
   assert.equal( found.length, 53 );
   assert.ok( [ stars[3], stars[9], stars[57] ].every( s => !found.some( f => f.x === s.x ) ) );
   const off = found.map( f => Math.max( Math.abs( f.measured[0] - Math.log( f.c[0] ) ), Math.abs( f.measured[1] - Math.log( f.c[2] ) ) ) ).sort( ( a, b ) => a - b );
   assert.ok( off[26] < 0.006 && off[52] < 0.04, off[26] + " " + off[52] );
   assert.equal( M.MLRStarApertureRadius( image, W, H, stars.slice( 0, 4 ), levels, 10 ), null );
} );
