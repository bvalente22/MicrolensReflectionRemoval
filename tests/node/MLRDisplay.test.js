// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRDisplay.test.js - Released 2026-11-30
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
 * Tests of the preview display arithmetic of design section 7.19
 * (MLRDisplay.js, milestone M10): the presets and the slider schedule,
 * monotone contrast, Auto against PixInsight's auto-stretch formula, the
 * zoom ladder, zoom about the pointer, the fit view, the nudge step, block
 * means, and the faint-lattice display-contrast test of the M10 row of
 * design section 12 on obstructedVanes.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const D = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRDisplay.js" ) ).context;

/*
 * Statistics of a plain Gaussian-like sky: med 0.01, sigma 0.0005.
 */
function PlainStats( nc )
{
   const one = { med0: 0.01, sigma0: 0.0005, med1: 0.01, sigma1: 0.0002, sBar: 0.01, count: 1000 };
   const out = [];
   for ( let c = 0; c < (nc || 1); ++c )
      out.push( Object.assign( {}, one ) );
   return { channels: out };
}

Test( "MLRDisplay: the presets sit at their stops with the values of design 7.19", () =>
{
   const names = D.MLR_DISPLAY_PRESETS.map( p => p.name ).join( "," );
   assert.equal( names, "Linear,Auto,Boosted,Strong,Extreme" );
   for ( const p of D.MLR_DISPLAY_PRESETS )
   {
      const s = D.MLRDisplaySetting( p.slider );
      assert.equal( s.preset, p.name );
      assert.equal( s.w, p.w );
      if ( p.c !== null && p.slider > 25 )
      {
         Near( s.c, p.c, 1e-12, p.name + " c" );
         Near( s.B, p.B, 1e-12, p.name + " B" );
      }
   }
   // Linear is the identity
   const m0 = D.MLRDisplayMapping( PlainStats( 3 ), D.MLRDisplaySetting( 0 ), false );
   for ( const m of m0 )
   {
      assert.equal( m.c0, 0 );
      assert.equal( m.m, 0.5 );
   }
   for ( const x of [ 0, 0.001, 0.3, 0.999, 1 ] )
      assert.equal( D.MLRDisplayMapValue( x, 0, m0[0] ), x );
   // Auto at 25; flatten rises from Boosted (0) to Strong (1)
   assert.equal( D.MLRDisplaySetting( 50 ).w, 0 );
   Near( D.MLRDisplaySetting( 62.5 ).w, 0.5, 1e-12, "w half way" );
   assert.equal( D.MLRDisplaySetting( 75 ).w, 1 );
   assert.equal( D.MLRDisplaySetting( 100 ).w, 1 );
   // |c| geometric between Strong and Extreme
   Near( D.MLRDisplaySetting( 87.5 ).c, -Math.sqrt( 0.6*0.3 ), 1e-12, "geometric c" );
   Near( D.MLRDisplaySetting( 87.5 ).B, 0.75, 1e-12, "B linear" );
} );

