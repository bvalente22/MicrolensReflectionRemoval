// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js development tooling (not shipped)
// ----------------------------------------------------------------------------
// refit-latency.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.24
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The latency of the held-geometry refit (design 7.16, M9b acceptance),
 * measured in Node on full-size synthetic frames with the target's maps in
 * hand: a reference is fitted by the pipeline (factor 8) on one exposure,
 * and MLRRefitHeld() runs on another exposure of the same pattern moved by
 * a dither (shiftedSub: (7.3, -4.6) px, x 0.8, new noise).
 *
 *    node tools/refit-latency.js [frames=ic2220,rcos]
 *
 * ic2220: obstructedVanes at full size, 5832 x 4375 mono (26 MP);
 * rcos:   tiltedCoreless at full size with its core intact (the star
 *         is measured), 9576 x 6388 mono (61 MP).
 * Targets (design 7.16): star with scale at most 1 s (26 MP) and 2 s
 * (61 MP); the lattice shift adds at most 4 s; none with classes as the
 * dialog's button (1 to 3 s mono).
 */

"use strict";

const path = require( "node:path" );
const PJSRNode = require( "./pjsr-node.js" );

const ROOT = path.resolve( __dirname, ".." );
const R = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRefit.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;

const FRAMES = {
   ic2220: { base: "obstructedVanes", focalRatio: 6.8, obstruction: 0.39, sImgUm: 7.52, pitchUm: 3.76, s: 0.6563/3.76,
             vanes: [ 40, 129.5 ] },
   rcos: { base: "tiltedCoreless", focalRatio: 7.94, obstruction: 0.45, sImgUm: 3.76, pitchUm: 3.76, s: 0.6563/3.76,
           vanes: [ 40.8, 130.65 ] }
};

function Seconds( t0 )
{
   return Number( process.hrtime.bigint() - t0 )/1e9;
}

function Main()
{
   let names = [ "ic2220", "rcos" ];
   for ( const a of process.argv.slice( 2 ) )
   {
      const m = /^frames=(.*)$/.exec( a );
      if ( m !== null )
         names = m[1].split( "," );
   }
   for ( const name of names )
   {
      const fr = FRAMES[name];
      let t0 = process.hrtime.bigint();
      const Spec = extra =>
      {
         const spec = S.MLRSyntheticSceneSpec( (extra !== null) ? "shiftedSub" : fr.base,
                                               Object.assign( { base: fr.base, scale: 1, keepLayers: false }, extra || {} ) );
         if ( spec.star !== undefined && spec.star.core !== undefined )
            delete spec.star.core;
         return spec;
      };
      const sc = S.MLRSyntheticScene( Spec( null ) );
      const sub = S.MLRSyntheticScene( Spec( {} ) );
      console.log( name + ": scenes " + sc.width + "x" + sc.height + " built in " + Seconds( t0 ).toFixed( 1 ) + " s" );
      const o = { factor: 8, focalRatio: fr.focalRatio, obstruction: fr.obstruction, sImgUm: fr.sImgUm, pitchUm: fr.pitchUm,
                  s: fr.s, vanes: { anglesDeg: fr.vanes }, maxSources: 1, fitOptions: { obstructionFromProfile: false } };
      t0 = process.hrtime.bigint();
      const maps = R.MLRBuildMaps( sc.composite, sc.width, sc.height, 8 );
      const run = R.MLRRunPipeline( sc.composite, sc.width, sc.height, Object.assign( {}, o, { maps } ) );
      console.log( "   reference pipeline " + Seconds( t0 ).toFixed( 1 ) + " s; sources " + run.sources.length +
                   ((run.sources.length > 0) ? ", method " + run.sources[0].method : "") );
      if ( run.sources.length === 0 )
         continue;
      const reference = { sources: run.sources, located: run.located, options: o };
      t0 = process.hrtime.bigint();
      const tmaps = R.MLRBuildMaps( sub.composite, sub.width, sub.height, 8 );
      const tMaps = Seconds( t0 );
      t0 = process.hrtime.bigint();
      const levels = R.MLRSaturationLevels( sub.composite, {} ).levels;
      const tLevels = Seconds( t0 );
      const target = { channels: sub.composite, width: sub.width, height: sub.height, maps: tmaps, levels };
      const rows = [ [ "star + scale", { shift: "star", amplitudes: "scale" } ],
                     [ "lattice + scale", { shift: "lattice", amplitudes: "scale" } ],
                     [ "auto + auto", {} ],
                     [ "none + classes (the button)", { shift: "none", amplitudes: "classes" } ] ];
      console.log( "   target maps " + tMaps.toFixed( 2 ) + " s (one strip pass, not counted), saturation levels " +
                   tLevels.toFixed( 2 ) + " s (cached by the session, not counted)" );
      for ( const [ label, opt ] of rows )
      {
         t0 = process.hrtime.bigint();
         const r = R.MLRRefitHeld( target, reference, opt );
         const t = Seconds( t0 );
         const rf = r.refit[0];
         console.log( "   " + label.padEnd( 28 ) + t.toFixed( 2 ).padStart( 7 ) + " s   shift " + rf.shift.from + " (" +
                      rf.shift.dx.toFixed( 2 ) + ", " + rf.shift.dy.toFixed( 2 ) + ") against (7.30, -4.60), mode " + rf.mode +
                      ", scale " + Array.from( rf.scale ).map( v => v.toFixed( 3 ) ).join( "," ) + ", status " + r.status );
      }
   }
}

Main();

// ----------------------------------------------------------------------------
// EOF refit-latency.js - Released 2026-12-29
