// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRGlow.test.js - Released 2026-12-28
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.11
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * MLR FixStarGlow, the method (D377, design section 14) and its preview
 * model, on made-up colour images whose right answer is known: a saturated
 * star of one colour with spikes and small stars over a sloping, patchy
 * nebula, and what the corrections of the ghosts left in one or two colours;
 * and the star's colour by photometry put into its glow (D440 to D442).
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const M = PJSRNode.Load( path.join( ROOT, "src", "ui", "MLRGlowModel.js" ) ).context;
const Plain = x => JSON.parse( JSON.stringify( x ) );

const W = 1000, H = 900, X = 520.3, Y = 430.6, R = 260, HOLE = 0.42;
const COLOUR = [ 0.65, 1, 1.1 ];
const G1 = { x: -20, y: 14, R, hole: HOLE, light: 1e-3 };
const Step = x => 1/(1 + Math.exp( -x ));

/*
 * The scene: options star (true), left ({ red, green, blue }: the light left
 * of a ghost in each colour), cast (extra green over the whole glow, a share
 * of its light). Returns { image, truth (without left and cast), star }.
 */
function Scene( o )
{
   const q = Object.assign( { star: true, left: {}, cast: 0 }, o );
   const truth = [ 0, 1, 2 ].map( () => new Float32Array( W*H ) );
   const image = [ 0, 1, 2 ].map( () => new Float32Array( W*H ) );
   let seed = 4711;
   const Noise = () => ((seed = (seed*1103515245 + 12345) & 0x7fffffff)/0x7fffffff) - 0.5;
   const left = [ q.left.red || 0, q.left.green || 0, q.left.blue || 0 ];
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         const dx = x - X;
         const dy = y - Y;
         const r = Math.hypot( dx, dy );
         const u = Math.abs( dx*0.6 - dy*0.8 );
         const v = Math.abs( dx*0.8 + dy*0.6 );
         const glow = q.star ? 2*Math.exp( -r*r/(2*14*14) ) + 0.5/(1 + Math.pow( r/14, 2.2 )) + 0.02*(Math.exp( -u*u/8 ) + Math.exp( -v*v/8 ))*Math.exp( -r/250 ) : 0;
         const g = Math.hypot( dx - G1.x, dy - G1.y );
         const disc = Step( (R - g)/5 )*Step( (g - HOLE*R)/5 )*(1 + 0.3*Math.cos( Math.atan2( dy - G1.y, dx - G1.x ) ));
         const patch = 1e-4*Math.sin( x/90 )*Math.cos( y/110 );
         const star = ((x % 170) - 85)*((x % 170) - 85) + ((y % 190) - 60)*((y % 190) - 60) < 9 ? 0.01 : 0;
         for ( let c = 0; c < 3; ++c )
         {
            const sky = [ 0.0021, 0.0018, 0.0016 ][c] + [ 0, 1, 1.1 ][c]*(q.teal || 0)*Math.exp( -r*r/320000 ) + [ 2.5, 1, 0.5 ][c]*(patch + 1e-7*x) + 3e-5*(Noise() + Noise()) + star;
            truth[c][y*W + x] = Math.min( 1, sky + COLOUR[c]*glow );
            image[c][y*W + x] = Math.min( 1, sky + COLOUR[c]*glow + COLOUR[c]*left[c]*disc + ((c === 1 && r > 60) ? q.cast*glow : 0) );
         }
      }
   return { image, truth };
}

const Star = sigma => ( { x: X, y: Y, rSaturated: 14, region: { clear: 85, outer: R + 25, ghosts: 3 },
                          ghosts: [ 0, 1, 2 ].map( c => [ Object.assign( { sigma: (sigma || [ 5e-5, 3e-4, 5e-5 ])[c], removed: true }, G1 ) ] ) } );
const Settings = o => M.MLRGlowSettings( o || {} );
const Whole = { x0: 0, y0: 0, width: W, height: H, scale: 1 };

/*
 * The rms of the two colour differences between a (with d added, or null)
 * and the truth, r1 to r2 px from the star, and that of a's mean light.
 */
