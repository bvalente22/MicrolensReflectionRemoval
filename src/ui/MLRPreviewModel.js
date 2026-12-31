// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRPreviewModel.js - Released 2026-12-31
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
 * What the dialog's preview shows (design sections 7.15 and 7.19, milestone
 * M10), computed from the cached fit products of a detected MLRSession by
 * the same core calls that Apply uses:
 *
 *    model = new MLRPreviewModel( session )         after session.detect()
 *    model.setAdjust( adjust )                      new plan; layers stale
 *                                                   only if geometry moved
 *    grid  = model.overview                         the 1:bO grid
 *    grid  = model.draft                            the 1:2bO grid (the
 *                                                   overlay on large frames)
 *    grid  = model.tile( x0, y0, width, height, scale )   a detail tile
 *    planes = model.planes( grid, viewName )        what a view shows
 *    model.renderARGB( grid, viewName, out, display, draft )   32-bit pixels
 *    o     = model.outline( grid )                 the pattern overlay (M10)
 *    model.renderOutlineARGB( grid, out )           its 32-bit picture
 *
 * A grid holds the block means B of the image, the smooth model S (sky plus
 * halo) at block centres, the two layers at amount 1 (MLRCorrectionLayers())
 * and the composed After (MLRComposeCorrection()). An amount change only
 * recomposes; a geometry change renders the layers again; a display change
 * (the Stretch row) renders the bitmap only. counters counts the layer
 * renders and compositions, so a test can check that a stretch change does
 * neither.
 *
 * M11e (design 7.27, D122, D123): the background floor. With MLRAdjust.floor
 * on, a fourth grid, the floor grid (16 px cells: the block means, its own
 * layers, its After and smooth level, MLRFloor.js), gives the map that every
 * grid's composition takes, the same map Apply makes, so the 1:1 tile equals
 * Apply. A floor change (on, the level, Follow, a new area) makes the map
 * again and recomposes: no layer is rendered (counters.floor counts the
 * maps, counters.floorGrid the floor grid's own layers and compositions).
 * The Leftover view stays the model's: the After without the floor.
 *
 *    map    = model.floorMap()                     null when off or refused
 *    report = model.floorReport()                  MLRFloorReport(), or null
 *
 * M11f (design 7.27, D130, D131): a reflection's own floor value is not
 * geometry: it leaves the geometry key and joins the floor's, so a value
 * change makes one map and one composition and renders no layer. Each
 * reflection with a value is drawn alone on the floor grid once per
 * geometry (counters.floorOwn).
 *
 *    r      = model.floorReflection( sourceId, key )   the selected
 *                                                  reflection's value, level
 *                                                  and share left in, or null
 *
 * D302 (design 7.43): the picture keeps its resolution while a value
 * changes. Where only single reflections changed since a grid's layers were
 * made, the layers are drawn again in the boxes of those reflections alone
 * (MLRReflectionBox()), sample for sample what a whole render gives. Any
 * other geometry change may be drawn as a draft (while a control is dragged):
 * the layers from a grid twice as coarse, read between its samples, taken
 * from the grid's own block means, so that the stars and the grain stay as
 * they are; the settled render makes the exact ones. counters.boxes counts
 * the renders of boxes, counters.drafts the drafts (both also in layers).
 *
 * D303, D304 (design 7.44): what helps the eye, in every view but Removed,
 * alone or together, by display.starless and display.contrast (null: off,
 * else the slider's 0 ... 100). The stars are those a star removal tool took
 * out of the image once (setStarless()); they are taken off whatever the
 * view shows, so the tool never runs again for an edit. The contrast
 * (MLRContrast.js) is measured once, on the correction as fitted, and stays
 * (D305), but for a centre reflection found later (D318, m_FollowGhosts());
 * counters.contrast counts the measurements.
 *
 *    model.setStarless( planes )                   the image without its
 *                                                  stars, or null
 *    model.setNebula( sky )                        the nebula worked out from
 *                                                  other filters (D315; cells,
 *                                                  width, height, factor), or
 *                                                  null; hidden by
 *                                                  display.nebula
 *    model.keepDisplay( old )                      a new model of the same
 *                                                  image shows as the old
 *    n     = model.margin( display, scale )        samples a tile needs past
 *                                                  the part in view
 *
 * Pure JavaScript over typed arrays and the core (no PJSR object): the
 * session supplies the channels and the fit.
 */

#ifndef __MLRPreviewModel_js
#define __MLRPreviewModel_js

#include "../core/MLRContrast.js"
#include "../core/MLRDisplay.js"
#include "../core/MLRPipeline.js"

var MLR_PREVIEW_VIEWS = [ "Before", "After", "Removed", "Leftover" ];

#define MLR_PREVIEW_STAR_KEEP    1.1   // D303: a star stays in view within 1.1 radii of its centre reflection
#define MLR_PREVIEW_STAR_FREE    1.5   // and is out of it past 1.5
#define MLR_PREVIEW_STAR_TAKEN   0.2   // D320: only where the tool took this share of the reflection's edge with it

/*
 * D302: the layers of a tile read bilinearly off those of a tile twice as
 * coarse: MLRCorrectionLayers()'s result for the tile, with the edges of the
 * discs a sample softer.
 */
function MLRPreviewDraftLayers( plan, tile )
{
   const w = tile.width;
   const h = tile.height;
   // the sample i of the tile lies at (x0 + i + 0.5)/2 - 0.5 of the coarse
   // one's: a quarter of a sample to either side of a centre
   const At = ( origin, n ) =>
   {
      const first = Math.max( 0, Math.floor( (origin + 0.5)/2 - 0.5 ) );
      const at = new Int32Array( n );
      const f = new Float64Array( n );
      for ( let i = 0; i < n; ++i )
      {
         const u = Math.max( first, (origin + i + 0.5)/2 - 0.5 ) - first;
         at[i] = Math.floor( u );
         f[i] = u - at[i];
      }
      return { first, at, f, size: at[n - 1] + 2 };
   };
   const X = At( tile.x0, w );
   const Y = At( tile.y0, h );
   const coarse = MLRCorrectionLayers( plan, MLRNewTile( X.first, Y.first, X.size, Y.size, 2*tile.scale ) );
   const Read = a =>
   {
      const out = new Float32Array( w*h );
      for ( let j = 0; j < h; ++j )
      {
         const r0 = Y.at[j]*X.size;
         const r1 = r0 + X.size;
         const fy = Y.f[j];
         const row = j*w;
         for ( let i = 0; i < w; ++i )
         {
            const k = X.at[i];
            const fx = X.f[i];
            out[row + i] = (1 - fy)*((1 - fx)*a[r0 + k] + fx*a[r0 + k + 1]) + fy*((1 - fx)*a[r1 + k] + fx*a[r1 + k + 1]);
         }
      }
      return out;
   };
   return { lattice: coarse.lattice.map( Read ), ghost: (coarse.ghost !== null) ? coarse.ghost.map( Read ) : null, tile };
}

/*
 * Colours of the pattern overlay by MLROutlineMap() code: none, a lattice
 * disc (cyan), a disc of a further copy (magenta), a ghost (orange), a vane's
 * shadow (yellow-green), a reflection that is disabled (red; D368).
 */
var MLR_PREVIEW_OUTLINE_COLOURS = [ 0x00000000, 0xff00e5ff, 0xffff4fd8, 0xffffa040, 0xffb8ff40, 0xffff4040 ];

var MLRPreviewModel = class
{
   /*
    * source: { channels, width, height, result (MLRRunPipeline()), pipeline
    * (the plan's pipeline options) }, e.g. a detected MLRSession through
    * MLRPreviewModelSource().
    */
   constructor( source, options )
   {
      const o = options || {};
      this.channels = source.channels;
      this.W = source.width;
      this.H = source.height;
      this.nc = source.channels.length;
      this.result = source.result;
      this.pipeline = source.pipeline || {};
      this.skyModels = (this.result.located !== null && this.result.located !== undefined) ? this.result.located.skyModels : null;
      this.floorK = (this.pipeline.floorK !== undefined) ? this.pipeline.floorK : MLR_REMOVAL_FLOOR_K;
      this.saturation = (o.saturation > 0) ? o.saturation : 1;
      this.bO = (o.overviewFactor > 0) ? o.overviewFactor : MLRDisplayOverviewFactor( this.W, this.H );
      this.counters = { layers: 0, compose: 0, smooth: 0, outline: 0, floor: 0, floorGrid: 0, floorOwn: 0, boxes: 0, drafts: 0, contrast: 0 };
      this.adjust = MLRNewAdjust( {} );
      this.plan = this.m_Plan( this.adjust );
      this.geometryKey = this.m_GeometryKey( this.adjust );
      // M11e: the floor grid, its area's statistics and its map, made when
      // the floor is first on
      this.floor = null;
      // the halo sources for S
      this.halos = [];
      for ( const s of this.result.sources )
         if ( s.halo !== null && s.halo !== undefined )
         {
            const at = (s.fitPosition !== undefined && s.fitPosition !== null) ? s.fitPosition : { x: s.x, y: s.y };
            this.halos.push( { x: at.x, y: at.y, halo: s.halo } );
         }
      this.cores = this.plan.cores.slice();
      for ( const s of this.result.sources )
         if ( s.rCore > 0 && !this.cores.some( k => k.x === s.x && k.y === s.y ) )
            this.cores.push( { x: s.x, y: s.y, rCore: s.rCore } );
      this.overview = this.m_Grid( 0, 0, Math.ceil( this.W/this.bO ), Math.ceil( this.H/this.bO ), this.bO );
      const d = 2*this.bO;
      this.draft = this.m_Grid( 0, 0, Math.ceil( this.W/d ), Math.ceil( this.H/d ), d );
      this.stats = MLRDisplayStatistics( this.overview.B, this.overview.tile.width, this.overview.tile.height, {
         smooth: this.overview.S, cores: this.cores, scale: this.bO, saturation: this.saturation } );
      // the Removed view's scales: each layer's 99.9th percentile at amount 1
      this.m_Ensure( this.overview );
      this.removedScale = { lattice: [], ghost: [] };
      for ( let c = 0; c < this.nc; ++c )
      {
         this.removedScale.lattice.push( MLRDisplayPositiveQuantile( this.overview.layers.lattice[c], 0.999 ) );
         this.removedScale.ghost.push( 0 );
         this.m_RemovedGhostScale( c );
      }
      // D304: the correction as fitted, which the contrast is measured on;
      // D318: and the centre reflections that it takes out
      this.fitted = this.overview.after;
      this.fittedGhosts = this.m_Ghosts( this.plan );
      // D348: true once setFitted() gave the one with fitted edges
      this.fittedEdges = false;
      // D303: the image without its stars; D315: its nebula; and D304: the
      // contrast's fixed part, one for each choice of what is hidden
      // (m_Shows()), made when first asked for
      this.starless = null;
      this.nebula = null;
      this.contrast = {};
   }

   /*
    * D303: the image without its stars, one whole channel each (a star
    * removal tool's result), or null.
    */
   setStarless( planes )
   {
      this.starless = (planes !== undefined && planes !== null) ? planes : null;
      delete this.contrast.starless;
      delete this.contrast.both;
   }

   /*
    * D315: the nebula of the image in cells (MLROtherFilterSky()), or null.
    */
   setNebula( sky )
   {
      const s = (sky !== undefined && sky !== null && sky.cells !== null) ? sky : null;
      if ( s === this.nebula )
         return;
      this.nebula = s;
      delete this.contrast.nebula;
      delete this.contrast.both;
   }

   /*
    * The pattern's places and sizes: the contrast measured for one model
    * holds for another while these are the same.
    */
   m_PatternKey()
   {
      return JSON.stringify( [ this.W, this.H, this.nc, this.result.lattices.map( L =>
         [ L.patternCentre.x, L.patternCentre.y, L.K, L.discRadius ].map( v => Math.round( v ) ) ) ] );
   }

   /*
    * D305: a new model of the same image (Refit amplitudes, Reset, a
    * pattern marked by hand) shows it as the old one did: the stars, and the
    * contrast where the patterns are the same.
    */
   keepDisplay( old )
   {
      if ( old === null || old === undefined || old.W !== this.W || old.H !== this.H || old.nc !== this.nc )
         return;
      this.starless = old.starless;
      this.nebula = old.nebula;
      const Lacks = ( a, b ) => b.fittedGhosts.some( k => a.fittedGhosts.indexOf( k ) < 0 );
      if ( old.m_PatternKey() !== this.m_PatternKey() || Lacks( old, this ) )
         return;
      this.contrast = old.contrast;
      if ( Lacks( this, old ) || old.fittedEdges )
      {
         this.fitted = old.fitted;
         this.fittedGhosts = old.fittedGhosts;
         this.fittedEdges = old.fittedEdges;
      }
   }

   /*
    * The centre reflections that a plan takes out.
    */
   m_Ghosts( plan )
   {
      return (plan.ghosts || []).filter( g => g.perChannel.some( pc => pc.geometry !== null && pc.amplitude > 0 ) )
                                .map( g => g.sourceId + "/" + MLRAdjustGhostKey( g.ghost ) );
   }

   /*
    * D318 (design 7.49): a centre reflection taken out that the correction
    * as fitted did not have (Fit edges found it, or its box was ticked). A
    * contrast measured without it takes its light for the star's glow: it
    * hides the reflection in Before and shows a dark ring in After. So the
    * contrast is measured once more, with it; taking it back measures
    * nothing, and the light left then shows.
    */
   m_FollowGhosts()
   {
      const found = this.m_Ghosts( this.plan ).filter( k => this.fittedGhosts.indexOf( k ) < 0 );
      if ( found.length === 0 )
         return;
      this.m_MeasureOn( this.adjust );
      this.fittedGhosts = this.fittedGhosts.concat( found );
   }

   /*
    * The contrast measured anew, when next asked for, on the correction with
    * the patterns as adjust draws them. Returns the plan.
    */
   m_MeasureOn( adjust )
   {
      const { centre, ghostEdges, stacks, places } = JSON.parse( MLRAdjustToJSON( adjust ) );
      const g = this.overview;
      const plan = this.m_Plan( MLRNewAdjust( { centre, ghostEdges, stacks, places } ) );
      this.fitted = MLRComposeCorrection( plan, g.B, MLRCorrectionLayers( plan, g.tile ), g.tile,
                                          { skyModels: this.skyModels, floorK: this.floorK } ).out;
      this.contrast = {};
      return plan;
   }

   /*
    * D348 (design 7.62): the correction as fitted is the one with the edges
    * that the detection fitted (adjust: with them, and nothing else).
    */
   setFitted( adjust )
   {
      this.fittedGhosts = this.m_Ghosts( this.m_MeasureOn( adjust ) );
      this.fittedEdges = true;
   }

   /*
    * D320: the share of a centre reflection's edge that the star removal tool
    * took out with the star (channel c): the step of what it took across the
    * edge, over that of what goes on evenly there.
    */
   m_EdgeTaken( g, c )
   {
      const amplitude = ((g.perChannel || [])[c] || {}).amplitude;
      if ( !(amplitude > 0) )
         return 0;
      const A = this.channels[c];
      const B = this.starless[c];
      const Ring = ( u, v ) =>
      {
         const list = [];
         for ( let i = 0; i < 180; ++i )
            for ( let k = 0; k < 6; ++k )
            {
               const r = g.R0*(u + (v - u)*(k + 0.5)/6);
               const x = Math.round( g.centre.x + r*Math.cos( i*Math.PI/90 ) );
               const y = Math.round( g.centre.y + r*Math.sin( i*Math.PI/90 ) );
               if ( x >= 0 && y >= 0 && x < this.W && y < this.H )
                  list.push( A[y*this.W + x] - B[y*this.W + x] );
            }
         return (list.length > 60) ? MLRMedian( list ) : 0;
      };
      const [ a, b, d, e ] = [ [ 0.76, 0.86 ], [ 0.86, 0.96 ], [ 1.04, 1.14 ], [ 1.14, 1.24 ] ].map( q => Ring( ...q ) );
      return (b - d - 0.9*((a - b) + (d - e)))/amplitude;
   }

   /*
    * The stars of a grid's samples (the image less the image without them).
    * Where the tool took part of a centre reflection with its star (R49, Sirius;
    * D320: m_EdgeTaken()), the star stays in view under that reflection when it is
    * removed: its light counts from MLR_PREVIEW_STAR_KEEP radii on, in full past
    * MLR_PREVIEW_STAR_FREE.
    */
   m_Stars( grid )
   {
      // D319: Fit edges finds others
      const ghosts = [];
      for ( const s of this.result.sources )
         for ( const g of MLRAdjustGhosts( s, this.adjust ) )
            if ( g.selected && (g.accepted || g.forced) && g.centre && g.R0 > 0 && this.m_StarWith( g ) )
               ghosts.push( g );
      const about = ghosts.map( g => g.sourceId + "/" + MLRAdjustGhostKey( g ) ).join( " " );
      if ( grid.stars === undefined || grid.starsOf !== this.starless || grid.starsAbout !== about )
      {
         const t = grid.tile;
         const rect = { x0: t.x0, y0: t.y0, width: t.width, height: t.height };
         grid.stars = grid.B.map( ( B, c ) =>
         {
            const T = MLRDisplayBlockMeans( this.starless[c], this.W, this.H, t.scale, rect );
            for ( let q = 0; q < T.length; ++q )
               T[q] = B[q] - T[q];
            return T;
         } );
         for ( const g of ghosts )
            this.m_KeepStar( grid, g.centre.x, g.centre.y, g.R0 );
         grid.starsOf = this.starless;
         grid.starsAbout = about;
      }
      return grid.stars;
   }

   /*
    * D320: whether a star stays in view for a centre reflection g; found once
    * for what the tool gave.
    */
   m_StarWith( g )
   {
      if ( this.starTaken === undefined || this.starTaken.of !== this.starless )
         this.starTaken = { of: this.starless, share: {} };
      const key = g.sourceId + "/" + MLRAdjustGhostKey( g );
      if ( this.starTaken.share[key] === undefined )
         this.starTaken.share[key] = Math.max( ...this.starless.map( ( S, c ) => this.m_EdgeTaken( g, c ) ) );
      return this.starTaken.share[key] > MLR_PREVIEW_STAR_TAKEN;
   }

   m_KeepStar( grid, x, y, R )
   {
      const t = grid.tile;
      const r0 = MLR_PREVIEW_STAR_KEEP*R;
      const r1 = MLR_PREVIEW_STAR_FREE*R;
      const At = ( v, from, n ) => Math.max( 0, Math.min( n, Math.floor( v/t.scale ) - from ) );
      const i1 = At( x + r1 + t.scale, t.x0, t.width );
      const j1 = At( y + r1 + t.scale, t.y0, t.height );
      for ( let j = At( y - r1, t.y0, t.height ); j < j1; ++j )
         for ( let i = At( x - r1, t.x0, t.width ); i < i1; ++i )
         {
            const r = Math.hypot( (t.x0 + i + 0.5)*t.scale - 0.5 - x, (t.y0 + j + 0.5)*t.scale - 0.5 - y );
            const u = Math.max( 0, Math.min( 1, (r - r0)/(r1 - r0) ) );
            for ( const D of grid.stars )
               D[j*t.width + i] *= u*u*(3 - 2*u);
         }
   }

   /*
    * D315: the nebula on a grid's samples: the mean of a few places in each.
    */
   m_Nebula( grid )
   {
      if ( grid.nebula === undefined || grid.nebulaOf !== this.nebula )
      {
         const t = grid.tile;
         const s = this.nebula;
         const n = Math.min( 4, Math.max( 1, Math.ceil( t.scale/s.factor ) ) );
         grid.nebula = grid.B.map( ( B, c ) =>
         {
            const D = new Float32Array( B.length );
            const N = s.cells[c];
            if ( N === undefined || N === null )
               return D;
            for ( let j = 0, q = 0; j < t.height; ++j )
               for ( let i = 0; i < t.width; ++i, ++q )
               {
                  let sum = 0;
                  for ( let b = 0; b < n; ++b )
                  {
                     const y = Math.min( s.height - 1, Math.max( 0, (t.y0 + j + (b + 0.5)/n)*t.scale/s.factor - 0.5 ) );
                     for ( let a = 0; a < n; ++a )
                        sum += MLRBilinearAt( N, s.width, s.height,
                                              Math.min( s.width - 1, Math.max( 0, (t.x0 + i + (a + 0.5)/n)*t.scale/s.factor - 0.5 ) ), y );
                  }
                  D[q] = sum/(n*n);
               }
            return D;
         } );
         grid.nebulaOf = this.nebula;
      }
      return grid.nebula;
   }

   /*
    * Planes of a grid less what is hidden (m_Shows()'s hidden): its stars,
    * its nebula or both.
    */
   m_Without( grid, planes, hidden )
   {
      const parts = [];
      if ( hidden === "starless" || hidden === "both" )
         parts.push( this.m_Stars( grid ) );
      if ( hidden === "nebula" || hidden === "both" )
         parts.push( this.m_Nebula( grid ) );
      return planes.map( ( X, c ) =>
      {
         const out = Float32Array.from( X );
         for ( const part of parts )
         {
            const D = part[c];
            for ( let q = 0; q < out.length; ++q )
               out[q] -= D[q];
         }
         return out;
      } );
   }

   /*
    * D304: the contrast's fixed part (MLRContrastField()), measured once on
    * the overview with the correction as fitted.
    */
   m_ContrastField( hidden )
   {
      const name = (hidden === "") ? "stars" : hidden;
      this.m_FollowGhosts();
      if ( this.contrast[name] === undefined )
      {
         const starless = hidden === "starless" || hidden === "both";
         const g = this.overview;
         const pattern = g.B.map( ( B, c ) => B.map( ( v, q ) => v - this.fitted[c][q] ) );
         let radius = 0;
         for ( const L of this.result.lattices )
            radius = Math.max( radius, L.discRadius || 0 );
         if ( !(radius > 0) )
            for ( const s of this.result.sources )
               for ( const ghost of (s.ghosts || []) )
                  radius = Math.max( radius, ghost.R0 || 0 );
         this.contrast[name] = MLRContrastField( (hidden !== "") ? this.m_Without( g, this.fitted, hidden ) : this.fitted, pattern, {
            width: g.tile.width, height: g.tile.height, scale: g.tile.scale,
            noise: (starless ? this.starless : this.channels).map( X => MLRContrastNoise( X, this.W, this.H ) ),
            radius: (radius > 0) ? radius : Math.max( this.W, this.H )/20,
            centres: this.result.sources.map( s => ( { x: s.x, y: s.y } ) ) } );
         ++this.counters.contrast;
      }
      return this.contrast[name];
   }

   /*
    * What a display hides ("", "starless", "nebula" or "both"), and its
    * contrast (0 ... 100, or -1).
    */
   m_Shows( display, viewName )
   {
      const on = viewName !== "Removed" && display !== null && display !== undefined;
      const stars = on && display.starless === true && this.starless !== null;
      const nebula = on && display.nebula === true && this.nebula !== null;
      return { hidden: (stars && nebula) ? "both" : (stars ? "starless" : (nebula ? "nebula" : "")),
               contrast: (on && typeof display.contrast === "number") ? display.contrast : -1 };
   }

   /*
    * D305: the samples a tile at a scale needs on each side past the part
    * in view, so that the picture is the same wherever the tile is cut.
    */
   margin( display, scale )
   {
      const shows = this.m_Shows( display, "After" );
      return (shows.contrast >= 0) ? MLRContrastMargin( this.m_ContrastField( shows.hidden ), scale ) : 0;
   }

   /*
    * D304: planes of a grid (those of the channels in list) as the contrast
    * shows them, 0 ... 1. The last picture is kept, and only where the
    * planes changed since is it made again (a control dragged changes one
    * reflection); the smoothing reads only a margin of samples around, so
    * that is the same picture.
    */
   m_Contrast( grid, planes, hidden, strength, linked, list )
   {
      const field = this.m_ContrastField( hidden );
      if ( grid.contrastOf !== field || grid.contrastLinked !== linked )
      {
         grid.contrastLevels = MLRContrastLevels( field, grid.tile, linked );
         grid.contrastOf = field;
         grid.contrastLinked = linked;
      }
      const key = [ strength, linked, hidden, list.join() ].join( ";" );
      const last = grid.contrastLast;
      if ( last === undefined || last === null || last.field !== field || last.key !== key )
      {
         grid.contrastLast = { field, key,
                               read: list.map( c => Float32Array.from( planes[c] ) ),
                               shown: list.map( c => MLRContrastPlane( planes[c], grid.contrastLevels[c], field, grid.tile, strength ) ) };
         return grid.contrastLast.shown;
      }
      list.forEach( ( c, i ) => this.m_ContrastAgain( grid, planes[c], grid.contrastLevels[c], field, strength, last.read[i], last.shown[i] ) );
      return last.shown;
   }

   /*
    * The part of a contrast picture (shown) whose samples are no longer
    * those it was made from (read), made again in place.
    */
   m_ContrastAgain( grid, plane, levels, field, strength, read, shown )
   {
      const t = grid.tile;
      const w = t.width;
      const h = t.height;
      let i0 = w;
      let i1 = -1;
      let j0 = h;
      let j1 = -1;
      for ( let j = 0; j < h; ++j )
      {
         const row = j*w;
         let a = 0;
         while ( a < w && plane[row + a] === read[row + a] )
            ++a;
         if ( a === w )
            continue;
         let b = w - 1;
         while ( plane[row + b] === read[row + b] )
            --b;
         i0 = Math.min( i0, a );
         i1 = Math.max( i1, b );
         j0 = Math.min( j0, j );
         j1 = j;
      }
      if ( j1 < 0 )
         return;
      const m = MLRContrastMargin( field, t.scale );
      const Box = d => [ Math.max( 0, i0 - d ), Math.max( 0, j0 - d ), Math.min( w, i1 + 1 + d ), Math.min( h, j1 + 1 + d ) ];
      const [ x0, y0, x1, y1 ] = Box( 2*m );
      const part = { x0: t.x0 + x0, y0: t.y0 + y0, width: x1 - x0, height: y1 - y0, scale: t.scale };
      const Cut = a =>
      {
         const out = new Float32Array( part.width*part.height );
         for ( let j = 0; j < part.height; ++j )
            out.set( a.subarray( (y0 + j)*w + x0, (y0 + j)*w + x1 ), j*part.width );
         return out;
      };
      const again = MLRContrastPlane( Cut( plane ), { level: Cut( levels.level ), gain: Cut( levels.gain ) }, field, part, strength );
      const [ u0, v0, u1, v1 ] = Box( m );
      for ( let j = v0; j < v1; ++j )
      {
         const from = (j - y0)*part.width;
         shown.set( again.subarray( from + u0 - x0, from + u1 - x0 ), j*w + u0 );
      }
      read.set( plane );
   }

   m_Plan( adjust )
   {
      return MLRPipelineRemovalPlan( this.result.sources, this.result.lattices, this.W, this.H, this.nc,
                                     Object.assign( {}, this.pipeline, { adjust } ) );
   }

   /*
    * Everything of an adjust that changes the layers (all but the amounts).
    */
   m_GeometryKey( adjust )
   {
      // M11f (D130): nothing of the floor, the reflections' own values
      // included
      const a = JSON.parse( MLRAdjustToJSON( MLRAdjustWithoutFloor( adjust ) ) );
      delete a.latticeAmount;
      delete a.ghostAmount;
      // a "source" nudge moves the marker alone; nothing removed reads it
      for ( const id in a.nudges )
         delete a.nudges[id].source;
      // M11e (D123): the background floor renders no layer
      delete a.floor;
      return JSON.stringify( a );
   }

   /*
    * M11e: the background floor's key, "" when there is none or it is off
    * (it then changes nothing that is shown). M11f: with the reflections'
    * own values.
    */
   m_FloorKey( adjust )
   {
      if ( !MLRAdjustFloorOn( adjust ) )
         return "";
      const values = [];
      for ( const id of Object.keys( adjust.reflections || {} ) )
         for ( const key of Object.keys( adjust.reflections[id] ) )
            if ( adjust.reflections[id][key].floor !== undefined )
               values.push( [ id, key, adjust.reflections[id][key].floor ] );
      return JSON.stringify( adjust.floor ) + ((values.length > 0) ? JSON.stringify( values ) : "");
   }

   /*
    * M11f (D130): a reflection (MLRFloorReflections()) alone on the floor
    * grid, kept until the geometry changes.
    */
   m_FloorOwn( reflection )
   {
      const f = this.m_FloorGrid();
      if ( f.ownKey !== this.geometryKey )
      {
         f.owns = {};
         f.ownKey = this.geometryKey;
      }
      const id = (reflection.kind === "ghost") ? "G" + reflection.ghost : "D" + reflection.item + ":" + reflection.order;
      if ( f.owns[id] === undefined )
      {
         f.owns[id] = MLRFloorOwn( this.plan, f.grid, reflection );
         ++this.counters.floorOwn;
      }
      return f.owns[id];
   }

   /*
    * M11f (D129): the offsets of the reflections' own values on the floor
    * grid, or null when none has one.
    */
   m_FloorOffsets()
   {
      const list = MLRFloorReflections( this.plan );
      if ( list.length === 0 )
         return null;
      const owns = list.map( r => this.m_FloorOwn( r ) );
      return MLRFloorOffsets( this.floor.grid, this.plan, list, owns );
   }

   /*
    * M11e (D122): the floor grid made fresh where stale: the block means
    * once, the layers when the geometry changed, the After and its smooth
    * level when an amount changed.
    */
   m_FloorGrid()
   {
      if ( this.floor === null )
      {
         const grid = MLRFloorNewGrid( this.W, this.H, MLR_FLOOR_GRID );
         MLRFloorGridMeans( grid, this.channels );
         this.floor = { grid, layerKey: null, afterKey: null, statsKey: null, stats: null, mapKey: null, map: null, report: null,
                        ownKey: null, owns: {} };
      }
      const f = this.floor;
      if ( f.layerKey !== this.geometryKey )
      {
         MLRFloorGridLayers( f.grid, this.plan );
         ++this.counters.floorGrid;
         f.layerKey = this.geometryKey;
         f.afterKey = null;
      }
      const key = this.geometryKey + "|" + this.plan.latticeAmount + "|" + this.plan.ghostAmount;
      if ( f.afterKey !== key )
      {
         MLRFloorGridAfter( f.grid, this.plan, { skyModels: this.skyModels, floorK: this.floorK } );
         ++this.counters.floorGrid;
         f.afterKey = key;
         f.mapKey = null;
      }
      return f;
   }

   /*
    * M11e (D117 to D122): the map of the background floor at the current
    * controls (MLRFloorMap() of the floor grid), or null when the floor is
    * off or its area is refused. Made again only when the floor or what the
    * floor grid composes changed.
    */
   floorMap()
   {
      if ( !MLRAdjustFloorOn( this.adjust ) )
         return null;
      const floor = this.adjust.floor;
      const f = this.m_FloorGrid();
      const areaKey = JSON.stringify( floor.area );
      if ( f.statsKey !== areaKey )
      {
         f.stats = MLRFloorAreaStats( this.channels, this.W, this.H, floor.area );
         f.statsKey = areaKey;
         f.mapKey = null;
      }
      const key = this.m_FloorKey( this.adjust ) + "|" + f.afterKey;
      if ( f.mapKey !== key )
      {
         if ( f.stats.refused !== "" )
         {
            f.map = null;
            f.report = MLRFloorReport( this.plan, null, floor, f.stats, null, null );
         }
         else
         {
            const levels = MLRFloorLevels( f.grid, f.stats, floor.offset, floor.follow === 1, this.m_FloorOffsets() );
            f.map = MLRFloorMap( f.grid, levels.F );
            f.report = MLRFloorReport( this.plan, f.grid, floor, f.stats, levels, f.map );
            ++this.counters.floor;
         }
         f.mapKey = key;
      }
      return f.map;
   }

   /*
    * M11f (D131): the selected reflection under the floor: { value (its own,
    * 0 without one), offset (Floor level), share (of the light it removes,
    * what the floor leaves in) }; null when the floor is off or refused or
    * the plan draws no such reflection. Draws it alone on the floor grid the
    * first time (one render).
    */
   floorReflection( sourceId, key )
   {
      const map = this.floorMap();
      if ( map === null )
         return null;
      const r = MLRFloorFindReflection( this.plan, sourceId, key );
      if ( r === null )
         return null;
      const own = this.m_FloorOwn( r );
      return { value: r.v, offset: this.adjust.floor.offset, share: MLRFloorReflectionShare( this.floor.grid, map, this.plan, r, own ) };
   }

   /*
    * M11e: the background floor's report (MLRFloorReport()) for the dialog's
    * read-out; with the floor off, the area's statistics only. null without
    * an area.
    */
   floorReport()
   {
      const floor = this.adjust.floor;
      if ( floor === undefined || floor === null )
         return null;
      if ( MLRAdjustFloorOn( this.adjust ) )
      {
         this.floorMap();
         return this.floor.report;
      }
      const stats = MLRFloorAreaStats( this.channels, this.W, this.H, floor.area );
      const levels = (stats.refused === "") ? { value: stats.channels.map( s => s.median + floor.offset*s.sigma ) } : null;
      return MLRFloorReport( this.plan, null, floor, stats, levels, null );
   }

   /*
    * The smooth model S of channel c at full-resolution (x, y): the sky
    * model plus the halo of the nearest halo source.
    */
   m_SmoothAt( c, x, y )
   {
      let v = 0;
      if ( this.skyModels !== null && this.skyModels[c] !== undefined && this.skyModels[c] !== null )
         v = MLRSkyModelValue( this.skyModels[c], x, y );
      if ( this.halos.length > 0 )
      {
         let best = null;
         let bestD = Infinity;
         for ( const h of this.halos )
         {
            const dd = (x - h.x)*(x - h.x) + (y - h.y)*(y - h.y);
            if ( dd < bestD )
            {
               bestD = dd;
               best = h;
            }
         }
         v += MLRGhostHaloValue( best.halo, c, x, y, true );
      }
      return v;
   }

   m_Grid( x0, y0, width, height, scale )
   {
      const tile = MLRNewTile( x0, y0, width, height, scale );
      const rect = { x0, y0, width, height };
      const B = [];
      const S = [];
      const half = (scale - 1)/2;
      for ( let c = 0; c < this.nc; ++c )
      {
         B.push( (scale === 1 && x0 === 0 && y0 === 0 && width === this.W && height === this.H) ? this.channels[c] :
                 MLRDisplayBlockMeans( this.channels[c], this.W, this.H, scale, rect ) );
         const s = new Float32Array( width*height );
         for ( let j = 0; j < height; ++j )
         {
            const y = (y0 + j)*scale + half;
            for ( let i = 0; i < width; ++i )
               s[j*width + i] = this.m_SmoothAt( c, (x0 + i)*scale + half, y );
         }
         S.push( s );
      }
      ++this.counters.smooth;
      return { tile, B, S, layers: null, layerKey: null, layerPlan: null, after: null, afterKey: null };
   }

   /*
    * D302: the reflections ([ source id, key ]) by whose own values, or by
    * whose ticks as stacked ones, two geometry keys differ; null when they
    * differ by anything else. D329: the reflections around the star that Fit
    * edges found are none of the orders, and they come and go with the
    * detection's own: a change of them is a change of anything else.
    */
   m_ReflectionsChanged( keyA, keyB )
   {
      const a = JSON.parse( keyA );
      const b = JSON.parse( keyB );
      const Reflections = f =>
      {
         const all = {};
         for ( const id of Object.keys( f.reflections || {} ) )
            for ( const key of Object.keys( f.reflections[id] ) )
               all[id + "|" + key] = JSON.stringify( f.reflections[id][key] );
         for ( const id of Object.keys( f.stacks || {} ) )
         {
            // "S1", or "S1#2" for the second reflector's
            const second = id.slice( -2 ) === "#2";
            const drawn = JSON.stringify( Object.assign( {}, f.stacks[id], { orders: null } ) );
            const { ghosts, around } = f.stacks[id].edges || {};
            if ( ghosts !== undefined || around !== undefined )
               f["around " + id] = [ around, ghosts ];
            for ( const order of f.stacks[id].orders )
            {
               const name = (second ? id.slice( 0, -2 ) : id) + "|" + (second ? "2:" : "") + order;
               all[name] = (all[name] || "") + drawn;
            }
         }
         delete f.reflections;
         delete f.stacks;
         return all;
      };
      const ra = Reflections( a );
      const rb = Reflections( b );
      if ( JSON.stringify( a ) !== JSON.stringify( b ) )
         return null;
      const out = [];
      for ( const name of Object.keys( Object.assign( {}, ra, rb ) ) )
         if ( ra[name] !== rb[name] )
         {
            const at = name.lastIndexOf( "|" );
            out.push( [ name.slice( 0, at ), name.slice( at + 1 ) ] );
         }
      return out;
   }

   /*
    * D302: the tiles of a grid (in its own samples) that hold everything
    * changed since its layers were made, where only single reflections did:
    * each one's box before and after, as one where that is less to draw.
    * null: draw the whole grid (something else changed, or the boxes add up
    * to more than the grid; those of one reflection never do).
    */
   m_ChangedTiles( grid )
   {
      if ( grid.layerPlan === null || grid.layers === null || grid.tile.scale > MLR_REFLECTION_BOX_SCALE )
         return null;
      const changed = this.m_ReflectionsChanged( grid.layerKey, this.geometryKey );
      if ( changed === null )
         return null;
      const t = grid.tile;
      // a box in the grid's samples, clipped to it; null when none is left
      const Clip = b =>
      {
         const x0 = Math.max( t.x0, Math.floor( b[0]/t.scale ) );
         const y0 = Math.max( t.y0, Math.floor( b[1]/t.scale ) );
         const x1 = Math.min( t.x0 + t.width, Math.ceil( b[2]/t.scale ) );
         const y1 = Math.min( t.y0 + t.height, Math.ceil( b[3]/t.scale ) );
         return (x1 > x0 && y1 > y0) ? [ x0, y0, x1, y1 ] : null;
      };
      const Area = b => (b[2] - b[0])*(b[3] - b[1]);
      const boxes = [];
      for ( const [ id, key ] of changed )
      {
         const was = MLRReflectionBox( grid.layerPlan, id, key );
         const is = MLRReflectionBox( this.plan, id, key );
         if ( was === null || is === null )
            return null;
         const a = Clip( was );
         const b = Clip( is );
         const both = (a !== null && b !== null) ?
                      [ Math.min( a[0], b[0] ), Math.min( a[1], b[1] ), Math.max( a[2], b[2] ), Math.max( a[3], b[3] ) ] : null;
         if ( both !== null && Area( both ) <= Area( a ) + Area( b ) )
            boxes.push( both );
         else
            for ( const one of [ a, b ] )
               if ( one !== null )
                  boxes.push( one );
      }
      if ( boxes.reduce( ( s, b ) => s + Area( b ), 0 ) > t.width*t.height )
         return null;
      return boxes.map( b => MLRNewTile( b[0], b[1], b[2] - b[0], b[3] - b[1], t.scale ) );
   }

   /*
    * D302: the layers drawn again in some tiles of a grid. False when the
    * plan gained or lost its ghost layer (nothing is written then).
    */
   m_RenderTiles( grid, tiles )
   {
      const t = grid.tile;
      const parts = tiles.map( p => MLRCorrectionLayers( this.plan, p ) );
      if ( parts.some( p => (p.ghost === null) !== (grid.layers.ghost === null) ) )
         return false;
      const Put = ( to, from, p ) =>
      {
         for ( let j = 0; j < p.height; ++j )
            to.set( from.subarray( j*p.width, (j + 1)*p.width ), (p.y0 - t.y0 + j)*t.width + p.x0 - t.x0 );
      };
      parts.forEach( ( part, k ) =>
      {
         for ( let c = 0; c < this.nc; ++c )
         {
            Put( grid.layers.lattice[c], part.lattice[c], tiles[k] );
            if ( part.ghost !== null )
               Put( grid.layers.ghost[c], part.ghost[c], tiles[k] );
         }
      } );
      return true;
   }

   /*
    * Renders the grid's layers (geometry changed) and composes After
    * (amounts or geometry changed) when stale. draft (D302): a change of
    * more than single reflections may be drawn from coarser layers; the next
    * call without it makes the exact ones.
    */
   m_Ensure( grid, draft )
   {
      const draftKey = "draft:" + this.geometryKey;
      if ( grid.layerKey !== this.geometryKey && !(draft === true && grid.layerKey === draftKey) )
      {
         const tiles = this.m_ChangedTiles( grid );
         if ( tiles !== null && this.m_RenderTiles( grid, tiles ) )
         {
            ++this.counters.boxes;
            grid.layerKey = this.geometryKey;
            grid.layerPlan = this.plan;
         }
         else if ( draft === true )
         {
            grid.layers = MLRPreviewDraftLayers( this.plan, grid.tile );
            ++this.counters.drafts;
            grid.layerKey = draftKey;
            grid.layerPlan = null;
         }
         else
         {
            grid.layers = MLRCorrectionLayers( this.plan, grid.tile );
            grid.layerKey = this.geometryKey;
            grid.layerPlan = this.plan;
         }
         ++this.counters.layers;
         grid.afterKey = null;
         grid.afterModelKey = null;
      }
      // M11e (D123): the background floor's key too; its map is the floor
      // grid's (the one Apply makes)
      const key = this.geometryKey + "|" + this.plan.latticeAmount + "|" + this.plan.ghostAmount + "|" + this.m_FloorKey( this.adjust );
      if ( grid.afterKey !== key )
      {
         grid.after = MLRComposeCorrection( this.plan, grid.B, grid.layers, grid.tile,
                                            { skyModels: this.skyModels, floorK: this.floorK, floor: this.floorMap() } ).out;
         ++this.counters.compose;
         grid.afterKey = key;
      }
   }

   /*
    * M11e (D120): the After without the background floor, for the Leftover
    * view (the model's); the After itself when the floor is off.
    */
   m_AfterModel( grid, draft )
   {
      this.m_Ensure( grid, draft );
      if ( this.m_FloorKey( this.adjust ) === "" )
         return grid.after;
      const key = this.geometryKey + "|" + this.plan.latticeAmount + "|" + this.plan.ghostAmount;
      if ( grid.afterModelKey !== key )
      {
         grid.afterModel = MLRComposeCorrection( this.plan, grid.B, grid.layers, grid.tile,
                                                 { skyModels: this.skyModels, floorK: this.floorK } ).out;
         ++this.counters.compose;
         grid.afterModelKey = key;
      }
      return grid.afterModel;
   }

   /*
    * New controls (design 7.14). Returns "amounts" when only the amounts
    * changed, "geometry" when the layers must be rendered again, "" when
    * nothing changed.
    */
   setAdjust( adjust )
   {
      const a = MLRNewAdjust( adjust );
      const same = MLRAdjustToJSON( a ) === MLRAdjustToJSON( this.adjust );
      if ( same )
         return "";
      const key = this.m_GeometryKey( a );
      const amounts = a.latticeAmount !== this.adjust.latticeAmount || a.ghostAmount !== this.adjust.ghostAmount;
      // M11e: "floor" when only the background floor changed
      const kind = (key !== this.geometryKey) ? "geometry" : ((amounts || this.m_FloorKey( a ) === this.m_FloorKey( this.adjust )) ?
                                                                "amounts" : "floor");
      this.adjust = a;
      this.plan = this.m_Plan( a );
      this.geometryKey = key;
      return kind;
   }

   /*
    * M10, the pattern overlay: the outlines of what the removal takes out
    * on a grid (MLROutlineMap(): every lattice disc of every copy with its
    * hole and vane shadows, and every removed ghost), and the centre of each
    * order. Computed again only when the geometry changes (not for an amount
    * or a display change).
    */
   outline( grid )
   {
      if ( grid.outlineKey !== this.geometryKey )
      {
         grid.outline = MLROutlineMap( this.plan, grid.tile );
         grid.outlineKey = this.geometryKey;
         ++this.counters.outline;
      }
      return grid.outline;
   }

   /*
    * The outline picture: transparent, with the outline pixels opaque in
    * MLR_PREVIEW_OUTLINE_COLOURS (lattice, a further copy, ghost, vane
    * shadows).
    */
   renderOutlineARGB( grid, out )
   {
      const e = this.outline( grid ).edges;
      for ( let q = 0; q < e.length; ++q )
         out[q] = (e[q] === 0) ? 0 : MLR_PREVIEW_OUTLINE_COLOURS[e[q]];
      return out;
   }

   /*
    * A detail tile (design 7.15): the grid of reduced rectangle ( x0, y0,
    * width, height ) at scale (full px per sample).
    */
   tile( x0, y0, width, height, scale )
   {
      return this.m_Grid( x0, y0, width, height, scale );
   }

   /*
    * The Removed view's scale of the centre reflections in channel c: the
    * 99.9th percentile of their layer at amount 1 when one was first there
    * (D318: also one found after the detection), 0 before.
    */
   m_RemovedGhostScale( c )
   {
      if ( !(this.removedScale.ghost[c] > 0) )
      {
         this.m_Ensure( this.overview );
         const G = this.overview.layers.ghost;
         this.removedScale.ghost[c] = (G !== null) ? MLRDisplayPositiveQuantile( G[c], 0.999 ) : 0;
      }
      return this.removedScale.ghost[c];
   }

   /*
    * The planes a view shows on a grid and how they are displayed:
    * { planes, smooth (for the flatten term, or null), linearRange (the
    * Removed view's own scale, or null), flatten (the flatten share the
    * view forces, or -1) }. draft: as m_Ensure()'s.
    */
   planes( grid, viewName, draft )
   {
      const n = grid.tile.width*grid.tile.height;
      if ( viewName === "Before" )
         return { planes: grid.B, smooth: grid.S, linearRange: null, flatten: -1 };
      this.m_Ensure( grid, draft );
      if ( viewName === "After" )
         return { planes: grid.after, smooth: grid.S, linearRange: null, flatten: -1 };
      if ( viewName === "Leftover" )
         // D( I - C - S + sBar ) with the shared c0 and m: the After planes
         // with the flatten share forced to 1, so that at w = 1 After and
         // Leftover are the same picture, sample for sample (M11e, D120:
         // the model's After, without the background floor)
         return { planes: this.m_AfterModel( grid, draft ), smooth: grid.S, linearRange: null, flatten: 1 };
      // Removed: each layer over its own 99.9th percentile at amount 1, times
      // its amount, the two added; linear 0 ... 1
      const out = [];
      const aL = this.plan.latticeAmount;
      const aG = this.plan.ghostAmount;
      for ( let c = 0; c < this.nc; ++c )
      {
         const L = grid.layers.lattice[c];
         const G = (grid.layers.ghost !== null) ? grid.layers.ghost[c] : null;
         const kL = (this.removedScale.lattice[c] > 0) ? aL/this.removedScale.lattice[c] : 0;
         const kG = (G !== null && this.m_RemovedGhostScale( c ) > 0) ? aG/this.removedScale.ghost[c] : 0;
         const o = new Float32Array( n );
         for ( let q = 0; q < n; ++q )
            o[q] = kL*L[q] + ((G !== null) ? kG*G[q] : 0);
         out.push( o );
      }
      return { planes: out, smooth: null, linearRange: [ 0, 1 ], flatten: -1 };
   }

   /*
    * The display mapping of a display state { slider | custom { c, B, w },
    * linked }.
    */
   mapping( display )
   {
      const setting = (display.custom !== undefined && display.custom !== null) ?
                      MLRDisplayCustomSetting( display.custom.c, display.custom.B, display.custom.w ) :
                      MLRDisplaySetting( display.slider );
      return MLRDisplayMapping( this.stats, setting, display.linked === true );
   }

   /*
    * The 32-bit pixels of a view on a grid. display: { slider, custom,
    * linked, channel (-1: all; 0, 1, 2: one channel shown grey), starless
    * (D303), nebula (D315: true hides it), contrast (D304: null or 0 ... 100; it takes the stretch's
    * place) }. draft (D302): true while a control is dragged (m_Ensure()).
    */
   renderARGB( grid, viewName, out, display, draft )
   {
      const p = this.planes( grid, viewName, draft );
      let mapping = this.mapping( display );
      if ( p.flatten >= 0 )
         mapping = mapping.map( m => Object.assign( {}, m, { w: p.flatten } ) );
      let planes = p.planes;
      let smooth = p.smooth;
      let map = mapping;
      const ch = (display.channel >= 0 && display.channel < this.nc) ? display.channel : -1;
      const shows = this.m_Shows( display, viewName );
      if ( shows.hidden !== "" )
         planes = this.m_Without( grid, planes, shows.hidden );
      if ( shows.contrast >= 0 )
      {
         const list = (ch >= 0) ? [ ch ] : ((this.nc >= 3) ? [ 0, 1, 2 ] : [ 0 ]);
         return MLRDisplayRenderARGB( this.m_Contrast( grid, planes, shows.hidden, shows.contrast, display.linked === true, list ),
                                      null, null, grid.tile.width, grid.tile.height, out, { linearRange: [ 0, 1 ] } );
      }
      if ( ch >= 0 )
      {
         planes = [ planes[ch] ];
         smooth = (smooth !== null) ? [ smooth[ch] ] : null;
         map = [ mapping[ch] ];
      }
      else if ( this.nc === 2 )
      {
         planes = [ planes[0] ];
         smooth = (smooth !== null) ? [ smooth[0] ] : null;
      }
      return MLRDisplayRenderARGB( planes, smooth, map, grid.tile.width, grid.tile.height, out,
                                   (p.linearRange !== null) ? { linearRange: p.linearRange } : null );
   }
};

/*
 * The model source of a detected MLRSession.
 */
function MLRPreviewModelSource( session )
{
   return { channels: session.channels, width: session.view.image.width, height: session.view.image.height,
            result: session.result, pipeline: session.plan.pipeline };
}

/*
 * D452: the model source of an image that was not searched: nothing found, so
 * every view shows it as it is.
 */
function MLRPreviewModelImage( channels, width, height )
{
   return { channels, width, height, pipeline: {},
            result: { sources: [], lattices: [], allLattices: [], report: [], located: null } };
}

#endif   // __MLRPreviewModel_js

// ----------------------------------------------------------------------------
// EOF MLRPreviewModel.js - Released 2026-12-31
