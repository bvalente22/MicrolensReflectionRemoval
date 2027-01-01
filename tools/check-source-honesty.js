// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// check-source-honesty.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.45
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The "stated uncertainty is honest" row of design 9.2 (M9b): over N seeds
 * of the scenes starless, starlessMaster, offFrame and tiltedCoreless, the
 * truth must lie within 2.5 times the stated uncertainty of the reported
 * source in at least 95 % of the runs, for every method that was chosen.
 *
 * Usage:   node tools/check-source-honesty.js [seeds (40)] [scene ...]
 */

"use strict";

const path = require( "node:path" );
const PJSRNode = require( "./pjsr-node.js" );

const ROOT = path.resolve( __dirname, ".." );
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;

const HALPHA_S = 0.65628/3.76;

function Options( scene )
{
   const f = scene.scale;
   const rcos = scene.name === "tiltedCoreless" || scene.name === "starlessMaster";
   const o = { lengthScale: f, factor: 2, pitchUm: 3.76, focalRatio: scene.truth.instrument.focalRatio,
               obstruction: scene.truth.instrument.obstruction, sImgUm: 3.76*f, fitDistortion: false,
               outputs: { corrected: false, mask: null } };
   if ( rcos )
   {
      o.focalRatio = (scene.name === "tiltedCoreless") ? 7.94 : o.focalRatio;
      o.obstruction = (scene.name === "tiltedCoreless") ? 0.45 : o.obstruction;
      o.s = HALPHA_S;
      o.vanes = { anglesDeg: [ 40.8, 130.65 ] };
      o.fitOptions = { obstructionFromProfile: false };
   }
   if ( scene.name === "offFrame" )
   {
      const m = 400/f;
      o.sensorFrame = { x0: -m, y0: -m, x1: scene.width - 1 + m, y1: scene.height - 1 + m };
      o.sensorOrigin = { x: m, y: m };
   }
   return o;
}

function Main()
{
   const seeds = parseInt( process.argv[2] || "40", 10 );
   const names = (process.argv.length > 3) ? process.argv.slice( 3 ) :
                 [ "starless", "starlessMaster", "offFrame", "tiltedCoreless" ];
   const byMethod = {};
   for ( const name of names )
      for ( let seed = 1; seed <= seeds; ++seed )
      {
         const scale = (name === "starless" || name === "offFrame") ? 16 : undefined;
         const sc = S.MLRSyntheticScene( S.MLRSyntheticSceneSpec( name, Object.assign( { seed }, (scale !== undefined) ? { scale } : {} ) ) );
         const r = P.MLRRunPipeline( sc.composite, sc.width, sc.height, Options( sc ) );
         let line = name + " seed " + seed + ": ";
         if ( r.sources.length === 0 )
         {
            line += "no source";
            (byMethod.none = byMethod.none || { n: 0, inside: 0 }).n += 1;
         }
         else
         {
            const s = r.sources[0];
            const err = Math.hypot( s.x - sc.truth.star.x, s.y - sc.truth.star.y );
            const inside = err <= 2.5*s.sigma;
            const m = byMethod[s.method] = byMethod[s.method] || { n: 0, inside: 0 };
            ++m.n;
            if ( inside )
               ++m.inside;
            line += s.method + " error " + (err*sc.scale).toFixed( 1 ) + " px, sigma " + (s.sigma*sc.scale).toFixed( 1 ) +
                    " px" + (inside ? "" : "  OUTSIDE 2.5 sigma");
         }
         console.log( line );
      }
   let ok = true;
   for ( const [ method, m ] of Object.entries( byMethod ) )
   {
      const share = (m.n > 0) ? m.inside/m.n : 0;
      console.log( "method " + method + ": " + m.inside + " of " + m.n + " within 2.5 sigma (" + (100*share).toFixed( 0 ) + " %)" );
      if ( method !== "none" && share < 0.95 )
         ok = false;
      if ( method === "none" )
         ok = false;
   }
   console.log( ok ? "PASS" : "FAIL" );
   process.exitCode = ok ? 0 : 1;
}

Main();

// ----------------------------------------------------------------------------
// EOF check-source-honesty.js - Released 2027-01-01