function Off( a, d, truth, r1, r2 )
{
   let e = 0, n = 0;
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         const r = Math.hypot( x - X, y - Y );
         if ( r < r1 || r >= r2 )
            continue;
         const q = y*W + x;
         const k = [ 0, 1, 2 ].map( c => (a[c][q] + ((d !== null) ? d[c][q] : 0) - truth[c][q])/COLOUR[c] );
         e += (k[0] - k[1])*(k[0] - k[1]) + (k[2] - k[1])*(k[2] - k[1]);
         n += 2;
      }
   return Math.sqrt( e/n );
}

let s_Uneven = null;
function Uneven()
{
   if ( s_Uneven === null )
   {
      const s = Scene( { left: { green: 4e-4, red: -1e-4 } } );
      s_Uneven = Object.assign( s, { glow: M.MLRGlowMeasure( s.image, W, H, Star(), Settings() ) } );
   }
   return s_Uneven;
}
const Item = ( glow, o ) => [ { glow, settings: Settings( o ) } ];

Test( "glow: the light left of a ghost in green and red is taken out; the star's colour is its own; the result is near the truth", () =>
{
   const s = Uneven();
   assert.ok( s.glow.ok, s.glow.reason );
   assert.ok( Math.abs( s.glow.colour[0] - COLOUR[0] ) < 0.02 && Math.abs( s.glow.colour[2] - COLOUR[2] ) < 0.02, s.glow.colour.join( " " ) );
   const before = Off( s.image, null, s.truth, 110, 280 );
   const after = Off( s.image, M.MLRGlowChange( Item( s.glow, { green: 0 } ), Whole ), s.truth, 110, 280 );
   assert.ok( before > 2.5e-4 && after < 0.25*before, before + " to " + after );
   assert.ok( s.glow.report.worstBefore > 3*s.glow.report.worstAfter, JSON.stringify( s.glow.report ) );
}, { slow: true } );

Test( "glow: where nothing is uneven little changes (under two thirds of the nebula's own colour pattern); far from the star nothing changes at all", () =>
{
   const s = Scene( {} );
   const glow = M.MLRGlowMeasure( s.image, W, H, Star(), Settings() );
   assert.ok( glow.ok, glow.reason );
   const D = M.MLRGlowChange( Item( glow, { green: 0 } ), Whole );
   // the nebula's pattern is as large as the ghosts, so a part of it counts
   // as their leftover: 61 % when this was written, a limit of the method
   const own = 1e-4*0.5*Math.hypot( 2.5/COLOUR[0] - 1, 0.5/COLOUR[2] - 1 )/Math.SQRT2;
   const added = Off( s.image, D, s.truth, 110, 280 );
   assert.ok( added < 0.65*own, "added " + added + " of " + own );
   const all = M.MLRGlowChange( Item( glow, { green: 1 } ), Whole );
   let out = 0;
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         const r = Math.hypot( x - X, y - Y );
         if ( r > glow.reach + 8 || r < glow.core - 2 )
            for ( let c = 0; c < 3; ++c )
               if ( D[c][y*W + x] !== 0 || all[c][y*W + x] !== 0 )
                  ++out;
      }
   assert.equal( out, 0 );
}, { slow: true } );

Test( "glow: a tile of the preview is the same as the written strips; a reduced tile is near their means", () =>
{
   const { glow } = Uneven();
   const items = Item( glow, { green: 0.5, fade: 0.2 } );
   const whole = M.MLRGlowChange( items, Whole );
   const tile = { x0: 330, y0: 400, width: 90, height: 40, scale: 1 };
   const T = M.MLRGlowChange( items, tile );
   for ( let c = 0; c < 3; ++c )
      for ( let j = 0; j < tile.height; ++j )
         for ( let i = 0; i < tile.width; ++i )
            assert.equal( T[c][j*tile.width + i], whole[c][(tile.y0 + j)*W + tile.x0 + i] );
   const S = M.MLRGlowChange( items, { x0: 80, y0: 100, width: 20, height: 10, scale: 4 } );
   let most = 0;
   for ( let j = 0; j < 10; ++j )
      for ( let i = 0; i < 20; ++i )
      {
         let m = 0;
         for ( let y = 0; y < 4; ++y )
            for ( let x = 0; x < 4; ++x )
               m += whole[1][((100 + j)*4 + y)*W + (80 + i)*4 + x]/16;
         most = Math.max( most, Math.abs( m - S[1][j*20 + i] ) );
      }
   assert.ok( most < 3e-5, String( most ) );
} );

