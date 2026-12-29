// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local harness, shared by Node and PixInsight
// ----------------------------------------------------------------------------
// MLRLatency.js - Released 2026-11-29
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
 * The latency table of design section 7.15, measured on a fitted pipeline
 * result (milestone M9): what each control costs when the dialog re-renders
 * from cached fit products, on the overview grid (bO = ceil( max( W, H )/
 * 2048 )), the half overview while dragging (2 bO), a 1024 x 1024 detail
 * tile at full resolution, the full-resolution Apply (no write), and the
 * Refit amplitudes button (the linear solves with the geometry held). The
 * stretch and bitmap of the dialog are not part of this (M10 times them).
 *
 *    table = MLRMeasureLatency( channels, width, height, result, options )
 *
 * options: clock (function returning seconds; required), log, repeats (3:
 * the median of repeats is reported).
 *
 * Core functions only, no platform calls: the same file runs in Node
 * (tests/local/node-real.js) and in PixInsight (tests/local/run-real.js).
 */

#ifndef __MLRLatency_js
#define __MLRLatency_js

/*
 * Block means of whole channels on a tile of scale f covering the frame.
 */
function MLRLatencyBlockMeans( channels, width, height, f )
{
   const w = Math.ceil( width/f );
   const h = Math.ceil( height/f );
   const out = [];
   for ( const ch of channels )
   {
      const sum = new Float64Array( w*h );
      const cnt = new Float64Array( w*h );
      for ( let y = 0; y < height; ++y )
      {
         const j = Math.floor( y/f );
         const row = y*width;
         for ( let x = 0; x < width; ++x )
         {
            const q = j*w + Math.floor( x/f );
            sum[q] += ch[row + x];
            cnt[q] += 1;
         }
      }
      const m = new Float32Array( w*h );
      for ( let q = 0; q < m.length; ++q )
         m[q] = sum[q]/cnt[q];
      out.push( m );
   }
   return { width: w, height: h, samples: out };
}

/*
 * The samples of a full-resolution rectangle.
 */
function MLRLatencyRect( channels, width, x0, y0, w, h )
{
   return channels.map( ch =>
   {
      const o = new Float32Array( w*h );
      for ( let j = 0; j < h; ++j )
         o.set( ch.subarray( (y0 + j)*width + x0, (y0 + j)*width + x0 + w ), j*w );
      return o;
   } );
}

