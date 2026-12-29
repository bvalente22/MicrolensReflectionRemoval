// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight local harness (not shipped)
// ----------------------------------------------------------------------------
// run-real.js - Released 2026-11-29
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
 * The real-data harness of design section 9.3 (milestone M8), PixInsight
 * side: opens one private sample (tests/local/samples.json), runs the
 * headless MLRSession blind (no geometry, centre or source given; only the
 * profiles a user run would match), and saves the outputs for the Node
 * scorer (tests/local/score.js):
 *
 *    tests/local/output/<sample>[-<tag>]/
 *       report.json          the session result, plan, candidates, ghost edges
 *       report.txt           the text report
 *       corrected.xisf       <id>_mlr (32-bit float, uncompressed)
 *       mask_normalised.xisf <id>_mlr_mask
 *       mask_geometry.xisf   <id>_mlr_mask_geometry
 *       mask_absolute.xisf   <id>_mlr_mask_absolute
 *       grid.png             <id>_mlr_grid, when the field map has a position
 *
 * Everything written is derived from private data and stays in the
 * git-ignored tests/local/output/.
 *
 * Arguments (tools/run-pi.ps1 -ScriptArgs): <repository root> <sample>
 * [factor=<bF>] [tag=<suffix>] [latency=1] (M9: the latency table of design
 * 7.15, latency.json). Runtime.jsArguments[0] is the result file.
 */

#engine v8

#define MLR_LIBRARY_MODE
#include "../../src/MicrolensReflectionRemoval.js"
#include "../../src/pi/MLRSession.js"
#include "MLRLatency.js"