Test( "MLRDisplay: Auto is PixInsight's auto-stretch (c0 = med - 2.8 sigma, m = MTF( 0.25, med - c0 ))", () =>
{
   const st = { channels: [ { med0: 0.0123, sigma0: 0.00042, med1: 0.0123, sigma1: 0.0003, sBar: 0, count: 1 },
                            { med0: 0.0101, sigma0: 0.00031, med1: 0.0101, sigma1: 0.0002, sBar: 0, count: 1 },
                            { med0: 0.0089, sigma0: 0.00055, med1: 0.0089, sigma1: 0.0004, sBar: 0, count: 1 } ] };
   function MTF( m, x )
   {
      return (m - 1)*x/((2*m - 1)*x - m);
   }
   const unlinked = D.MLRDisplayMapping( st, D.MLRDisplaySetting( 25 ), false );
   for ( let c = 0; c < 3; ++c )
   {
      const s = st.channels[c];
      const c0 = s.med0 - 2.8*s.sigma0;
      Near( unlinked[c].c0, c0, 1e-15, "c0 channel " + c );
      Near( unlinked[c].m, MTF( 0.25, s.med0 - c0 ), 1e-15, "m channel " + c );
      // the median is displayed near the target background
      Near( D.MLRDisplayMapValue( s.med0, 0, unlinked[c] ), 0.25, 0.01, "median at 0.25" );
   }
   const linked = D.MLRDisplayMapping( st, D.MLRDisplaySetting( 25 ), true );
   const med = (0.0123 + 0.0101 + 0.0089)/3;
   const sigma = (0.00042 + 0.00031 + 0.00055)/3;
   for ( let c = 0; c < 3; ++c )
   {
      Near( linked[c].c0, med - 2.8*sigma, 1e-15, "linked c0" );
      Near( linked[c].m, MTF( 0.25, med - (med - 2.8*sigma) ), 1e-15, "linked m" );
   }
   // MTF is an involution in its parameter: MTF( MTF( B, x ), x ) = B
   for ( const B of [ 0.25, 0.75 ] )
      for ( const x of [ 0.001, 0.02, 0.4 ] )
         Near( D.MLRDisplayMTF( D.MLRDisplayMTF( B, x ), x ), B, 1e-12, "involution" );
} );

Test( "MLRDisplay: contrast at the sky rises along the slider (strictly at the stops); the fine setting clamps", () =>
{
   /*
    * Between Auto and Boosted the schedule of design 7.19 (|c| geometric, B
    * linear) peaks about 3 % above Boosted near slider 45, since the gain
    * B ( 1 - B )/|c| is largest at B = 0.5; elsewhere it rises. So: strictly
    * rising over the stops, and never falling by more than 5 % between them.
    */
   const st = PlainStats( 1 );
   let last = -1;
   let lastStop = -1;
   for ( let v = 0; v <= 100; v += 5 )
   {
      const map = D.MLRDisplayMapping( st, D.MLRDisplaySetting( v ), false )[0];
      // the gain about the sky: the display difference of +/- sigma/4, at the
      // flattened location when w > 0
      const loc = D.MLRDisplayLocation( st.channels[0], map.w );
      const g = D.MLRDisplayMapValue( loc.med + loc.sigma/4, st.channels[0].sBar, map ) -
                D.MLRDisplayMapValue( loc.med - loc.sigma/4, st.channels[0].sBar, map );
      assert.ok( g > 0.95*last - 1e-12, "slider " + v + ": gain " + g + " after " + last );
      last = g;
      if ( v % 25 === 0 )
      {
         assert.ok( g > lastStop, "stop " + v + ": gain " + g + " after " + lastStop );
         lastStop = g;
      }
   }
   const fine = D.MLRDisplayCustomSetting( 0, 1, 2 );
   assert.equal( fine.c, -0.05 );
   assert.equal( fine.B, 0.95 );
   assert.equal( fine.w, 1 );
   assert.ok( fine.custom );
} );

Test( "MLRDisplay: the zoom ladder of 9576 x 6388 in 798 x 532 is fit, 1:8, 1:5, 1:1.7, 1:1, 2:1, 4:1", () =>
{
   const bO = D.MLRDisplayOverviewFactor( 9576, 6388 );
   assert.equal( bO, 5 );
   const L = D.MLRDisplayZoomLadder( 9576, 6388, 798, 532, bO );
   assert.equal( L.length, 7, L.join( ", " ) );
   Near( L[0], Math.min( 798/9576, 532/6388 ), 1e-15, "fit" );
   const want = [ 1/8, 1/5, 3/5, 1, 2, 4 ];
   for ( let i = 0; i < want.length; ++i )
      Near( L[i + 1], want[i], 1e-15, "level " + (i + 1) );
   // steps stop at fit and at 4:1
   assert.equal( D.MLRDisplayZoomStep( L, L[0], -1 ), L[0] );
   assert.equal( D.MLRDisplayZoomStep( L, 4, 1 ), 4 );
   assert.equal( D.MLRDisplayZoomStep( L, 1, 1 ), 2 );
   // a small image: fit above 1:1
   const S = D.MLRDisplayZoomLadder( 300, 200, 798, 532, 1 );
   Near( S[0], 2.66, 0.01, "small fit" );
   assert.deepEqual( Array.from( S.slice( 1 ) ), [ 4 ] );
} );

