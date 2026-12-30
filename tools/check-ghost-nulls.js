// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js development tooling (not shipped)
// ----------------------------------------------------------------------------
// check-ghost-nulls.js - Released 2026-12-29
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
 * The null check of the revision 8 ghost search (design 9.2, "Ghost of
 * another surface": with the wider search no ghost is accepted on any of
 * the 200 null scenes, on haloShoulder, subThreshold or obstructedVanes).
 * Each null scene (a bright saturated star, nebula and streaks, no
 * artifact; seeds first ... first + count - 1) is run through the headless
 * pipeline at scale 16, and, because the pipeline fits a ghost about a star
 * without a lattice only where design 7.5 measured an edge, the 2-D search
 * is also run directly about the star as a ghost-only source (centre bound
 * 0.30 R, the whole height range); the accepted ghosts are counted
 * (target: none).
 * Too slow for the suite (a few seconds a scene); run by hand:
 *
 *    node tools/check-ghost-nulls.js [count=200] [first=1] [--extras]
 *
 * --extras also runs haloShoulder, subThreshold and obstructedVanes at
 * their default scales.
 */

"use strict";

const path = require( "node:path" );
const PJSRNode = require( "./pjsr-node.js" );

const ROOT = path.resolve( __dirname, ".." );
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;

function Options( sc )
{
   const mono = sc.channelCount === 1;
   return {
      focalRatio: sc.truth.instrument.focalRatio, obstruction: sc.truth.instrument.obstruction,
      sImgUm: (mono ? 7.52 : 3.76)*sc.scale, pitchUm: 3.76*sc.scale, lengthScale: sc.scale, factor: 2,
      outputs: { corrected: true, mask: null }, fitDistortion: false, blindFits: 0, maxSources: 1,
      s: mono ? 0.6563/3.76 : undefined
   };
}

function Accepted( result )
{
   const list = [];
   for ( const s of result.sources )
      for ( const g of (s.ghosts || []) )
         if ( g.accepted )
            list.push( { source: s.id, R0: g.R0, edgeZ: g.edgeZ } );
   for ( const g of (result.located.ghostSources || []) )
      for ( const e of (g.ghosts || []) )
         if ( e.accepted && !list.some( v => v.R0 === e.R0 ) )
            list.push( { source: g.id, R0: e.R0, edgeZ: e.edgeZ } );
   return list;
}

function Main()
{
   const args = process.argv.slice( 2 ).filter( a => !a.startsWith( "--" ) );
   const extras = process.argv.includes( "--extras" );
   const count = (args.length > 0) ? parseInt( args[0], 10 ) : 200;
   const first = (args.length > 1) ? parseInt( args[1], 10 ) : 1;
   let accepted = 0;
   let candidates = 0;
   const t0 = process.hrtime.bigint();
   for ( let seed = first; seed < first + count; ++seed )
   {
      const sc = S.MLRStandardScene( "null", { seed, scale: 16, keepLayers: false } );
      const o = Options( sc );
      if ( o.s === undefined )
         delete o.s;
      const r = P.MLRRunPipeline( sc.composite, sc.width, sc.height, o );
      const acc = Accepted( r );
      for ( const g of (r.located.ghostSources || []) )
         candidates += (g.ghosts || []).length;
      for ( const s of r.sources )
         candidates += (s.ghosts || []).length;
      // the search itself, about the star (a ghost-only source)
      const m = P.MLRMeasureStar( sc.composite, sc.width, sc.height, Math.round( sc.truth.star.x ),
                                  Math.round( sc.truth.star.y ), {} );
      const src = { id: "N1", x: m.x, y: m.y, sigma: 0.3, method: "star", rCore: m.rCore, saturated: m.isSaturated,
                    lattices: [], ghost: null, flux: { value: 0, complete: false } };
      const gf = P.MLRFitGhost( sc.composite, sc.width, sc.height, src, Object.assign( {}, o, {
         skyModels: r.located.skyModels, levels: r.located.detection.levels } ) );
      candidates += gf.ghosts.length;
      for ( const g of gf.ghosts )
         if ( g.accepted )
            acc.push( { source: "direct", R0: g.R0, edgeZ: g.edgeZ } );
      accepted += acc.length;
      if ( acc.length > 0 )
         console.log( "null seed " + seed + ": accepted " + JSON.stringify( acc ) );
   }
   console.log( "null scenes " + first + " ... " + (first + count - 1) + ": " + accepted + " ghosts accepted of " +
                candidates + " fitted (" + (Number( process.hrtime.bigint() - t0 )/1e9).toFixed( 0 ) + " s)" );
   if ( extras )
      for ( const name of [ "haloShoulder", "subThreshold", "obstructedVanes" ] )
      {
         const sc = S.MLRStandardScene( name, { keepLayers: false } );
         const o = Options( sc );
         if ( o.s === undefined )
            delete o.s;
         if ( name === "obstructedVanes" )
            o.vanes = { anglesDeg: [ 40.0, 129.5 ] };
         const r = P.MLRRunPipeline( sc.composite, sc.width, sc.height, o );
         const acc = Accepted( r );
         console.log( name + ": " + acc.length + " ghosts accepted " + JSON.stringify( acc ) );
      }
}

Main();

// ----------------------------------------------------------------------------
// EOF check-ghost-nulls.js - Released 2026-12-29
