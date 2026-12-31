// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRVaneLook.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.36
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

#ifndef __MLRVaneLook_js
#define __MLRVaneLook_js

/*
 * D335 (design 7.58): a closer look for the vanes' shadows, once the pattern
 * is found. The lattice fit looks for them reflection by reflection and needs
 * several where they show; over nebula it often sees none, or one line of the
 * cross. The edge fit (MLREdges.js, D316) adds all reflections up, less their
 * light and their edges, and finds the cross there. Only its look for the
 * vanes is made here, with few rounds: seconds, not the whole of Fit edges.
 *
 *    pipelineOptions.vaneLook = MLRNewVaneLook()
 *
 * The pipeline calls it before the light inside the reflections is measured
 * (MLRRunPipeline(), MLRPipelineApplyMarked()), so that the light is measured
 * with the shadows drawn. The lattice takes the vanes ( source "found" ) and
 * its brightness is solved again with its place held. Nothing changes where
 * no cross is found.
 */

#include "MLRNumerics.js"
#include "MLRAdjust.js"
#include "MLRPipeline.js"
#include "MLRRefit.js"
#include "MLREdges.js"

#define MLR_VANE_LOOK_ROUNDS  3     // of the edge fit; a cross found with 8 is found with 3 (R64)

/*
 * True when the vanes of a removed lattice are to be looked for: a hole, one
 * place, and no vanes or one line found; never where a profile's angles are
 * drawn, nor for a pattern said to have none.
 */
function MLRVaneLookWanted( lattice, options )
{
   if ( MLROption( options, "findVanes", true ) === false || !(lattice.accepted || lattice.forced) || lattice.enabled === false ||
        !(lattice.epsilon > 0) || (lattice.copies !== undefined && lattice.copies !== null && lattice.copies.length > 0) )
      return false;
   const manual = (lattice.markedReport !== undefined && lattice.markedReport !== null) ? lattice.markedReport.manual : null;
   if ( manual !== null && manual !== undefined && manual.vanes === false )
      return false;
   const v = lattice.vanes;
   return v === undefined || v === null || (v.source === "found" && v.anglesDeg.length === 1 && MLRVaneShift( v ) === null);
}

/*
 * The look, on the pipeline's own objects. scene: { maps, sources, lattices,
 * located, flags, options }; kept: an object that holds what was seen, by the
 * pattern's geometry (a pattern marked by hand is applied many times).
 * Returns how many lattices took a cross.
 */
function MLRVaneLook( scene, kept )
{
   const { maps, sources, lattices, located, flags, options } = scene;
   const ref = MLRPipelineReferenceChannel( sources );
   let taken = 0;
   let halos = null;
   for ( const L of lattices )
   {
      if ( !MLRVaneLookWanted( L, options ) )
         continue;
      MLRHeartbeat( "edges" );
      const place = JSON.stringify( [ L.sourceId, L.surface || 1, L.K, L.s, L.patternCentre.x, L.patternCentre.y, L.discRadius, L.epsilon, ref ] );
      if ( kept[place] === undefined )
      {
         const r = MLRFitEdges( maps, { sources, lattices, located, imageFlags: flags }, MLRNewAdjust( {} ),
                                { key: MLRAdjustLadderKey( L, L.sourceId ), ref, onlyVanes: true, radial: false, fringes: false,
                                  rounds: MLR_VANE_LOOK_ROUNDS } );
         kept[place] = { look: (r.look !== undefined) ? r.look : null, lines: r.tests.vanes || [] };
      }
      const { look, lines } = kept[place];
      const rule = (L.vaneRule !== undefined && L.vaneRule !== null) ? L.vaneRule :
                   { depth: 0, sigma: Infinity, z: 0, widthPx: 0, edgeWidth: 0, rendered: false, reason: "", source: null, scan: null };
      L.vaneRule = Object.assign( {}, rule, { look: { found: look !== null, line: (L.vanes !== undefined && L.vanes !== null) ? L.vanes.anglesDeg[0] : null,
                                                      lines: lines.map( l => ({ angle: l.angle, depth: l.depth, z: l.z, times: l.times }) ) } } );
      if ( look === null )
         continue;
      const drawn = Object.assign( {}, L, { vanes: { anglesDeg: look.anglesDeg.slice(), width: look.width, depth: look.depth, flank: 0,
                                                     mode: "model", source: "found" } } );
      // the brightness with the shadows in it (as Refit amplitudes)
      if ( halos === null )
      {
         const stars = located.haloStars || [];
         halos = { stars, models: (stars.length >= 2) ? MLRLocateHaloModels( maps, stars, MLRLocateSkyModels( maps ) ) : [] };
      }
      const k = sources.findIndex( s => s.lattices.includes( L ) );
      const work = MLRRefitWorkMaps( { maps }, sources, k, halos.stars, halos.models );
      const before = sources[k].lattices.slice( 0, sources[k].lattices.indexOf( L ) );
      if ( before.length > 0 )
         MLRLocateAddLattices( work, before, -1 );
      const solved = MLRRefitSolveLattice( work, drawn, options );
      if ( solved === null )
         continue;
      const refit = L.refit;
      Object.assign( L, MLRRefitTakeAmplitudes( drawn, solved ) );
      if ( refit === undefined )
         delete L.refit;
      else
         L.refit = refit;
      Object.assign( L.vaneRule, { depth: look.depth, sigma: look.sigma, z: look.depth/Math.max( 1e-9, look.sigma ), rendered: true, reason: "",
                                   source: "found" } );
      ++taken;
   }
   return taken;
}

/*
 * What goes into the pipeline's options as vaneLook.
 */
function MLRNewVaneLook()
{
   const kept = {};
   return scene => MLRVaneLook( scene, kept );
}

#endif   // __MLRVaneLook_js

// ----------------------------------------------------------------------------
// EOF MLRVaneLook.js - Released 2026-12-31