Test( "MLRDisplay: a wheel step keeps the image point under the pointer; the fit view is restored exactly", () =>
{
   const W = 9576;
   const H = 6388;
   const vw = 798;
   const vh = 532;
   const L = D.MLRDisplayZoomLadder( W, H, vw, vh, 5 );
   const fit = D.MLRDisplayFitView( W, H, vw, vh, L );
   let checked = 0;
   for ( let i = 0; i < L.length - 1; ++i )
      for ( const [ px, py ] of [ [ 100, 80 ], [ 399, 266 ], [ 700, 500 ] ] )
      {
         // a view at level i centred on the middle of the frame
         const v0 = D.MLRDisplayClampView( { scale: L[i], ox: W/2 - vw/2/L[i], oy: H/2 - vh/2/L[i] }, W, H, vw, vh );
         const p = D.MLRDisplayViewportToImage( v0, px, py );
         const v1 = D.MLRDisplayZoomAbout( v0, W, H, vw, vh, px, py, L[i + 1] );
         const q = D.MLRDisplayImageToViewport( v1, p.x, p.y );
         // unless an edge stops the scroll (or the image is centred)
         const free = v1.ox > 0 && v1.oy > 0 && v1.ox < W - vw/L[i + 1] && v1.oy < H - vh/L[i + 1];
         if ( free )
         {
            Near( q.x, px, 1, "x at level " + i );
            Near( q.y, py, 1, "y at level " + i );
            ++checked;
         }
      }
   assert.ok( checked >= 10, checked + " free cases" );
   // zoom in about a corner, then back to fit: the opening view exactly
   let v = fit;
   for ( let k = 0; k < 4; ++k )
      v = D.MLRDisplayZoomAbout( v, W, H, vw, vh, 50, 60, D.MLRDisplayZoomStep( L, v.scale, 1 ) );
   const back = D.MLRDisplayFitView( W, H, vw, vh, L );
   assert.deepEqual( back, fit );
   // the round trip of coordinates
   const p = D.MLRDisplayImageToViewport( v, 1234.25, 2345.5 );
   const q = D.MLRDisplayViewportToImage( v, p.x, p.y );
   Near( q.x, 1234.25, 1e-9, "x round trip" );
   Near( q.y, 2345.5, 1e-9, "y round trip" );
} );

Test( "MLRDisplay: the nudge step is one screen pixel in image px, never below 0.25", () =>
{
   assert.equal( D.MLRDisplayNudgeStep( 1 ), 1 );
   assert.equal( D.MLRDisplayNudgeStep( 2 ), 0.5 );
   assert.equal( D.MLRDisplayNudgeStep( 4 ), 0.25 );
   assert.equal( D.MLRDisplayNudgeStep( 8 ), 0.25 );
   Near( D.MLRDisplayNudgeStep( 1/5 ), 5, 1e-12, "1:5" );
   assert.equal( D.MLRDisplayTileScale( 1/5 ), 5 );
   assert.equal( D.MLRDisplayTileScale( 3/5 ), 2 );
   assert.equal( D.MLRDisplayTileScale( 2 ), 1 );
} );