Test( "glow: a colour that is gone by keeps its values; amount 0 with no fading and no green changes nothing; no star, no change", () =>
{
   const { glow } = Uneven();
   for ( const [ c, follow ] of [ "red", "green", "blue" ].entries() )
   {
      const D = M.MLRGlowChange( Item( glow, { follow, green: 0 } ), Whole );
      assert.ok( D[c].every( v => Math.abs( v ) < 1e-12 ), follow );
      assert.ok( D[(c + 1) % 3].some( v => Math.abs( v ) > 5e-5 ), follow + ": nothing else moved" );
   }
   assert.ok( M.MLRGlowChange( Item( glow, { amount: 0, green: 0 } ), Whole ).every( d => d.every( v => v === 0 ) ) );
   assert.ok( M.MLRGlowChange( [], Whole ).every( d => d.every( v => v === 0 ) ) );
   // the surest colour keeps most: green, the least sure here, moves most
   const share = Plain( M.MLRGlowShares( glow, "auto" ) );
   assert.ok( share[1] < 0.05 && Math.abs( share[0] + share[1] + share[2] - 1 ) < 1e-12, share.join( " " ) );
   const flat = Scene( { star: false } );
   const none = M.MLRGlowMeasure( flat.image, W, H, Star(), Settings() );
   assert.ok( !none.ok && none.reason.length > 0 );
} );

Test( "glow: Green takes out green beyond the star's colour, in proportion, and no other colour", () =>
{
   const s = Scene( { cast: 0.12 } );
   // the reach short of the cast's end: the evening alone leaves some
   const glow = M.MLRGlowMeasure( s.image, W, H, Star(), Settings() );
   assert.ok( glow.ok, glow.reason );
   const At = green => M.MLRGlowChange( Item( glow, { amount: 0, green } ), Whole );
   const [ half, all ] = [ At( 0.5 ), At( 1 ) ];
   assert.ok( all[0].every( v => v === 0 ) && all[2].every( v => v === 0 ) );
   assert.ok( all[1].every( v => v <= 0 ) );
   let sum = 0, sumHalf = 0;
   for ( let q = 0; q < all[1].length; ++q )
   {
      sum += all[1][q];
      sumHalf += half[1][q];
   }
   assert.ok( sum < 0 && Math.abs( sumHalf/sum - 0.5 ) < 1e-3, sumHalf/sum + "" );
}, { slow: true } );

Test( "glow: a teal nebula under the glow keeps its colour; with Keep nebula at 0 Green takes it", () =>
{
   const s = Scene( { teal: 3e-4, left: { green: 4e-4 } } );
   const glow = M.MLRGlowMeasure( s.image, W, H, Star(), Settings() );
   assert.ok( glow.ok, glow.reason );
   // the mean error of green against red, 110 to 240 px from the star
   const Green = o =>
   {
      const D = M.MLRGlowChange( Item( glow, o ), Whole );
      let e = 0, n = 0;
      for ( let y = 0; y < H; ++y )
         for ( let x = 0; x < W; ++x )
         {
            const r = Math.hypot( x - X, y - Y );
            if ( r < 110 || r > 240 )
               continue;
            const q = y*W + x;
            e += (s.image[1][q] + D[1][q] - s.truth[1][q]) - (s.image[0][q] + D[0][q] - s.truth[0][q])/COLOUR[0];
            ++n;
         }
      return e/n;
   };
   const keep = Green( {} );
   const take = Green( { nebula: 0 } );
   assert.ok( Math.abs( keep ) < 5e-5, "kept: off by " + keep );
   assert.ok( take < keep - 5e-5, "taken: " + take + " against " + keep );
}, { slow: true } );