function MLRMeasureLatency( channels, width, height, result, options )
{
   const clock = options.clock;
   const log = options.log || null;
   const repeats = (options.repeats > 0) ? options.repeats : 3;
   const nc = channels.length;
   const sky = result.located.skyModels;
   const sources = result.sources;
   const lattices = result.lattices;
   const bO = Math.ceil( Math.max( width, height )/2048 );
   const grids = {};
   for ( const f of [ bO, 2*bO ] )
   {
      const b = MLRLatencyBlockMeans( channels, width, height, f );
      grids[f] = { tile: MLRNewTile( 0, 0, b.width, b.height, f ), samples: b.samples };
   }
   const src = (sources.length > 0) ? sources[0] : { x: width/2, y: height/2, id: "S1" };
   const dx0 = Math.max( 0, Math.min( width - 1024, Math.round( src.x - 512 ) ) );
   const dy0 = Math.max( 0, Math.min( height - 1024, Math.round( src.y - 512 ) ) );
   const detail = { tile: MLRNewTile( dx0, dy0, Math.min( 1024, width ), Math.min( 1024, height ), 1 ),
                    samples: MLRLatencyRect( channels, width, dx0, dy0, Math.min( 1024, width ), Math.min( 1024, height ) ) };
   const Plan = adjust => MLRPipelineRemovalPlan( sources, lattices, width, height, nc, { adjust } );
   const compose = ( plan, g, layers ) => MLRComposeCorrection( plan, g.samples, layers, g.tile, { skyModels: sky } );
   function Time( fn )
   {
      const t = [];
      for ( let k = 0; k < repeats; ++k )
      {
         const t0 = clock();
         fn();
         t.push( clock() - t0 );
      }
      t.sort( ( a, b ) => a - b );
      return t[Math.floor( t.length/2 )];
   }
   const plan0 = Plan( MLRNewAdjust( {} ) );
   const layers = {};
   for ( const key of [ bO, 2*bO ] )
      layers[key] = MLRCorrectionLayers( plan0, grids[key].tile );
   const detailLayers = MLRCorrectionLayers( plan0, detail.tile );
   const rows = [];
   function Row( name, drag, settled, note )
   {
      const r = { change: name, dragging: drag, settled, note: note || "" };
      rows.push( r );
      if ( log !== null )
         log( "latency " + name + ": dragging " + ((drag === null) ? "-" : drag.toFixed( 3 ) + " s") + ", settled " +
              settled.toFixed( 3 ) + " s" + (note ? " (" + note + ")" : "") );
   }
   // amounts: the cached layers recombined
   {
      const a = MLRNewAdjust( { latticeAmount: 0.5, ghostAmount: 0.5 } );
      const plan = Plan( a );
      const drag = Time( () => compose( plan, grids[2*bO], layers[2*bO] ) );
      const settled = Time( () => { compose( plan, grids[bO], layers[bO] ); compose( plan, detail, detailLayers ); } );
      Row( "lattice or ghost amount", drag, settled );
   }
   // lattice controls: the lattice layer, then the combination
   for ( const [ name, fields ] of [ [ "soften edges", { softenEdges: 0.05 } ], [ "disc size", { discScale: 1.05 } ],
                                     [ "hole size", { holeScale: 0.97 } ], [ "distortion", { distortion: 0.4 } ] ] )
   {
      const a = MLRNewAdjust( fields );
      const drag = Time( () =>
      {
         const plan = Plan( a );
         compose( plan, grids[2*bO], { lattice: MLRRenderLatticeLayer( plan, grids[2*bO].tile ), ghost: layers[2*bO].ghost } );
      } );
      const settled = Time( () =>
      {
         const plan = Plan( a );
         compose( plan, grids[bO], { lattice: MLRRenderLatticeLayer( plan, grids[bO].tile ), ghost: layers[bO].ghost } );
         compose( plan, detail, { lattice: MLRRenderLatticeLayer( plan, detail.tile ), ghost: detailLayers.ghost } );
      } );
      Row( name, drag, settled );
   }
   // ghost controls: the ghost layer, then the combination
   for ( const [ name, fields ] of [ [ "ghost size", { ghostScale: 1.03 } ], [ "ghost softening", { ghostSoftenEdges: 0.05 } ],
                                     [ "centre-edge", { ghostGradient: 0.2 } ] ] )
   {
      const a = MLRNewAdjust( fields );
      const drag = Time( () =>
      {
         const plan = Plan( a );
         compose( plan, grids[2*bO], { lattice: layers[2*bO].lattice, ghost: MLRRenderGhostLayer( plan, grids[2*bO].tile ) } );
      } );
      const settled = Time( () =>
      {
         const plan = Plan( a );
         compose( plan, grids[bO], { lattice: layers[bO].lattice, ghost: MLRRenderGhostLayer( plan, grids[bO].tile ) } );
         compose( plan, detail, { lattice: detailLayers.lattice, ghost: MLRRenderGhostLayer( plan, detail.tile ) } );
      } );
      Row( name, drag, settled, (plan0.ghosts.length === 0) ? "no ghost removed on this image" : "" );
   }
   // a nudge: both layers, then the combination
   {
      const nudges = {};
      nudges[src.id] = { all: [ 5, -5 ] };
      const a = MLRNewAdjust( { nudges } );
      const drag = Time( () =>
      {
         const plan = Plan( a );
         compose( plan, grids[2*bO], MLRCorrectionLayers( plan, grids[2*bO].tile ) );
      } );
      const settled = Time( () =>
      {
         const plan = Plan( a );
         compose( plan, grids[bO], MLRCorrectionLayers( plan, grids[bO].tile ) );
         compose( plan, detail, MLRCorrectionLayers( plan, detail.tile ) );
      } );
      Row( "nudge", drag, settled );
   }
   // Apply: full resolution, strip by strip (no write)
   {
      const t0 = clock();
      const strips = 128;
      for ( let y0 = 0; y0 < height; y0 += strips )
      {
         const r = Math.min( strips, height - y0 );
         const samples = channels.map( ch => ch.subarray( y0*width, (y0 + r)*width ) );
         MLRRemoveStrip( plan0, samples, y0, r, { skyModels: sky } );
      }
      Row( "apply (full resolution, no write)", null, clock() - t0 );
   }
   // Refit amplitudes: the linear solves with the geometry held
   {
      const t0 = clock();
      const maps = result.located.maps;
      for ( const s of sources )
      {
         const L = s.lattices[0];
         MLRFitLattice( maps, Object.assign( {}, result.located.context.fitOptions || {}, {
            star: { x: L.star.x, y: L.star.y, rCore: s.rCore || 0 }, initial: L, maxEvaluations: 0, maxLattices: 1,
            focalRatio: result.located.context.focalRatio, obstruction: result.located.context.obstruction,
            sImgUm: result.located.context.sImgUm, kRange: result.located.context.kRange, s: result.located.context.s,
            vanes: result.located.context.vanes, referenceChannel: s.referenceChannel } ) );
      }
      const tLattice = clock() - t0;
      const t1 = clock();
      for ( const s of sources )
         if ( s.ghost !== null && s.ghost !== undefined && (s.ghosts || []).length > 0 )
            MLRFitGhost( channels, width, height, s, { skyModels: sky, obstruction: result.located.context.obstruction,
                                                        vanes: result.located.context.vanes, fitGhostGradient: false } );
      Row( "refit amplitudes", null, tLattice + clock() - t1,
           "lattice " + tLattice.toFixed( 2 ) + " s, ghost " + (clock() - t1).toFixed( 2 ) + " s" );
   }
   return { width, height, channels: nc, overviewFactor: bO, overview: [ grids[bO].tile.width, grids[bO].tile.height ],
            dragging: [ grids[2*bO].tile.width, grids[2*bO].tile.height ], detail: [ detail.tile.width, detail.tile.height ],
            ghosts: plan0.ghosts.length, rows };
}

#endif   // __MLRLatency_js

// ----------------------------------------------------------------------------
// EOF MLRLatency.js - Released 2026-11-29
