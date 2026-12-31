// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLROutputs.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.39
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The three outputs of design section 7.10 (milestone M8):
 *
 *    MLRWriteCorrected( view, channels, plan, options )   in place (one
 *                                         undo step) or <id>_mlr
 *    MLRWriteMask( view, lattices, options )              <id>_mlr_mask
 *    MLRDrawGrid( view, grid, options )                   <id>_mlr_grid
 *    MLRTextReport( result, plan )                        the report text
 *
 * Every output window carries the properties MLR:Version, MLR:Sources (the
 * source report, JSON) and MLR:Geometry (every lattice's geometry, JSON); a
 * mask also MLR:MaskMode, MLR:MaskScale and MLR:Accepted.
 */

#ifndef __MLROutputs_js
#define __MLROutputs_js

#include <pjsr/UndoFlag.jsh>
#include "MLRImageAccess.js"
#include "MLRSolve.js"

#ifndef VERSION
#define VERSION "0.0.1"
#endif

#define MLR_OUTPUT_STRIP_ROWS   128

// ----------------------------------------------------------------------------
// Properties
// ----------------------------------------------------------------------------

/*
 * The geometry of a lattice as a JSON-able object (MLR:Geometry).
 */
function MLRLatticeGeometryReport( L )
{
   return {
      id: L.id, accepted: L.accepted, K: L.K, s: L.s, sFixed: L.sFixed, discRadius: L.discRadius,
      epsilon: L.epsilon, band: L.band, phi: L.phi, maxOrder: L.maxOrder, kappa: L.kappa || 0, kappaFit: L.kappaFit || null,
      patternCentre: { x: L.patternCentre.x, y: L.patternCentre.y },
      star: { x: L.star.x, y: L.star.y },
      vanes: (L.vanes !== null && L.vanes !== undefined) ? L.vanes : null,
      gradient: Array.isArray( L.gradient ) ? L.gradient.slice() :
                ((L.gradient !== null && L.gradient !== undefined && L.gradient.length !== undefined) ?
                 Array.from( L.gradient ) : L.gradient),
      gradients: (L.gradients !== null && L.gradients !== undefined) ? Array.from( L.gradients ) : null,
      classes: (L.classes !== undefined) ? L.classes.map( c => Array.isArray( c ) ? c.slice() : c ) : [],
      amplitudes: (L.amplitudes !== undefined) ? Array.from( L.amplitudes ) : [],
      ladder: Array.from( L.ladder ), hMm: L.hMm, lambdaUm: L.lambdaUm, z: L.z, score: L.score,
      nullScore: L.nullScore, seed: L.seed,
      perChannel: L.perChannel.map( p => ( { channel: p.channel, accepted: p.accepted, z: p.z,
                                             amplitudes: Array.from( p.amplitudes ) } ) ),
      // M9b: the pupil (design 4.4, 4.7), the copies (7.17) and how it was
      // accepted, so that a geometry read back renders as fitted
      bandShape: L.bandShape, edgeWidth: L.edgeWidth,
      holeEdgeWidth: (L.holeEdgeWidth >= 0) ? L.holeEdgeWidth : -1, edgeTail: L.edgeTail || 0,
      edgeTailLength: L.edgeTailLength || 0, obliquity: L.obliquity === true, tiltShare: L.tiltShare || 0,
      tiltVector: (L.tiltVector !== undefined && L.tiltVector !== null) ? { x: L.tiltVector.x, y: L.tiltVector.y } : null,
      copies: (L.copies !== undefined && L.copies !== null) ?
              L.copies.map( c => ( { dx: c.dx, dy: c.dy, weight: c.weight, sigma: c.sigma } ) ) : null,
      zScan: (L.zScan !== undefined) ? L.zScan : L.z, rescored: L.rescored === true, sumZ: L.sumZ,
      acceptedBy: L.acceptedBy || "firstPass", secondPassTrigger: L.secondPassTrigger || null,
      surface: L.surface || 1
   };
}

/*
 * Sets MLR:Version, MLR:Sources (with MLR:Flags since M9b) and MLR:Geometry
 * on a view; since M10c MLR:Reflections, the analysis table
 * (MLRAnalysisTable()) when one is given, and none otherwise (a table left
 * from an earlier Apply in place is deleted).
 */
function MLRSetResultProperties( view, result, adjust, reflections )
{
   if ( reflections !== undefined && reflections !== null )
      MLRSetJSONProperty( view, "MLR:Reflections", reflections );
   else if ( view.hasProperty( "MLR:Reflections" ) )
      view.deleteProperty( "MLR:Reflections" );
   view.setPropertyValue( "MLR:Version", VERSION, PropertyType_String,
                          PropertyAttribute_Storable | PropertyAttribute_Permanent );
   MLRSetJSONProperty( view, "MLR:Sources", result.report );
   // M9b (design 7.1): the image flags of stage 0
   if ( result.imageFlags !== undefined && result.imageFlags !== null )
      MLRSetJSONProperty( view, "MLR:Flags", Object.assign( {}, result.imageFlags, { orientations: undefined } ) );
   MLRSetJSONProperty( view, "MLR:Geometry", result.allLattices.map( MLRLatticeGeometryReport ) );
   // M9 (design 7.10): every ghost edge of every source, and the controls
   const ghosts = [];
   for ( const s of result.sources )
      for ( const g of MLRAdjustGhosts( s, adjust ) )
         ghosts.push( MLRGhostReport( g ) );
   MLRSetJSONProperty( view, "MLR:Ghost", ghosts );
   MLRSetJSONProperty( view, "MLR:Adjust", JSON.parse( MLRAdjustToJSON( (adjust !== undefined && adjust !== null) ? adjust : {} ) ) );
}

// ----------------------------------------------------------------------------
// Corrected image
// ----------------------------------------------------------------------------

/*
 * Writes the corrected image (design 7.9) strip by strip from the original
 * channels (the Float32Arrays the pipeline read).
 *
 * options: mode ("replace": the target itself, one history step;
 *          "newWindow": <id>_mlr), skyModels, floorK, result (for the
 *          properties), adjust (MLR:Adjust), reflections (MLR:Reflections,
 *          M10c: an analysis table or null), show (true), stripRows (128),
 *          solution (true; D367, the owner, 2026-12-27: a new window gets
 *          the image's astrometric solution, when it has one),
 *          previewView (M9, design 7.15: a preview of view's window; the
 *          correction of its rectangle, computed from the main view's
 *          channels, is written to the preview only; mode must be
 *          "replace").
 * M11e (design 7.27, D122): the plan's background floor (plan.adjust.floor)
 * is read on these channels (a preview target uses the main view's) and its
 * map made once, before the first strip, so that any strip height writes
 * the same pixels.
 * In replace mode an empty plan leaves the target untouched (no history
 * step). Returns { window (ImageWindow, or null), id, changed, clamped,
 * lifted, floor (MLRFloorReport(), or null), replaced (true when the target
 * was modified) }.
 */
function MLRWriteCorrected( view, channels, plan, options )
{
   const mode = (options.mode !== undefined) ? options.mode : "replace";
   const W = plan.width;
   const nc = plan.channelCount;
   const stripRows = (options.stripRows > 0) ? options.stripRows : MLR_OUTPUT_STRIP_ROWS;
   const empty = MLRRemovalPlanIsEmpty( plan );
   const preview = (options.previewView !== undefined && options.previewView !== null) ? options.previewView : null;
   let rect = null;
   if ( preview !== null )
   {
      const r = preview.window.previewRect( preview );
      rect = { x0: Math.round( r.x0 ), y0: Math.round( r.y0 ), x1: Math.round( r.x1 ), y1: Math.round( r.y1 ) };
   }
   let changed = 0;
   let clamped = 0;
   let lifted = 0;
   // M11e: the background floor's map, once for the image
   let floorMap = null;
   let floorReport = null;
   const floorSetting = (plan.adjust !== null && plan.adjust !== undefined) ? plan.adjust.floor : undefined;
   if ( !empty && floorSetting !== undefined && floorSetting !== null )
   {
      MLRHeartbeat( "floor" );
      const prepared = MLRFloorPrepare( plan, channels, W, plan.height, floorSetting,
                                        { skyModels: options.skyModels, floorK: options.floorK } );
      floorMap = prepared.map;
      floorReport = prepared.report;
   }
   function Strip( y0, rows )
   {
      const samples = [];
      for ( let c = 0; c < nc; ++c )
         samples.push( channels[c].subarray( y0*W, (y0 + rows)*W ) );
      if ( empty )
         return samples.map( a => new Float32Array( a ) );
      const r = MLRRemoveStrip( plan, samples, y0, rows, { skyModels: options.skyModels, floorK: options.floorK, floor: floorMap } );
      changed += r.changed;
      clamped += r.clamped;
      lifted += r.lifted;
      return r.out;
   }
   // a preview's rectangle: the same strip evaluator on the full-width rows,
   // cut to the rectangle (the tile of design 7.15 at scale 1)
   function PreviewStrip( y0, rows )
   {
      const full = Strip( rect.y0 + y0, rows );
      const pw = rect.x1 - rect.x0;
      return full.map( a =>
      {
         const o = new Float32Array( pw*rows );
         for ( let j = 0; j < rows; ++j )
            o.set( a.subarray( j*W + rect.x0, j*W + rect.x1 ), j*pw );
         return o;
      } );
   }
   if ( preview !== null )
   {
      if ( empty )
         return { window: view.window, id: preview.id, changed: 0, clamped: 0, lifted: 0, floor: null, replaced: false };
      MLRWriteStrips( preview, UndoFlag_PixelData, PreviewStrip, { stripRows } );
      if ( options.result !== undefined )
         MLRSetResultProperties( preview, options.result, options.adjust, options.reflections );
      return { window: view.window, id: preview.id, changed, clamped, lifted, floor: floorReport, replaced: true, rect };
   }
   if ( mode === "replace" )
   {
      if ( empty )
         return { window: view.window, id: view.id, changed: 0, clamped: 0, lifted: 0, floor: null, replaced: false };
      MLRWriteStrips( view, UndoFlag_PixelData, Strip, { stripRows } );
      if ( options.result !== undefined )
         MLRSetResultProperties( view, options.result, options.adjust, options.reflections );
      return { window: view.window, id: view.id, changed, clamped, lifted, floor: floorReport, replaced: true };
   }
   const w = MLRNewOutputWindow( W, plan.height, nc, view.id + "_mlr", 32, true );
   MLRWriteStrips( w.mainView, UndoFlag_NoSwapFile, Strip, { stripRows } );
   MLRCopyMetadata( view, w.mainView );
   // (D461: its own, or the one worked out here)
   const solved = MLRSolutionWindow( view );
   if ( options.solution !== false && solved.hasAstrometricSolution )
      try
      {
         w.copyAstrometricSolution( solved );
      }
      catch ( x )
      {
         // (the corrected image is worth more than its solution)
         console.warningln( "** Warning: the astrometric solution could not be copied to " + w.mainView.id + ": " + String( x.message || x ) );
      }
   if ( options.result !== undefined )
      MLRSetResultProperties( w.mainView, options.result, options.adjust, options.reflections );
   if ( options.show !== false )
      w.show();
   return { window: w, id: w.mainView.id, changed, clamped, lifted, floor: floorReport, replaced: false };
}

// ----------------------------------------------------------------------------
// Mask
// ----------------------------------------------------------------------------

/*
 * Writes a microlens mask window (design 7.10), 32-bit float, grey (the
 * reference channel) or one channel per image channel (perChannel; RGB for
 * three). A normalised mask takes two passes over the strips.
 *
 * options: mode ("normalised"), channels ("reference"), channel (the
 *          reference channel), components ("both", "lattice", "ghost"; M9),
 *          sources (the pipeline's, for the ghost layer), adjust, id
 *          (default <id>_mlr_mask), result, reflections, show, stripRows.
 * Returns { window, id, mode, scale }.
 */
function MLRWriteMask( view, lattices, options )
{
   const image = view.image;
   const W = image.width;
   const H = image.height;
   const nc = image.numberOfChannels;
   const stripRows = (options.stripRows > 0) ? options.stripRows : MLR_OUTPUT_STRIP_ROWS;
   const maskPlan = MLRMaskPlan( lattices, W, H, nc, {
      mode: options.mode || "normalised", channels: options.channels || "reference",
      channel: (options.channel >= 0) ? options.channel : 0,
      components: options.components || "both", sources: options.sources || [],
      adjust: (options.adjust !== undefined && options.adjust !== null) ? MLRNewAdjust( options.adjust ) : null } );
   if ( maskPlan.mode === "normalised" )
   {
      let max = 0;
      const raw = Object.assign( {}, maskPlan, { mode: "absolute" } );
      for ( let y0 = 0; y0 < H; y0 += stripRows )
      {
         MLRHeartbeat( "mask" );
         for ( const m of MLRMaskStrip( raw, y0, Math.min( stripRows, H - y0 ) ) )
            for ( let q = 0; q < m.length; ++q )
               if ( m[q] > max )
                  max = m[q];
      }
      maskPlan.scale = (max > 0) ? max : 1;
   }
   const mc = maskPlan.channels.length;
   const w = MLRNewOutputWindow( W, H, mc, (options.id !== undefined) ? options.id : view.id + "_mlr_mask", 32, true );
   MLRWriteStrips( w.mainView, UndoFlag_NoSwapFile, ( y0, rows ) => MLRMaskStrip( maskPlan, y0, rows ), { stripRows } );
   const v = w.mainView;
   if ( options.result !== undefined )
      MLRSetResultProperties( v, options.result, options.adjust, options.reflections );
   v.setPropertyValue( "MLR:MaskMode", maskPlan.mode, PropertyType_String,
                       PropertyAttribute_Storable | PropertyAttribute_Permanent );
   v.setPropertyValue( "MLR:MaskComponents", maskPlan.components, PropertyType_String,
                       PropertyAttribute_Storable | PropertyAttribute_Permanent );
   MLRSetNumberProperty( v, "MLR:MaskScale", maskPlan.scale );
   MLRSetJSONProperty( v, "MLR:Accepted", lattices.map( L => L.accepted === true ) );
   if ( options.show !== false )
      w.show();
   return { window: w, id: v.id, mode: maskPlan.mode, scale: maskPlan.scale };
}

// ----------------------------------------------------------------------------
// Distortion grid (pattern-offset map)
// ----------------------------------------------------------------------------

/*
 * Draws the distortion-grid data of MLRFieldMapGrid() into a new 8-bit RGB
 * window <id>_mlr_grid (long side 2048 px): reference grid grey, displaced
 * grid in colour, measured offsets as arrows, the tilt arrow, sources as
 * crosses, the fitted centre, and the caption.
 *
 * options: result, show. Returns { window, id }.
 */
function MLRDrawGrid( view, grid, options )
{
   const bw = grid.bitmap.width;
   const bh = grid.bitmap.height;
   const k = grid.bitmap.scale;
   const bmp = new Bitmap( bw, bh );
   bmp.fill( 0xff101418 );
   const g = new Graphics( bmp );
   try
   {
      g.antialiasing = true;
      g.textAntialiasing = true;
      function Polyline( line )
      {
         for ( let i = 1; i < line.length; ++i )
            g.drawLine( k*line[i - 1].x, k*line[i - 1].y, k*line[i].x, k*line[i].y );
      }
      function Arrow( a, colour, width )
      {
         g.pen = new Pen( colour, width );
         const x0 = k*a.from.x;
         const y0 = k*a.from.y;
         const x1 = k*a.to.x;
         const y1 = k*a.to.y;
         g.drawLine( x0, y0, x1, y1 );
         const t = Math.atan2( y1 - y0, x1 - x0 );
         const h = 14;
         g.drawLine( x1, y1, x1 - h*Math.cos( t - 0.4 ), y1 - h*Math.sin( t - 0.4 ) );
         g.drawLine( x1, y1, x1 - h*Math.cos( t + 0.4 ), y1 - h*Math.sin( t + 0.4 ) );
      }
      g.pen = new Pen( 0xff707880, 1 );
      for ( const line of grid.reference )
         Polyline( line );
      g.pen = new Pen( 0xff40c0ff, 2 );
      for ( const line of grid.displaced )
         Polyline( line );
      for ( const a of grid.arrows )
         Arrow( a, 0xffffc040, 3 );
      if ( grid.tilt !== null )
         Arrow( grid.tilt, 0xffff6060, 3 );
      g.pen = new Pen( 0xffffffff, 2 );
      for ( const c of grid.crosses )
      {
         g.drawLine( k*c.x - 12, k*c.y, k*c.x + 12, k*c.y );
         g.drawLine( k*c.x, k*c.y - 12, k*c.x, k*c.y + 12 );
      }
      if ( grid.centre !== null )
      {
         g.pen = new Pen( 0xff60ff60, 2 );
         g.drawCircle( k*grid.centre.x, k*grid.centre.y, 10 );
      }
      g.pen = new Pen( 0xffffffff, 1 );
      g.font = new Font( "Helvetica", 14 );
      for ( let i = 0; i < grid.caption.length; ++i )
         g.drawText( 16, 28 + 22*i, grid.caption[i] );
   }
   finally
   {
      g.end();
   }
   const w = MLRNewOutputWindow( bw, bh, 3, view.id + "_mlr_grid", 8, false );
   w.mainView.beginProcess( UndoFlag_NoSwapFile );
   try
   {
      w.mainView.image.blend( bmp );
   }
   finally
   {
      w.mainView.endProcess();
   }
   if ( options.result !== undefined )
      MLRSetResultProperties( w.mainView, options.result );
   if ( options.show !== false )
      w.show();
   return { window: w, id: w.mainView.id };
}

// ----------------------------------------------------------------------------
// Text report
// ----------------------------------------------------------------------------

function MLRFormatNumber( v, digits )
{
   return (typeof v === "number" && isFinite( v )) ? v.toFixed( digits ) : "-";
}

/*
 * The report of a session run as text lines (console and file): the plan,
 * every source with its lattices (design 7.7 step 7), measured ghost discs
 * ("measured, not removed"), the pattern-offset map tier (design 7.11; the
 * text form of the distortion grid), warnings and timings.
 */
/*
 * M11h (design 7.29, D148): the report line of a pattern marked by hand
 * under rules 2: where the middle came from, the guard, the sky.
 */
function MLRMarkedReportText( R )
{
   const from = { middle: "centre from the middle mark", ghost: "centre from the centre ghost", saved: "centre from the saved offset",
                  pair: "centre from the marks", corner: "centre from the marks", star: "centre at the star" };
   let t = "marked by hand: " + (from[R.centreFrom] || "centre from " + R.centreFrom);
   if ( (R.centreFrom === "ghost" || R.centreFrom === "saved") && R.centreFactor > 0 && R.centreFactor !== 1 )
      t += ", scaled " + MLRFormatNumber( R.centreFactor, 2 );
   t += "; " + ((R.kept === "marks") ? "the marks used as placed" : "fitted") + ", " + MLRFormatNumber( R.moved.maxPx, 0 ) +
        " px from the marks" + (R.weak ? ", weak" : "");
   if ( R.second !== null && R.second !== undefined )
      t += "; a second fit after the first ended " + MLRFormatNumber( R.second.first.maxPx, 0 ) + " px away" +
           (R.second.stood ? "" : ", which did not stand either");
   if ( R.discSky === true )
      t += "; sky: a plane under each reflection (" + MLRFormatNumber( MLR_DISC_SKY_PATCH, 1 ) + " R)";
   return t;
}

function MLRTextReport( result, plan, extra )
{
   const lines = [];
   const p = plan.summary;
   lines.push( "MicroLensReflection Removal " + VERSION + ": " + p.width + "x" + p.height + "x" + p.channelCount );
   lines.push( "  camera " + (p.camera || "none") + " (" + p.cameraMethod + "), train " + (p.train || "none") +
               " (" + p.trainMethod + "), filter " + (p.filter.name || "none") + " (" + p.filter.kind + ")" );
   lines.push( "  pitch " + MLRFormatNumber( p.pitchUm, 3 ) + " um, binning " + p.binning + ", sampling " +
               MLRFormatNumber( p.sImgUm, 3 ) + " um, f/" + MLRFormatNumber( p.focalRatio, 2 ) + ", obstruction " +
               MLRFormatNumber( p.obstruction, 2 ) + ", s " + ((p.s !== null) ? p.s.toFixed( 5 ) : "fitted") +
               ", fit factor " + p.factor );
   // M11j (design 7.30, D159): another filter's saved vane angles
   if ( p.vanesFrom !== undefined )
      lines.push( "  vane angles from " + p.vanesFrom + ": " + p.vanes.map( a => MLRFormatNumber( a, 1 ) ).join( ", " ) + " deg" );
   if ( result.sources.length === 0 )
      lines.push( "  no lattice accepted: the image is unchanged" );
   for ( const s of result.report )
   {
      lines.push( "  source " + s.id + ": (" + MLRFormatNumber( s.x, 1 ) + ", " + MLRFormatNumber( s.y, 1 ) + ") +/- " +
                  MLRFormatNumber( s.sigma, 1 ) + " px, method " + s.method + (s.inFrame ? "" : ", outside the image") +
                  (s.note.length > 0 ? " (" + s.note + ")" : "") );
      lines.push( "    pattern centre (" + MLRFormatNumber( s.patternCentre.x, 1 ) + ", " +
                  MLRFormatNumber( s.patternCentre.y, 1 ) + "), offset (" + MLRFormatNumber( s.offset.x, 1 ) + ", " +
                  MLRFormatNumber( s.offset.y, 1 ) + ") px" + (s.ambiguousCentre ? ", AMBIGUOUS by one lattice step" : "") );
      for ( const L of s.lattices )
         lines.push( "    lattice " + L.id + ": K " + MLRFormatNumber( L.K, 1 ) + " px, s " + MLRFormatNumber( L.s, 5 ) +
                     (L.sFixed ? " (fixed)" : "") + ", ladder " + L.ladder.slice( 0, 3 ).map( v => v.toFixed( 1 ) ).join( " / " ) +
                     " px, disc " + MLRFormatNumber( L.discRadius, 1 ) + " px, eps " + MLRFormatNumber( L.epsilon, 3 ) +
                     ", h " + MLRFormatNumber( L.hMm, 2 ) + " mm" + (L.effective ? " (effective)" : "") +
                     ", kappa " + MLRFormatNumber( L.kappa, 3 ) + ((L.kappaFit !== null && L.kappaFit !== undefined) ?
                        " (fit " + MLRFormatNumber( L.kappaFit.kappa, 3 ) + " +/- " + MLRFormatNumber( L.kappaFit.sigma, 3 ) +
                        (L.kappaFit.used ? ", used" : ", held at 0") + ")" : "") +
                     ", z " + MLRFormatNumber( L.z, 1 ) + ", " + (L.accepted ? "accepted" : "not accepted") +
                     " [" + L.channels.map( c => "ch" + c.channel + (c.accepted ? "+" : "-") ).join( " " ) + "]" );
      // M11h (design 7.29, D148): a pattern marked by hand under rules 2
      for ( const L of s.lattices )
         if ( L.marked === true && L.markedReport !== null && L.markedReport !== undefined && L.markedReport.rules === 2 )
            lines.push( "    lattice " + L.id + " " + MLRMarkedReportText( L.markedReport ) );
      // M11j (design 7.30, D158): the vane shadows of each lattice, found or
      // why not (from the lattice as the pipeline returns it)
      const src = result.sources.find( q => q.id === s.id );
      for ( const L of (src !== undefined) ? src.lattices : [] )
      {
         const v = MLRVaneRuleText( L );
         if ( v.length > 0 )
            lines.push( "    lattice " + L.id + " vanes: " + v );
      }
      if ( s.fluxCheck !== null && s.fluxCheck !== undefined )
         lines.push( "    flux check: reflected " + MLRFormatNumber( s.fluxCheck.reflected, 2 ) + ", source " +
                     MLRFormatNumber( s.fluxCheck.star, 2 ) + (s.fluxCheck.complete ? "" : " (lower bound)") + ", ratio " +
                     MLRFormatNumber( s.fluxCheck.ratio, 4 ) );
      for ( const r of (s.rejectedCandidates || []) )
         lines.push( "    rejected candidate at (" + MLRFormatNumber( r.x, 1 ) + ", " + MLRFormatNumber( r.y, 1 ) +
                     "): reflected/star flux ratio " + MLRFormatNumber( r.ratio, 2 ) );
      for ( const e of s.ghost )
         lines.push( "    centre ghost R0 " + MLRFormatNumber( e.R0, 1 ) + " px at (" + MLRFormatNumber( e.cx, 1 ) + ", " +
                     MLRFormatNumber( e.cy, 1 ) + ")" +
                     ((e.perChannel !== undefined) ? ", radius " + e.perChannel.map( p => MLRFormatNumber( p.radius, 1 ) ).join( "/" ) +
                                                     " px, amplitude " + e.perChannel.map( p => (p.amplitude > 0) ?
                                                        p.amplitude.toExponential( 2 ) + (p.accepted ? "" : "?") : "0" ).join( "/" ) : "") +
                     ": " + (e.note || "measured, not removed") );
   }
   // M11k (design 7.7, D173): the patterns refused for want of a source
   for ( const e of (result.noSource || []) )
      lines.push( "  " + MLRNoSourceReportLine( e, MLRNoSourceState( result, e ) ) );
   // M11i (design 7.29, D149): the retry's third step, when it was considered
   const sky = MLRDiscSkyReportLine( result.located );
   if ( sky.length > 0 )
      lines.push( "  " + sky );
   const fm = result.fieldMap;
   if ( fm !== null && fm !== undefined )
   {
      if ( fm.tier === 0 )
         lines.push( "  pattern-offset map: no positions" );
      else if ( fm.tier === 1 )
         lines.push( "  pattern-offset map: " + fm.count + " position (too few for a model); offset saved per filter" );
      else
         lines.push( "  pattern-offset map: " + fm.count + " positions, " + fm.label + ", k1 " + fm.k1.toExponential( 3 ) +
                     (fm.k3Kept ? ", k3 " + fm.k3.toExponential( 3 ) : "") + ", rms " + MLRFormatNumber( fm.rms, 2 ) + " px" );
   }
   for ( const w of plan.warnings.concat( result.warnings ) )
      lines.push( "  warning: " + w );
   if ( extra !== undefined && extra !== null )
      for ( const l of extra )
         lines.push( "  " + l );
   return lines;
}

#endif   // __MLROutputs_js

// ----------------------------------------------------------------------------
// EOF MLROutputs.js - Released 2026-12-31