Test( "glow: Soft edge fades the correction out towards the reach; the middle stays as it is; nothing goes past the reach", () =>
{
   const { glow } = Uneven();
   const Sum = ( D, r1, r2 ) =>
   {
      let sum = 0;
      for ( let y = 0; y < H; ++y )
         for ( let x = 0; x < W; ++x )
         {
            const r = Math.hypot( x - X, y - Y )/glow.reach;
            if ( r >= r1 && r < r2 )
               sum += Math.abs( D[1][y*W + x] ) + Math.abs( D[0][y*W + x] );
         }
      return sum;
   };
   const [ hard, soft, softer ] = [ 0, 0.3, 0.6 ].map( edge => M.MLRGlowChange( Item( glow, { edge, green: 0 } ), Whole ) );
   assert.ok( Math.abs( Sum( soft, 0.2, 0.65 )/Sum( hard, 0.2, 0.65 ) - 1 ) < 1e-6 );
   assert.ok( Sum( soft, 0.8, 0.95 ) < 0.6*Sum( hard, 0.8, 0.95 ) );
   assert.ok( Sum( softer, 0.6, 0.8 ) < 0.8*Sum( soft, 0.6, 0.8 ) );
   assert.equal( Sum( hard, 1.01, 9 ), 0 );
} );

Test( "glow: Fade makes the glow weaker in the star's colour and leaves the star's middle", () =>
{
   const { glow } = Uneven();
   const D = M.MLRGlowChange( Item( glow, { amount: 0, green: 0, fade: 0.5 } ), Whole );
   const q = Math.round( Y )*W + Math.round( X ) - 150;
   assert.ok( D[1][q] < -5e-4, String( D[1][q] ) );
   for ( const c of [ 0, 2 ] )
      assert.ok( Math.abs( D[c][q]/D[1][q] - glow.colour[c] ) < 1e-6 );
   assert.ok( D.every( d => d[Math.round( Y )*W + Math.round( X )] === 0 ) );
} );

const Photo = o => Object.assign( { ok: true, reason: "", colour: [ 0.5, 1, 1.4 ], error: 0.04, by: "index", G: 2.7, index: -0.3, release: 4, stars: 90 }, o || {} );

/*
 * The colour (red and blue over green) of the light that an image, with D
 * added, loses from the ring at r1 to the one at r2 px from the star.
 */
function GlowColour( s, D, r1, r2 )
{
   const Ring = r => [ 0, 1, 2 ].map( c =>
   {
      const v = [];
      for ( let k = 0; k < 720; ++k )
      {
         const q = Math.round( Y + r*Math.sin( Math.PI*k/360 ) )*W + Math.round( X + r*Math.cos( Math.PI*k/360 ) );
         v.push( s.image[c][q] + D[c][q] );
      }
      return v.sort( ( a, b ) => a - b )[360];
   } );
   const [ a, b ] = [ Ring( r1 ), Ring( r2 ) ];
   return [ (a[0] - b[0])/(a[1] - b[1]), (a[2] - b[2])/(a[1] - b[1]) ];
}

Test( "glow: with the star's colour by photometry the glow takes it, softly from the star's middle on, green as before; nothing past the reach (D440)", () =>
{
   const s = Uneven();
   const Change = ( o, photo ) => M.MLRGlowChange( [ { glow: s.glow, settings: Settings( o ), photo } ], Whole );
   const before = Change( {}, null );
   const D = Change( {}, Photo() );
   for ( const [ r1, r2 ] of [ [ 45, 60 ], [ 60, 90 ], [ 90, 130 ], [ 130, 200 ] ] )
   {
      const [ was, is ] = [ before, D ].map( d => GlowColour( s, d, r1, r2 ) );
      assert.ok( Math.abs( was[0] - 0.65 ) < 0.05 && Math.abs( was[1] - 1.1 ) < 0.06, r1 + " px, from the glow: " + was.join( " " ) );
      assert.ok( Math.abs( is[0] - 0.5 ) < 0.05 && Math.abs( is[1] - 1.4 ) < 0.07, r1 + " px, by photometry: " + is.join( " " ) );
   }
   const half = GlowColour( s, Change( { photometry: 0.5 }, Photo() ), 60, 90 );
   assert.ok( Math.abs( half[0] - 0.575 ) < 0.03 && Math.abs( half[1] - 1.25 ) < 0.04, half.join( " " ) );
   assert.ok( D[1].every( ( v, q ) => v === before[1][q] ), "green moved" );
   // along a line from the star: nothing in the middle, no step, nothing past the reach
   const from = s.glow.light.from*s.glow.G.b;
   assert.ok( from < s.glow.core && from > 14, "from " + from + ", core " + s.glow.core );
   let last = 0;
   for ( let x = 0; x < W - X; ++x )
   {
      const q = Math.round( Y )*W + Math.round( X ) + x;
      const v = D[2][q] - before[2][q];
      const light = M.MLRGlowProfileAt( s.glow.light.s, (x - from)/2 )*0.3;
      if ( x < from - 1 || x > s.glow.reach + 1 )
         assert.equal( v, 0, x + " px" );
      else if ( x > from + 1 )
         assert.ok( v >= 0 && Math.abs( v - last ) < 0.25*light + 1e-5, x + " px: from " + last + " to " + v );
      last = v;
   }
} );