Test( "MLRDisplay: the arrow keys' fixed steps (the owner, 2026-12-03): 1 px, Shift 10, Ctrl 0.1 (Ctrl wins); the 0.1 px grid", () =>
{
   assert.equal( D.MLRDisplayKeyStep( false, false ), 1 );
   assert.equal( D.MLRDisplayKeyStep( true, false ), 10 );
   assert.equal( D.MLRDisplayKeyStep( false, true ), 0.1 );
   assert.equal( D.MLRDisplayKeyStep( true, true ), 0.1 );
   // tenth steps add up exactly on the grid, both ways, through zero
   let v = 0;
   for ( let k = 0; k < 37; ++k )
      v = D.MLRDisplayKeyGrid( v + 0.1 );
   assert.equal( v, 3.7 );
   for ( let k = 0; k < 50; ++k )
      v = D.MLRDisplayKeyGrid( v - 0.1 );
   assert.equal( v, -1.3 );
   assert.equal( D.MLRDisplayKeyGrid( 0.30000000000000004 ), 0.3 );
   assert.ok( Object.is( D.MLRDisplayKeyGrid( -0.04 ), 0 ), "never -0" );
   // a value off the grid (a drag) lands on it at the next key
   assert.equal( D.MLRDisplayKeyGrid( 1.2345 + 1 ), 2.2 );
} );

Test( "MLRDisplay: block means, with partial blocks at the edges and on a tile", () =>
{
   const W = 7;
   const H = 5;
   const a = new Float32Array( W*H );
   for ( let i = 0; i < a.length; ++i )
      a[i] = i;
   const m = D.MLRDisplayBlockMeans( a, W, H, 3 );
   assert.equal( m.length, 3*2 );
   // block (0,0): rows 0..2, columns 0..2
   Near( m[0], (0 + 1 + 2 + 7 + 8 + 9 + 14 + 15 + 16)/9, 1e-5, "full block" );
   // block (2,1): rows 3..4, column 6
   Near( m[5], (27 + 34)/2, 1e-5, "partial block" );
   const t = D.MLRDisplayBlockMeans( a, W, H, 3, { x0: 1, y0: 1, width: 2, height: 1 } );
   assert.equal( t[0], m[4] );
   assert.equal( t[1], m[5] );
} );

Test( "MLRDisplay: the render writes opaque grey or RGB pixels; Removed is linear", () =>
{
   const planes = [ Float32Array.from( [ 0, 0.5, 1, 2 ] ) ];
   const out = new Uint32Array( 4 );
   D.MLRDisplayRenderARGB( planes, null, [ { c0: 0, m: 0.5, w: 0, sBar: 0 } ], 4, 1, out );
   assert.deepEqual( Array.from( out ), [ 0xff000000, 0xff808080, 0xffffffff, 0xffffffff ] );
   D.MLRDisplayRenderARGB( planes, null, null, 4, 1, out, { linearRange: [ 0, 2 ] } );
   assert.deepEqual( Array.from( out ), [ 0xff000000, 0xff404040, 0xff808080, 0xffffffff ] );
   const rgb = [ Float32Array.from( [ 1 ] ), Float32Array.from( [ 0 ] ), Float32Array.from( [ 0.5 ] ) ];
   const one = new Uint32Array( 1 );
   D.MLRDisplayRenderARGB( rgb, null, [ 0, 1, 2 ].map( () => ( { c0: 0, m: 0.5, w: 0, sBar: 0 } ) ), 1, 1, one );
   assert.equal( one[0], 0xffff0080 );
} );

// ----------------------------------------------------------------------------
// The faint lattice (design 12, M10 row)
// ----------------------------------------------------------------------------

let s_faint = null;

/*
 * obstructedVanes at its default scale, its true lattice layer, the fitted
 * sky model as S, and the display statistics (the dialog's own path, with
 * the overview factor of the frame).
 */
