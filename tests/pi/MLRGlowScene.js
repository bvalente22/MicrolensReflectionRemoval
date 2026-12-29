// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight tests (not shipped)
// ----------------------------------------------------------------------------
// MLRGlowScene.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.18
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The made-up colour image of MLR FixStarGlow's tests (MLRGlowTests.js) and of
 * its guide's figures (tools/glow-figures.js).
 */

#ifndef __MLRGlowScene_js
#define __MLRGlowScene_js

/*
 * The made-up scene: a star of colour (0.7, 1, 1.05), a sky with a slope and
 * noise, and a ring of green left between the hole and the edge of a ghost.
 */
const GW = 1200, GH = 1000, GX = 640, GY = 470, GR = 300;
const COLOUR = [ 0.7, 1, 1.05 ];

function Plane( c )
{
   const a = new Float32Array( GW*GH );
   let seed = 12345 + 777*c;
   const Noise = () =>
   {
      seed = (seed*1103515245 + 12345) & 0x7fffffff;
      return seed/0x7fffffff - 0.5;
   };
   for ( let y = 0; y < GH; ++y )
      for ( let x = 0; x < GW; ++x )
      {
         const r = Math.hypot( x - GX, y - GY );
         const g = Math.hypot( x - GX + 25, y - GY - 15 );
         let v = [ 0.0012, 0.001, 0.0009 ][c] + 1e-7*[ 3, 1, 2 ][c]*x + 4e-5*(Noise() + Noise() + Noise());
         v += COLOUR[c]*(1.2*Math.exp( -r*r/(2*9*9) ) + 0.35/(1 + Math.pow( r/12, 2 )));
         if ( c === 1 )
            v += 3e-4/(1 + Math.exp( (g - GR)/4 ))/(1 + Math.exp( (0.42*GR - g)/4 ));
         a[y*GW + x] = Math.min( 1, v );
      }
   return a;
}

function NewWindow( id, planes )
{
   const w = new ImageWindow( GW, GH, planes.length, 32, true, planes.length > 1, id );
   w.mainView.beginProcess( UndoFlag_NoSwapFile );
   for ( let c = 0; c < planes.length; ++c )
      w.mainView.image.setSamples( planes[c], new Rect( GW, GH ), c );
   w.mainView.endProcess();
   return w;
}

/*
 * The three corrected images with their notes, and the colour image made
 * of them. plane: what makes the samples of a colour (Plane() when it is not
 * given). Returns { colour, parts }.
 */
function Scene( prefix, plane )
{
   const parts = [ "R", "G", "B" ].map( ( f, c ) =>
   {
      const w = NewWindow( prefix + f + "_mlr", [ (plane !== undefined) ? plane( c ) : Plane( c ) ] );
      w.keywords = [ new FITSKeyword( "FILTER", "'" + f + "'", "" ), new FITSKeyword( "OBJECT", "'Test'", "" ) ];
      MLRSetJSONProperty( w.mainView, "MLR:Sources", [ { id: "S1", x: GX, y: GY, lattices: [ { accepted: true, discRadius: GR } ] } ] );
      MLRSetJSONProperty( w.mainView, "MLR:Ghost", [ { id: "S1G1", cx: GX - 25, cy: GY + 15, R0: GR, epsilon: 0.42, perChannel: [ { amplitude: 1e-3 } ], selected: true } ] );
      MLRSetJSONProperty( w.mainView, "MLR:Adjust", { stacks: { "S1#1": { edges: { ghosts: { G1: { sigma: (c === 1) ? 3e-4 : 5e-5, amounts: [ 1e-3 ] } } } } } } );
      return w;
   } );
   const P = new ChannelCombination;
   P.colorSpace = ChannelCombination.RGB;
   P.channels = parts.map( w => [ true, w.mainView.id ] );
   P.executeGlobal();
   const colour = ImageWindow.activeWindow;
   return { colour, parts };
}

function Close( windows )
{
   for ( const w of windows )
      if ( !w.isNull )
         w.forceClose();
}

#endif   // __MLRGlowScene_js

// ----------------------------------------------------------------------------
// EOF MLRGlowScene.js - Released 2026-12-29
// ----------------------------------------------------------------------------