Test( "glow: which colour is taken: what Go by names keeps its light; From the glow, and photometry that failed or is in doubt, change nothing and say why (D441)", () =>
{
   const { glow } = Uneven();
   // rows through the star: every distance from it, in a small part of the time of the whole image
   const rows = { x0: 0, y0: Math.round( Y ) - 20, width: W, height: 41, scale: 1 };
   const Change = ( o, photo, where ) => M.MLRGlowChange( [ { glow, settings: Settings( o ), photo } ], where || rows );
   const Same = ( a, b ) => a.every( ( d, c ) => d.every( ( v, q ) => v === b[c][q] ) );
   const plain = M.MLRGlowChange( Item( glow, {} ), rows );
   assert.ok( Same( Change( { star: "glow" }, Photo(), Whole ), M.MLRGlowChange( Item( glow, {} ), Whole ) ), "From the glow" );
   assert.ok( Same( Change( { photometry: 0 }, Photo() ), plain ), "Photometry 0" );
   const Why = ( photo, o ) => { const t = M.MLRGlowTarget( glow, Settings( o ), photo ); return t.photometric ? "photometric" : t.why; };
   for ( const [ photo, text ] of [ [ null, /not looked for/ ], [ { ok: false, reason: "this image has no astrometric solution" }, /no astrometric solution/ ],
                                    [ Photo( { index: 2.5 } ), /very red/ ], [ Photo( { error: 0.3 } ), /30 %/ ], [ Photo( { colour: [ 1.6, 1, 0.4 ] } ), /too far/ ] ] )
   {
      assert.match( Why( photo ), text );
      assert.ok( Same( Change( {}, photo ), plain ), String( text ) );
      assert.match( M.MLRGlowColourText( glow, Settings(), photo ), /^Photometric star colour not used: .*Star colour from the glow/ );
   }
   for ( const o of [ { index: 2.5 }, { error: 0.3 }, { colour: [ 1.6, 1, 0.4 ] } ] )
      assert.equal( Why( Photo( o ), { star: "gaia" } ), "photometric", JSON.stringify( o ) );
   assert.equal( Why( Photo(), { star: "glow" } ), "" );
   assert.match( M.MLRGlowColourText( glow, Settings(), Photo() ), /^Photometric star colour, by Gaia DR4 \(G 2\.7, BP-RP -0\.30\): red 0\.50, green 1, blue 1\.40\. The glow had red 0\.6/ );
   assert.match( M.MLRGlowColourShort( glow, Settings(), Photo( { release: 3 } ) ), /^Photometric star colour \(Gaia DR3\)\.$/ );
   assert.match( M.MLRGlowDetails( "S1", glow, Settings(), Photo() ).join( "\n" ), /too strong in red and \d+ % too weak in blue[^]*Uncertainty about 4 %/ );
   // the light of the colour that is gone by, or of all three, stays
   const q = 20*W + Math.round( X ) + 70;
   const Light = follow => { const [ a, b ] = [ Change( { follow }, Photo() ), Change( { follow }, null ) ]; return [ 0, 1, 2 ].map( c => a[c][q] - b[c][q] ); };
   const [ red, green, blue, all ] = [ "red", "green", "blue", "all" ].map( Light );
   assert.ok( Math.abs( red[0] ) < 1e-9 && red[1] > 1e-5 && Math.abs( green[1] ) < 1e-9 && green[0] < -1e-5 && green[2] > 1e-5, red + " / " + green );
   assert.ok( Math.abs( blue[2] ) < 1e-9 && blue[1] < -1e-5 && Math.abs( all[0] + all[1] + all[2] ) < 1e-8, blue + " / " + all );
   // faded away whole, nothing of the glow is left to be coloured
   const [ gone, own ] = [ Change( { fade: 1 }, Photo() ), Change( { fade: 1 }, null ) ];
   assert.ok( [ 0, 2 ].every( c => Math.abs( gone[c][q] - own[c][q] ) < 0.2*Math.abs( green[c] ) ), "faded" );
} );