function FaintFixture()
{
   if ( s_faint !== null )
      return s_faint;
   const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
   const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
   const scene = S.MLRStandardScene( "obstructedVanes", { keepLayers: false } );
   const W = scene.width;
   const H = scene.height;
   const maps = P.MLRBuildMaps( scene.composite, W, H, 2 );
   const sky = P.MLRLocateSkyModels( maps )[0];
   const before = scene.composite[0];
   const lattice = scene.latticeArtifact[0];
   const smooth = new Float32Array( W*H );
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
         smooth[y*W + x] = P.MLRSkyModelValue( sky, x, y );
   const star = scene.truth.star;
   const cores = [ { x: star.x, y: star.y, rCore: star.rCore } ];
   const stats = D.MLRDisplayStatistics( [ before ], W, H, { smooth: [ smooth ], cores } );
   // the lattice's pixels: above a quarter of its peak, outside rCore
   let peak = 0;
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
         if ( Math.hypot( x - star.x, y - star.y ) > star.rCore )
            peak = Math.max( peak, lattice[y*W + x] );
   const where = [];
   let sum = 0;
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         const q = y*W + x;
         if ( Math.hypot( x - star.x, y - star.y ) > star.rCore && lattice[q] > 0.25*peak )
         {
            where.push( q );
            sum += lattice[q];
         }
      }
   s_faint = { scene, W, H, before, lattice, smooth, stats, where, peak, cores,
               level: sum/where.length/scene.truth.skyLevel[0] };
   return s_faint;
}

/*
 * The mean display contrast in 8-bit levels of the lattice scaled by f:
 * D( Before' ) - D( Before' - f L ), Before' = Before - ( 1 - f ) L.
 */
function LatticeContrast( F, map, f )
{
   let sum = 0;
   for ( const q of F.where )
   {
      const b = F.before[q] - (1 - f)*F.lattice[q];
      sum += 255*(D.MLRDisplayMapValue( b, F.smooth[q], map ) - D.MLRDisplayMapValue( b - f*F.lattice[q], F.smooth[q], map ));
   }
   return sum/F.where.length;
}

Test( "MLRDisplay: the faint lattice of obstructedVanes shows at Strong and Extreme, not at Auto (design 12, M10)", () =>
{
   const F = FaintFixture();
   const contrast = {};
   for ( const p of D.MLR_DISPLAY_PRESETS )
      contrast[p.name] = LatticeContrast( F, D.MLRDisplayMapping( F.stats, D.MLRDisplaySetting( p.slider ), false )[0], 1 );
   const note = Object.keys( contrast ).map( k => k + " " + contrast[k].toFixed( 1 ) ).join( ", " ) +
                " (lattice mean " + (100*F.level).toFixed( 2 ) + " % of sky)";
   assert.ok( contrast.Auto < 5, "Auto " + note );
   assert.ok( contrast.Strong >= 30, "Strong " + note );
   assert.ok( contrast.Extreme >= 30, "Extreme " + note );
   assert.ok( contrast.Linear < contrast.Auto && contrast.Auto < contrast.Boosted && contrast.Boosted < contrast.Strong,
              "rising " + note );
   // the lattice at 0.2 % of sky
   const f = 0.002/F.level;
   for ( const name of [ "Strong", "Extreme" ] )
   {
      const p = D.MLR_DISPLAY_PRESETS.find( q => q.name === name );
      const c = LatticeContrast( F, D.MLRDisplayMapping( F.stats, D.MLRDisplaySetting( p.slider ), false )[0], f );
      assert.ok( c >= 20, name + " at 0.2 % of sky: " + c.toFixed( 1 ) + "; " + note );
   }
   // at most 45 % of the statistics pixels black at Extreme
   const map = D.MLRDisplayMapping( F.stats, D.MLRDisplaySetting( 100 ), false )[0];
   let black = 0;
   let count = 0;
   const star = F.scene.truth.star;
   for ( let y = 0; y < F.H; ++y )
      for ( let x = 0; x < F.W; ++x )
      {
         const q = y*F.W + x;
         const v = F.before[q];
         if ( !(v > 0 && v < 1) || Math.hypot( x - star.x, y - star.y ) <= star.rCore )
            continue;
         ++count;
         if ( D.MLRDisplayMapValue( v, F.smooth[q], map ) <= 0 )
            ++black;
      }
   assert.ok( black <= 0.45*count, (100*black/count).toFixed( 1 ) + " % black at Extreme" );
   return note + "; " + (100*black/count).toFixed( 1 ) + " % black at Extreme";
} );

// ----------------------------------------------------------------------------
// EOF MLRDisplay.test.js - Released 2026-11-30
