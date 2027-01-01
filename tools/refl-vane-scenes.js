// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js development tooling (not shipped)
// ----------------------------------------------------------------------------
// refl-vane-scenes.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.44
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The drawn scenes of the vane amount (design 9.1, revision 8.19; M11l), for
 * tests/node/MLRReflVaneSuggest.test.js and the reflVaneNulls mode of
 * tools/calibrate-second-pass.js. A scene is drawn as
 * MLRReflectionScenes.test.js draws its own: the renderer's lattice layer
 * with the values to be found written into the reflections' entries, a flat
 * sky and white noise, and in some scenes smooth bright structure; the
 * lattice handed to the analysis has no values, so no fit is under test.
 *
 * The full scene (size 2400): discs of 300 px with a hole of 0.45, the eight
 * first-order discs (two classes), shadows at 40.8 and 130.65 degrees of
 * half-width 0.03 and a depth of 0.35 to 0.65 by seed, analysed on a grid of
 * 4 px. A smaller size scales the lattice with it, and the grid with it down
 * to 3 px, so that a shadow keeps two grid cells or more of half-width.
 *
 * By seed, unless given: the depth; the pattern's turn (0.05 to 0.15 rad);
 * the noise, as the shadows' light in a grid cell over that cell's noise
 * (4, 1, 0.5 and 0.25 for seed / 4 modulo 4); smooth structure in half of
 * the scenes (seed / 16 odd: ten blobs 60 to 400 px wide, up to 3 times a
 * disc's brightness, of either sign); the star off the middle in a quarter
 * (seed modulo 4 = 3), so that two or three discs are cut by the frame.
 *
 * M11o (design 9.1, revision 8.21): the edge width may be given (R40's
 * scenes draw 8 px, two grid cells; 4 px when not given, as before), and a
 * removed ghost may be drawn about the star (R40's: 250 px, a hole of 0.45,
 * the lattice's edge width, as bright as the first order, its centre 6 px
 * right of and 4 px above the star), its values planted under its key.
 *
 * M11p (design 9.1, revision 8.22): R41's strong smooth structure, the
 * stand-in for nebula (structure "strong": 16 blobs of 30 to 250 px, 3 to
 * 15 times the first class's brightness, of either sign, in every scene),
 * the frame's own width and height (the lattice still scaled by size), the
 * lattice layer drawn in strips (strips: for a frame too large for one
 * layer), and the image itself in the scene, for the fine pass.
 */

"use strict";

var AMP = [ 0.004, 0.003 ];
var SKY = 0.01;
var KEYS = [ "1,0", "-1,0", "0,1", "0,-1", "1,1", "-1,1", "1,-1", "-1,-1" ];

function Rng( seed )
{
   let s = (seed*2654435761) % 2147483648;
   return () =>
   {
      s = (s*1103515245 + 12345) % 2147483648;
      return (s + 0.5)/2147483648;
   };
}

/*
 * Q: a core context holding MLRReflections.js (and so the renderer). o: {
 * seed, size (2400), snr, nebula, cut, depth, phi (by seed when not given),
 * mode ("common": the frame and the model have the shadows; "absent": the
 * model only; "none": neither), planted ({ key: entry } written into the
 * frame's reflections: vane, amount, ...), noise (false: none), mask
 * (true: the model's shadows in mask mode), holes ([ { x, y, r } ]: circles
 * of the frame set to 0, which the analysis leaves out), star ({ x, y } on
 * the 2400 px frame: the star placed there, cut or not), edgeWidth (px on
 * the 2400 px frame, scaled with it; 4 px, not scaled, when not given),
 * ghost (true: a removed ghost drawn and handed to the analysis), patches
 * ([ { x, y, r, value } ] on the 2400 px frame: discs of the frame raised
 * by value, a star's core where the analysis does not expect one), align
 * ({ "m,n": { tx, ty, outer, hole } }: a fitted alignment, D32, on the
 * lattice drawn and handed to the analysis alike), structure ("strong":
 * R41's blobs in place of the nebula's), structureAmp (3), width, height
 * (the frame's, px; size when not given), strips (true: the layer drawn
 * 256 rows at a time) }. Returns { maps, result, planted, depth, snr,
 * nebula, cut, phi, star, factor, ghostKey (the ghost's reflection key, or
 * null), image ({ channels: [ the frame ], width, height }: what the
 * analysis's options.image takes) }.
 */
function DrawnScene( Q, o )
{
   o = o || {};
   const seed = (o.seed !== undefined) ? o.seed : 1;
   const U = Rng( seed );
   const size = o.size || 2400;
   const k = size/2400;
   const factor = Math.max( 3, Math.round( 4*k ) );
   const depth0 = 0.35 + 0.30*U();
   const phi0 = 0.05 + 0.10*U();
   const depth = (o.depth !== undefined) ? o.depth : depth0;
   const phi = (o.phi !== undefined) ? o.phi : phi0;
   const cut = (o.cut !== undefined) ? o.cut : (seed % 4) === 3;
   const sx = 700 + 200*U();
   const sy = 1200 + 100*(U() - 0.5);
   const cx = 1200 + 40*(U() - 0.5);
   const cy = 1200 + 40*(U() - 0.5);
   const star = (o.star !== undefined) ? { x: k*o.star.x, y: k*o.star.y } : (cut ? { x: k*sx, y: k*sy } : { x: k*cx, y: k*cy });
   const snr = (o.snr !== undefined) ? o.snr : [ 4, 1, 0.5, 0.25 ][Math.floor( seed/4 ) % 4];
   const strong = o.structure === "strong";
   const nebula = strong || ((o.nebula !== undefined) ? o.nebula : (Math.floor( seed/16 ) % 2) === 1);
   const mode = o.mode || "common";
   const vanes = { anglesDeg: [ 40.8, 130.65 ], width: 0.03, depth, flank: 0, mode: "model" };
   const edgeWidth = (o.edgeWidth !== undefined) ? k*o.edgeWidth : 4;
   const base = { K: 4000*k, s: 0.165, discRadius: 300*k, epsilon: 0.45, phi, maxOrder: 1, gradient: 0, edgeWidth,
                  star: { x: star.x, y: star.y, rCore: 0 }, patternCentre: { x: star.x, y: star.y }, accepted: true, sourceId: "S1",
                  perChannel: [ { channel: 0, amplitudes: Float64Array.from( AMP ), accepted: true } ] };
   if ( o.align !== undefined )
      base.interior = { align: o.align };
   const modelVanes = (mode === "none") ? null : ((o.mask === true) ? Object.assign( {}, vanes, { mode: "mask" } ) : vanes);
   const model = Object.assign( {}, base, { vanes: modelVanes } );
   const image = Object.assign( {}, base, { vanes: (mode === "none" || mode === "absent") ? null : vanes } );
   const planted = o.planted || {};
   const FW = (o.width !== undefined) ? o.width : size;
   const FH = (o.height !== undefined) ? o.height : size;
   // M11o: a removed ghost about the star
   const ghost = (o.ghost === true) ?
                 { id: "S1G1", sourceId: "S1", R0: 250*k, centre: { x: star.x + 6*k, y: star.y - 4*k }, epsilon: 0.45, vanes: null,
                   gradient: 0, perChannel: [ { channel: 0, radius: 250*k, edgeWidth, amplitude: AMP[0], accepted: true } ],
                   selected: true, accepted: true, forced: false, enabled: true } : null;
   const plan = (ghost === null) ? Q.MLRRemovalPlan( [ image ], FW, FH, 1, { adjust: Q.MLRNewAdjust( { reflections: { S1: planted } } ) } ) :
                Q.MLRRemovalPlan( [ image ], FW, FH, 1, { adjust: Q.MLRNewAdjust( { reflections: { S1: planted } } ),
                                                         sources: [ { id: "S1", x: star.x, y: star.y, rCore: 0, ghosts: [ ghost ], halo: null } ] } );
   const Layer = tile =>
   {
      const layer = Q.MLRRenderLatticeLayer( plan, tile )[0];
      if ( ghost !== null )
      {
         const gl = Q.MLRRenderGhostLayer( plan, tile )[0];
         for ( let q = 0; q < layer.length; ++q )
            layer[q] += gl[q];
      }
      return layer;
   };
   // a cell's noise from the shadows' light in it: the depth times the
   // first class's brightness
   const sigmaPx = (o.noise === false) ? 0 : factor*depth*AMP[0]/snr;
   const img = new Float32Array( FW*FH );
   // (strips: the same draws in the same order, 256 rows at a time)
   const rows = (o.strips === true) ? 256 : FH;
   for ( let j0 = 0; j0 < FH; j0 += rows )
   {
      const h = Math.min( rows, FH - j0 );
      const layer = Layer( Q.MLRNewTile( 0, j0, FW, h, 1 ) );
      const base = j0*FW;
      for ( let q = 0; q < layer.length; q += 2 )
      {
         const r = sigmaPx*Math.sqrt( -2*Math.log( U() ) );
         const a = 2*Math.PI*U();
         img[base + q] = SKY + layer[q] + r*Math.cos( a );
         if ( q + 1 < layer.length )
            img[base + q + 1] = SKY + layer[q + 1] + r*Math.sin( a );
      }
   }
   if ( nebula )
      for ( let b = 0; b < (strong ? 16 : 10); ++b )
      {
         const x0 = FW*U();
         const y0 = FH*U();
         const sg = k*(strong ? 30 + 220*U() : 60 + 340*U());
         const peak = (U() < 0.5 ? -1 : 1)*AMP[0]*(strong ? ((o.structureAmp !== undefined) ? o.structureAmp : 3)*(1 + 4*U()) :
                                                            0.5 + 2.5*U());
         const i0 = Math.max( 0, Math.floor( x0 - 3*sg ) );
         const i1 = Math.min( FW - 1, Math.ceil( x0 + 3*sg ) );
         const j0 = Math.max( 0, Math.floor( y0 - 3*sg ) );
         const j1 = Math.min( FH - 1, Math.ceil( y0 + 3*sg ) );
         for ( let j = j0; j <= j1; ++j )
            for ( let i = i0; i <= i1; ++i )
               img[j*FW + i] += peak*Math.exp( -((i - x0)*(i - x0) + (j - y0)*(j - y0))/(2*sg*sg) );
      }
   for ( const h of (o.patches || []) )
      for ( let j = Math.max( 0, Math.floor( k*(h.y - h.r) ) ); j <= Math.min( FH - 1, Math.ceil( k*(h.y + h.r) ) ); ++j )
         for ( let i = Math.max( 0, Math.floor( k*(h.x - h.r) ) ); i <= Math.min( FW - 1, Math.ceil( k*(h.x + h.r) ) ); ++i )
            if ( (i - k*h.x)*(i - k*h.x) + (j - k*h.y)*(j - k*h.y) <= k*k*h.r*h.r )
               img[j*FW + i] += h.value;
   for ( const h of (o.holes || []) )
      for ( let j = Math.max( 0, Math.floor( h.y - h.r ) ); j <= Math.min( FH - 1, Math.ceil( h.y + h.r ) ); ++j )
         for ( let i = Math.max( 0, Math.floor( h.x - h.r ) ); i <= Math.min( FW - 1, Math.ceil( h.x + h.r ) ); ++i )
            if ( (i - h.x)*(i - h.x) + (j - h.y)*(j - h.y) <= h.r*h.r )
               img[j*FW + i] = 0;
   const maps = Q.MLRBuildMaps( [ img ], FW, FH, factor );
   const source = { id: "S1", x: star.x, y: star.y, rCore: 0, lattices: [ model ], ghosts: (ghost !== null) ? [ ghost ] : [], halo: null };
   return { maps, result: { sources: [ source ], lattices: [ model ], located: { skyModels: [] } }, planted, depth, snr, nebula, cut,
            phi, star, factor, ghostKey: (ghost !== null) ? Q.MLRAdjustGhostKey( ghost ) : null,
            image: { channels: [ img ], width: FW, height: FH } };
}

/*
 * The analysis of a drawn scene: adjust (an adjust, or its fields), options
 * added to { ref: 0 }.
 */
function AnalyseScene( Q, sc, adjust, options )
{
   const a = (adjust !== undefined && adjust !== null && adjust.reflections !== undefined && typeof adjust.latticeAmount === "number") ?
             adjust : Q.MLRNewAdjust( adjust || {} );
   return Q.MLRAnalyseReflections( sc.maps, sc.result, a, Object.assign( { ref: 0 }, options || {} ) );
}

/*
 * Planted values by seed, as R38's "planted" mode draws them: two to four
 * reflections at 0, 0.4, 1.6 or the black shadow's value (at most 2).
 */
function PlantedBySeed( seed, depth )
{
   const U = Rng( seed + 7919 );
   const keys = KEYS.slice();
   const values = [ 0, 0.4, 1.6, Math.min( 2, Math.floor( 100/depth )/100 ) ];
   const out = {};
   const count = 2 + Math.floor( 3*U() );
   for ( let k = 0; k < count; ++k )
   {
      const key = keys.splice( Math.floor( U()*keys.length ), 1 )[0];
      out[key] = { vane: values[Math.floor( U()*values.length )] };
   }
   return out;
}

module.exports = { DrawnScene, AnalyseScene, PlantedBySeed, KEYS, AMP };

// ----------------------------------------------------------------------------
// EOF refl-vane-scenes.js - Released 2027-01-01