Test( "glow: an icon keeps what photometry found, and nothing else of it (D442)", () =>
{
   const { glow } = Uneven();
   const Row = photo => ( { x: 5, y: 6, used: true, glow, star: null, settings: Settings( { star: "gaia", photometry: 0.8 } ), photo } );
   const [ a, b, c, d ] = Plain( M.MLRGlowRowsRead( M.MLRGlowRowsText( [ Row( Photo( { path: "D:/x.xisf" } ) ), Row( { ok: false, reason: "a file" } ), Row( null ), Row( Photo( { colour: [ 1, 1, "x" ] } ) ) ] ) ) );
   assert.deepEqual( a.photo, Plain( Photo() ) );
   assert.ok( Math.abs( a.own[0] - glow.colour[0] ) < 1e-6 && a.settings.star === "gaia" && a.settings.photometry === 0.8 );
   assert.ok( b.photo.ok === false && !JSON.stringify( b ).includes( "a file" ) );
   assert.ok( c.photo === null && d.photo === null );
   assert.deepEqual( [ Settings( { star: "x", photometry: 3 } ).star, Settings( { photometry: 3 } ).photometry ], [ "auto", 1 ] );
} );

Test( "glow: the settings keep their limits; the stars of an icon come back with their ghosts; other text gives none", () =>
{
   assert.deepEqual( Plain( Settings( { amount: 7, reach: 3, follow: "x", band: 0, green: -1, fade: "a" } ) ),
                     Object.assign( Plain( Settings() ), { amount: 1, reach: 50, band: true, green: 0 } ) );
   const star = { x: 10, y: 20, exact: true, disc: 300, channels: [ { ghosts: [ { x: 1, y: 2, R: 300, hole: 0.4, light: 1e-3, sigma: 1e-5, removed: true, name: "a file" } ], removed: true }, null, null ] };
   const rows = [ { x: 10.123, y: 20, used: true, glow: {}, star, settings: Settings( { reach: 400, follow: "red" } ) }, { x: 1, y: 1, used: false, glow: null, star: null, settings: Settings() } ];
   const text = M.MLRGlowRowsText( rows );
   assert.ok( !text.includes( "a file" ) );
   const back = Plain( M.MLRGlowRowsRead( text ) );
   assert.equal( back.length, 1 );
   assert.deepEqual( [ back[0].x, back[0].settings.reach, back[0].settings.follow, back[0].star.channels[0].ghosts[0].R, back[0].star.channels[1] ], [ 10.12, 400, "red", 300, null ] );
   for ( const bad of [ "", "{}", "null", "[1, null, {\"x\":\"a\"}]" ] )
      assert.equal( M.MLRGlowRowsRead( bad ).length, 0, bad );
} );

Test( "glow model: After is Before with the change; with the star white its own glow is grey, and a leftover of green shows", () =>
{
   const s = Uneven();
   const model = new M.MLRGlowModel( { channels: s.image, width: W, height: H } );
   model.setItems( Item( s.glow, { green: 0 } ) );
   model.white = s.glow.colour;
   const T = model.tile( Math.round( X ) + 150, Math.round( Y ) - 5, 12, 12, 1 );
   const D = M.MLRGlowChange( model.items, T.tile );
   const A = model.planes( T, "After" );
   assert.ok( Math.abs( A[1][5] - T.B[1][5] - D[1][5] ) < 1e-9 );
   const Cast = view =>
   {
      const out = model.renderARGB( T, view, new Uint32Array( 144 ), { slider: 25, channel: -1, balance: "star", colours: 1 } );
      const p = [ 0, 0, 0 ];
      for ( const v of out )
         [ 16, 8, 0 ].forEach( ( b, k ) => p[k] += ((v >>> b) & 255)/144 );
      return p;
   };
   const b = Cast( "Before" );
   const a = Cast( "After" );
   assert.ok( b[1] - (b[0] + b[2])/2 > 3*Math.abs( a[1] - (a[0] + a[2])/2 ), b.join( " " ) + " / " + a.join( " " ) );
} );