function MLRLocalMain()
{
   const args = Runtime.jsArguments;
   const resultFile = args[0];
   const root = args[1];
   const name = args[2];
   const extra = {};
   for ( let i = 3; i < args.length; ++i )
   {
      const m = /^([A-Za-z]+)=(.*)$/.exec( args[i] );
      if ( m !== null )
         extra[m[1]] = m[2];
   }
   const lines = [];
   function Emit( line )
   {
      lines.push( line );
      console.writeln( line );
      console.flush();
      File.writeTextFile( resultFile, lines.join( "\n" ) + "\n" );
   }
   const T = new ElapsedTime;
   try
   {
      const config = JSON.parse( File.readTextFile( root + "/tests/local/samples.json" ) ).samples[name];
      if ( config === undefined )
         throw new Error( "unknown sample " + name );
      const outDir = root + "/tests/local/output/" + name + ((extra.tag !== undefined) ? "-" + extra.tag : "");
      if ( !File.directoryExists( outDir ) )
         File.createDirectory( outDir, true );
      const planOptions = {};
      if ( config.train !== undefined )
         planOptions.trains = MLRSeedOpticalTrains().concat( [ MLRNewOpticalTrain( config.train ) ] );
      if ( config.pipeline !== undefined )
         planOptions.pipeline = JSON.parse( JSON.stringify( config.pipeline ) );
      if ( extra.factor !== undefined )
         planOptions.factor = Number( extra.factor );

      let t0 = T.value;
      const opened = ImageWindow.open( root + "/" + config.file );
      if ( opened.length < 1 )
         throw new Error( "cannot open " + config.file );
      const target = opened[0];
      const openSeconds = T.value - t0;
      Emit( "INFO " + name + ": opened " + target.mainView.id + " " + target.mainView.image.width + "x" +
            target.mainView.image.height + "x" + target.mainView.image.numberOfChannels + " in " + openSeconds.toFixed( 1 ) + " s" );

      const session = new MLRSession( target.mainView, {
         plan: planOptions, corrected: "newWindow", mask: { mode: "normalised", channels: "reference" },
         extraMasks: [ { mode: "geometry", channels: "reference" }, { mode: "absolute", channels: config.absoluteMask || "reference" } ],
         grid: true, show: false, log: t => { console.writeln( t ); console.flush(); } } );
      const r = session.run();
      if ( !r.ok )
         throw new Error( "session failed: " + r.problems.join( "; " ) );

      // the outputs, saved uncompressed for the Node scorer
      t0 = T.value;
      const saved = {};
      function Save( id, file )
      {
         if ( id === null || id === undefined )
            return;
         const w = ImageWindow.windowById( id );
         if ( !MLRSaveWindowXISF( w, outDir + "/" + file ) )
            throw new Error( "cannot save " + file );
         saved[file] = id;
         w.forceClose();
      }
      Save( r.windows.corrected, "corrected.xisf" );
      Save( r.windows.mask, "mask_normalised.xisf" );
      Save( r.windows.masks.geometry, "mask_geometry.xisf" );
      Save( r.windows.masks.absolute, "mask_absolute.xisf" );
      if ( r.windows.grid !== null )
      {
         const g = ImageWindow.windowById( r.windows.grid );
         g.saveAs( outDir + "/grid.png", false, false, false, false );
         saved["grid.png"] = r.windows.grid;
         g.forceClose();
      }
      const saveSeconds = T.value - t0;

      // what the scorer needs beyond the session result
      const located = session.result.located;
      const report = Object.assign( {}, r, {
         sample: name, file: config.file, tag: extra.tag || "", targetId: target.mainView.id,
         planDetail: { pipeline: Object.assign( {}, session.plan.pipeline, { latticeSeeds: session.plan.pipeline.latticeSeeds } ),
                       warnings: session.plan.warnings },
         candidates: located.candidates,
         detection: located.detection.candidates.map( c => ( { x: c.x, y: c.y, flux: c.flux, saturatedArea: c.saturatedArea,
                                                               atBorder: c.atBorder } ) ),
         ghostEdges: session.result.sources.map( s => (s.ghost !== null && s.ghost !== undefined) ?
            s.ghost.edges.map( e => ( { R0: e.R0, cx: e.cx, cy: e.cy, dx: e.dx, dy: e.dy, z: e.z, isGhost: e.isGhost } ) ) : [] ),
         spikes: session.result.sources.map( s => (s.spikes !== null && s.spikes !== undefined) ?
            { found: s.spikes.found, present: s.spikes.spikesPresent, x: s.spikes.x, y: s.spikes.y, sigma: s.spikes.sigma } : null ),
         coreReplaced: session.result.sources.map( s => s.coreReplaced === true ),
         saved, timings: Object.assign( {}, r.timings, { open: openSeconds, save: saveSeconds, total: T.value } )
      } );
      // the latency table of design 7.15 (M9), on the fitted result
      // (M9b: a failure here no longer loses report.json)
      if ( extra.latency !== undefined )
         try
         {
            const lat = MLRMeasureLatency( session.channels, target.mainView.image.width, target.mainView.image.height,
                                           session.result, { clock: () => T.value, log: t => { console.writeln( t ); console.flush(); } } );
            File.writeTextFile( outDir + "/latency.json", JSON.stringify( lat, null, 1 ) );
            report.latency = lat;
         }
         catch ( x )
         {
            report.latency = { error: String( x ) };
            Emit( "INFO " + name + ": latency failed: " + String( x ) );
         }
      report.imageFlags = (r.imageFlags !== undefined) ? r.imageFlags : null;
      // M9b (design 7.16): the held-geometry refit on the image it was
      // fitted on (identity) and its latency, maps in hand
      if ( extra.refit !== undefined )
         try
         {
            const res = session.result;
            const W = target.mainView.image.width;
            const H = target.mainView.image.height;
            const tgt = { channels: session.channels, width: W, height: H, maps: res.located.maps,
                          flags: (res.imageFlags !== undefined) ? res.imageFlags : null };
            const ref = { sources: res.sources, haloStars: res.located.haloStars || [], options: session.plan.pipeline,
                          flags: tgt.flags };
            report.refit = {};
            for ( const [ key, o ] of [ [ "noneClasses", { shift: "none", amplitudes: "classes" } ],
                                         [ "starScale", { shift: "star", amplitudes: "scale" } ],
                                         [ "latticeScale", { shift: "lattice", amplitudes: "scale" } ] ] )
            {
               const t0 = T.value;
               const rr = MLRRefitHeld( tgt, ref, o );
               const seconds = T.value - t0;
               let identical = true;
               let compared = 0;
               for ( let i = 0; i < res.sources.length && i < rr.sources.length; ++i )
               {
                  const a = res.sources[i].lattices.filter( q => q.accepted );
                  const b = rr.sources[i].lattices.filter( q => q.accepted );
                  for ( let j = 0; j < Math.min( 1, a.length, b.length ); ++j )
                     for ( let c = 0; c < a[j].perChannel.length; ++c )
                        for ( let k = 0; k < a[j].perChannel[c].amplitudes.length; ++k )
                        {
                           ++compared;
                           if ( !Object.is( a[j].perChannel[c].amplitudes[k], b[j].perChannel[c].amplitudes[k] ) )
                              identical = false;
                        }
               }
               report.refit[key] = { seconds, status: rr.status, identicalFirstLattice: identical, compared,
                                     refit: rr.refit.map( q => ( { shift: q.shift, mode: q.mode, scale: q.scale, status: q.status,
                                                                   flags: q.flags, offsetMoved: q.offsetMoved } ) ) };
               Emit( "INFO " + name + ": refit " + key + " " + seconds.toFixed( 2 ) + " s, " + rr.status +
                     (key === "noneClasses" ? ", first lattice identical " + identical + " (" + compared + " amplitudes)" : "") );
            }
         }
         catch ( x )
         {
            report.refit = { error: String( x ) };
            Emit( "INFO " + name + ": refit failed: " + String( x ) );
         }
      File.writeTextFile( outDir + "/report.json", JSON.stringify( report, null, 1 ) );
      File.writeTextFile( outDir + "/report.txt", r.text.join( "\n" ) + "\n" );
      session.release();
      target.forceClose();
      Emit( "PASS " + name + ": session ran, " + r.report.length + " source(s), outputs in " + outDir );
      for ( const k in report.timings )
         Emit( "INFO " + name + ": " + k + " " + report.timings[k].toFixed( 1 ) + " s" );
   }
   catch ( x )
   {
      Emit( "FAIL " + name + ": " + String( x ) );
   }
   Emit( "DONE " + T.value.toFixed( 1 ) + " s" );
}

MLRLocalMain();

// ----------------------------------------------------------------------------
// EOF run-real.js - Released 2026-11-29
