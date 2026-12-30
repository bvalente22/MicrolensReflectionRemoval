// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRMask.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.27
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Microlens mask images of design section 7.10 (milestone M6; the centre
 * ghost added in M9): the model of the listed lattices (every order in the
 * frame, per-order ellipses with the pupil shape, clipped by the frame) and
 * of the sources' removed ghost edges. Modes:
 *
 *    normalised  the model at amount 1 divided by its maximum, range [0, 1];
 *                the divisor is returned as scale (MLR:MaskScale)
 *    absolute    the correction in image units: exactly C = latticeAmount L
 *                + ghostAmount G of the removal plan, with the controls of
 *                the run, so target - mask = corrected wherever the clamp of
 *                MLRRemoval.js is inactive
 *    geometry    every class and every ghost disc at unit height (no
 *                gradient), overlaps clipped at 1: the footprint,
 *                independent of the fitted brightness
 *
 * components (M9, maskComponents): "both" (default), "lattice" or "ghost".
 *
 *    mask = MLRRenderMask( lattices, width, height, channelCount, options )
 *    strip = MLRMaskStrip( maskPlan, y0, rows )
 *
 * Which lattices: normalised and geometry show every enabled lattice the
 * session holds, accepted or not, with every fitted amplitude (design 7.10:
 * MLR:Accepted says which); absolute uses only what the removal subtracts.
 * Ghost edges: those the removal uses (MLRAdjustGhostSelected()). A grey
 * mask is the reference channel (options.channel); perChannel masks have one
 * image per channel. Producing a mask never changes the target.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRMask_js
#define __MLRMask_js

#include "MLRNumerics.js"
#include "MLRRemoval.js"

var MLR_MASK_MODES = [ "normalised", "absolute", "geometry" ];
var MLR_MASK_COMPONENTS = [ "both", "lattice", "ghost" ];

/*
 * The plan of a mask: { mode, components, channels (indices), plan
 * (MLRRemovalPlan()), scale (normalised divisor, set by MLRRenderMask() or
 * given) }.
 *
 * options: mode ("normalised"), channels ("reference" or "perChannel"),
 *          channel (the reference channel, 0), components ("both"),
 *          strength (absolute: the legacy lattice multiplier), adjust
 *          (absolute: the controls of the run; the other modes render the
 *          geometry the controls set, at amount 1), sources (the pipeline's
 *          sources, for the ghosts), scale.
 */
function MLRMaskPlan( lattices, width, height, channelCount, options )
{
   const mode = MLROption( options, "mode", "normalised" );
   if ( MLR_MASK_MODES.indexOf( mode ) < 0 )
      throw new Error( "MLRMaskPlan(): unknown mode " + mode + "; known: " + MLR_MASK_MODES.join( ", " ) );
   const components = MLROption( options, "components", "both" );
   if ( MLR_MASK_COMPONENTS.indexOf( components ) < 0 )
      throw new Error( "MLRMaskPlan(): unknown components " + components + "; known: " + MLR_MASK_COMPONENTS.join( ", " ) );
   const which = MLROption( options, "channels", "reference" );
   const channels = [];
   if ( which === "perChannel" )
      for ( let c = 0; c < channelCount; ++c )
         channels.push( c );
   else
      channels.push( MLROption( options, "channel", 0 ) );
   let adjust = MLROption( options, "adjust", null );
   if ( mode !== "absolute" && adjust !== null )
      adjust = Object.assign( {}, adjust, { latticeAmount: 1, ghostAmount: 1 } );
   const plan = MLRRemovalPlan( (components === "ghost") ? [] : lattices, width, height, channelCount, {
      includeRejected: mode !== "absolute",
      strength: (mode === "absolute") ? MLROption( options, "strength", null ) : 1,
      adjust,
      sources: (components === "lattice") ? [] : MLROption( options, "sources", [] )
   } );
   return { mode, components, channels, plan, scale: MLROption( options, "scale", 1 ) };
}

/*
 * One strip of a mask: one Float32Array (rows x width) per mask channel.
 */
function MLRMaskStrip( maskPlan, y0, rows )
{
   const plan = maskPlan.plan;
   const geometry = maskPlan.mode === "geometry";
   const tile = MLRNewTile( 0, y0, plan.width, rows, 1 );
   const lattice = MLRRenderLatticeLayer( plan, tile, { geometryMode: geometry } );
   const ghost = MLRRenderGhostLayer( plan, tile, { geometryMode: geometry } );
   const absolute = maskPlan.mode === "absolute";
   const aL = absolute ? plan.latticeAmount : 1;
   const aG = absolute ? plan.ghostAmount : 1;
   const out = [];
   for ( const c of maskPlan.channels )
   {
      const m = lattice[c];
      if ( ghost !== null || aL !== 1 )
         for ( let q = 0; q < m.length; ++q )
            m[q] = aL*m[q] + ((ghost !== null) ? aG*ghost[c][q] : 0);
      if ( geometry )
         for ( let q = 0; q < m.length; ++q )
            m[q] = (m[q] > 1) ? 1 : m[q];
      else if ( maskPlan.mode === "normalised" && maskPlan.scale > 0 )
         for ( let q = 0; q < m.length; ++q )
            m[q] = m[q]/maskPlan.scale;
      out.push( m );
   }
   return out;
}

/*
 * A whole mask (tests and small images). Normalised masks take two passes
 * over the strips: the maximum, then the scaled values.
 * options: those of MLRMaskPlan(), stripRows (128).
 * Returns { mode, components, channels, images: [ Float32Array ], scale,
 *           accepted: [ per lattice accepted flags ] }.
 */
function MLRRenderMask( lattices, width, height, channelCount, options )
{
   const stripRows = MLROption( options, "stripRows", MLR_REMOVAL_STRIP_ROWS );
   const maskPlan = MLRMaskPlan( lattices, width, height, channelCount, options );
   const images = maskPlan.channels.map( () => new Float32Array( width*height ) );
   if ( maskPlan.mode === "normalised" )
   {
      // pass 1: the maximum of the model over every mask channel
      let max = 0;
      const raw = Object.assign( {}, maskPlan, { mode: "absolute" } );
      for ( let y0 = 0; y0 < height; y0 += stripRows )
      {
         const rows = Math.min( stripRows, height - y0 );
         for ( const m of MLRMaskStrip( raw, y0, rows ) )
            for ( let q = 0; q < m.length; ++q )
               if ( m[q] > max )
                  max = m[q];
      }
      maskPlan.scale = (max > 0) ? max : 1;
   }
   for ( let y0 = 0; y0 < height; y0 += stripRows )
   {
      const rows = Math.min( stripRows, height - y0 );
      const strips = MLRMaskStrip( maskPlan, y0, rows );
      for ( let k = 0; k < strips.length; ++k )
         images[k].set( strips[k], y0*width );
   }
   return { mode: maskPlan.mode, components: maskPlan.components, channels: maskPlan.channels, images,
            scale: maskPlan.scale, accepted: lattices.map( l => l.accepted === true ) };
}

#endif   // __MLRMask_js

// ----------------------------------------------------------------------------
// EOF MLRMask.js - Released 2026-12-29
