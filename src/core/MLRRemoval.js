// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRRemoval.js - Released 2027-01-01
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
 * Removal of design section 7.9: the lattice (milestone M6) and, since M9
 * (revision 7, D12), the centre ghost, as layers at amount 1 combined with
 * the amounts of the controls (section 7.14):
 *
 *    L(x)   = Sum lattices Sum classes A_class basis_class(x)      L >= 0
 *    G(x)   = Sum accepted, selected ghost edges A_e D_e(x)        G >= 0
 *    C(x)   = latticeAmount L(x) + ghostAmount G(x)
 *    out(x) = I(x) - C(x), clamped where C(x) > 0:
 *             out >= min( I, floor ),  floor = sky + H - floorK sigma
 *
 * with H the fitted halo (and its background terms) of section 7.13 where
 * the ghost layer contributes, and 0 elsewhere (the sky floor of revision
 * 6). A negative C adds the pattern and is not clamped.
 *
 *    plan   = MLRRemovalPlan( lattices, width, height, channelCount, options )
 *    layers = MLRCorrectionLayers( plan, tile )           any tile (design 7.15)
 *    res    = MLRComposeCorrection( plan, samples, layers, tile, options )
 *    L      = MLRRemovalModelStrip( plan, y0, rows )      the lattice layer of rows
 *    out    = MLRRemoveStrip( plan, samples, y0, rows )   the strip evaluator
 *    res    = MLRApplyRemoval( channels, width, height, plan, options )
 *
 * The layers are rendered by the same rasteriser on any tile { x0, y0,
 * width, height, scale }: full-resolution strips (Apply), an overview grid,
 * a detail tile, a preview's rectangle. On a reduced tile a value is the
 * block mean of the full-resolution layer (the renderer's block-averaged
 * edges), and the floor and the core test are evaluated at block centres.
 *
 * No pixel is raised for C >= 0; pixels within rCore of a source are
 * untouched; a pixel where C is 0 is copied, so everything outside the
 * footprints is bit-identical to the input, and with both amounts 0 the
 * output is the input. With ghostAmount 0 (or no ghost) and the controls at
 * their defaults, every computation is that of revision 6, bit for bit:
 * C = 1 x L exactly, the same floor, the same order of operations.
 *
 * A lattice contributes when it is enabled and accepted (or forced), and
 * each channel when its own amplitudes were accepted (or the lattice is
 * forced); a ghost edge when MLRAdjustGhostSelected() says so, each channel
 * when its amplitude was accepted (or the edge is forced).
 *
 * M11e (design 7.27, D117 to D122): the background floor. With a map of
 * MLRFloor.js (option floor) a pixel the correction lowered is raised once
 * more after the clamp, out = min( I, out + d ), d the map read bilinearly
 * at the pixel. MLRApplyRemoval() makes the map from the plan's adjust
 * (MLRAdjust.floor) before the first strip, so strips of any height give
 * one image. Without a map every statement runs as before, bit for bit.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRRemoval_js
#define __MLRRemoval_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"
#include "MLRRenderer.js"
#include "MLRLocal.js"
#include "MLRGhostFit.js"
#include "MLRAdjust.js"
#include "MLRFloor.js"

#define MLR_REMOVAL_FLOOR_K        2
#define MLR_REMOVAL_STRIP_ROWS     128

// ----------------------------------------------------------------------------
// Plan
// ----------------------------------------------------------------------------

/*
 * The removal plan of a list of MLRLattice objects (MLRFitLattice()) and,
 * optionally, the ghosts of the sources (MLRFitGhost()).
 *
 * options: includeRejected (false: only accepted or forced lattices and
 *          channels; true: every fitted amplitude, as the masks of
 *          MLRMask.js may use), strength (a legacy multiplier of the lattice
 *          amplitudes, default each lattice's), ghostAreas and
 *          protectGhostArea (revision 6, retired; kept for old callers),
 *          adjust (MLRAdjust, default all controls at their defaults),
 *          sources ([ { id, x, y, rCore, ghosts, halo, lattices } ], for the
 *          ghost layer and the halo floor), includeRejectedGhosts (false),
 *          measuring (false; D369: true for a plan whose light is taken out
 *          to measure the others: a ghost that Ghost correction leaves in the
 *          image is in it).
 * Returns { width, height, channelCount, items: [ { lattice, geometry,
 *           star, classes, amplitudes: [ Float64Array per channel ],
 *           rCore, source, stack (D296: MLRRemovalStack()) } ], ghosts: [ { ghost, sourceId, perChannel:
 *           [ { geometry, amplitude } ], halo } ], cores: [ { x, y, rCore } ],
 *           halos: [ { x, y, halo, floor (D351: whether it limits what is
 *           removed) } ], latticeAmount, ghostAmount, adjust,
 *           ghostAreas, protectGhostArea }.
 */
function MLRRemovalPlan( lattices, width, height, channelCount, options )
{
   const includeRejected = MLROption( options, "includeRejected", false );
   const strengthOption = MLROption( options, "strength", null );
   const adjust = MLROption( options, "adjust", null );
   const items = [];
   const cores = [];
   // D356: with the second colours of the patterns
   for ( const lattice0 of MLRWithColours( lattices, adjust ) )
   {
      if ( lattice0.enabled === false )
         continue;
      const latticeUsed = includeRejected || lattice0.accepted || lattice0.forced;
      if ( !latticeUsed )
         continue;
      const sourceId = (lattice0.sourceId !== undefined) ? lattice0.sourceId : null;
      // D342 (design 7.60): the reflections added by hand: each a group of its
      // own, after those of the fit
      const places = (sourceId !== null) ? MLRAdjustPlaces( adjust, lattice0, sourceId, pc => includeRejected || MLRLatticeChannelUsed( lattice0, pc ) ) : [];
      const latticeP = MLRPlacesLattice( lattice0, places );
      const lattice = MLRAdjustLattice( latticeP, adjust, sourceId );
      const geometry = MLRLatticeGeometry( lattice );
      const star = MLRStarForPatternCentre( lattice.star.x, lattice.star.y, lattice.patternCentre.x,
                                            lattice.patternCentre.y, lattice.K );
      const classes = MLROrderClasses( geometry.maxOrder );
      const strength = (strengthOption !== null) ? strengthOption : ((lattice.strength >= 0) ? lattice.strength : 1);
      const amplitudes = [];
      for ( let c = 0; c < channelCount; ++c )
         amplitudes.push( new Float64Array( classes.length ) );
      for ( const pc of lattice.perChannel )
      {
         if ( !(pc.channel >= 0 && pc.channel < channelCount) )
            continue;
         if ( !(includeRejected || MLRLatticeChannelUsed( lattice, pc )) )
            continue;
         for ( let j = 0; j < classes.length && j < pc.amplitudes.length; ++j )
            amplitudes[pc.channel][j] = strength*Math.max( 0, pc.amplitudes[j] );
      }
      for ( const p of places )
      {
         classes[p.j].orders = classes[p.j].orders.filter( o => o[0] !== p.m || o[1] !== p.n );
         const { id, i, j } = classes[p.j];
         classes.push( { id, i, j, orders: [ [ p.m, p.n ] ], added: true } );
         for ( let c = 0; c < channelCount; ++c )
            amplitudes[c] = Float64Array.from( [ ...amplitudes[c], strength*((p.amounts[c] > 0) ? p.amounts[c] : 0) ] );
      }
      // lattice copies (design 7.17, M9b): every copy drawn from the same
      // source with its own pattern centre and weight; null without copies
      const list = MLRLatticeCopyCentres( lattice.patternCentre.x, lattice.patternCentre.y, lattice.copies );
      const copies = (list === null) ? null : list.map( c => ( {
         star: MLRStarForPatternCentre( lattice.star.x, lattice.star.y, c.cx, c.cy, lattice.K ), weight: c.weight } ) );
      // M10c: the per-reflection terms of the item's orders (design 7.20)
      let reflections = null;
      if ( adjust !== null && adjust !== undefined && sourceId !== null && adjust.reflections !== undefined &&
           adjust.reflections[sourceId] !== undefined )
         for ( const c of classes )
            for ( const [ m, k ] of c.orders )
            {
               const t = MLRAdjustReflectionTerms( MLRAdjustReflection( adjust, sourceId, MLRAdjustReflectionKey( lattice0, m, k ) ) );
               if ( t !== null )
               {
                  if ( reflections === null )
                     reflections = {};
                  reflections[m + "," + k] = t;
               }
            }
      // the core and the source are those of the fit (a nudge moves the
      // model, not the protected core)
      items.push( { lattice, geometry, star, classes, amplitudes, rCore: lattice0.star.rCore || 0,
                    source: { x: lattice0.star.x, y: lattice0.star.y }, copies, reflections,
                    stack: (copies === null) ? MLRRemovalStack( latticeP, adjust, sourceId, star, reflections ) : null } );
      cores.push( { x: lattice0.star.x, y: lattice0.star.y, rCore: lattice0.star.rCore || 0 } );
   }
   const ghosts = [];
   const halos = [];
   const includeRejectedGhosts = MLROption( options, "includeRejectedGhosts", false );
   const measuring = MLROption( options, "measuring", false ) === true;
   for ( const s of MLROption( options, "sources", [] ) )
   {
      // D319: those Fit edges found around the star
      const list = MLRAdjustGhosts( s, includeRejectedGhosts ? null : adjust );
      if ( list.length === 0 )
         continue;
      // the position the fit used (M9b, design 7.7: removal never reads the
      // reported source position, which a "source" nudge or the source
      // estimation may move); before M9b they were the same
      const at = (s.fitPosition !== undefined && s.fitPosition !== null) ? s.fitPosition : { x: s.x, y: s.y };
      let any = false;
      // D351: whether one of them is a donut of Fit edges
      let measured = false;
      for ( const g of list )
      {
         if ( !(includeRejectedGhosts ? g.enabled !== false : MLRAdjustGhostSelected( g, adjust )) )
            continue;
         const perChannel = [];
         // M11m (design 7.31, D185): a centre reflection not measured, its
         // box ticked: the brightest class's amplitude
         const nominal = !includeRejectedGhosts && adjust !== null && MLRAdjustCentreNominal( g, adjust );
         // D312 (design 7.46): fitted as a donut: its own amounts
         const donut = includeRejectedGhosts ? null : MLRAdjustGhostDonut( g, adjust );
         if ( donut !== null )
            measured = true;
         for ( let c = 0; c < channelCount; ++c )
         {
            const pc = g.perChannel[c];
            const level = (donut !== null) ? (donut.amounts[c] || 0) :
                          (nominal ? ((c < g.centreNominal.length) ? g.centreNominal[c] : 0) : ((pc !== undefined) ? pc.amplitude : 0));
            const used = pc !== undefined && (donut !== null || nominal || includeRejectedGhosts || pc.accepted || g.forced) && level > 0;
            const own = MLRAdjustReflectionTerms( MLRAdjustReflection( adjust, s.id, MLRAdjustGhostKey( g ) ) );
            // D368: listed and outlined, not removed; D369: nor while Ghost
            // correction is off (measuring takes its light out all the same)
            const off = (own !== null && own.off === true) || (!measuring && MLRAdjustReflectionOff( adjust, s.id, MLRAdjustGhostKey( g ) ));
            perChannel.push( { geometry: (pc !== undefined) ? MLRAdjustGhostChannel( g, c, adjust, s.id ) : null,
                               amplitude: (used && !off) ? level*((own !== null) ? own.amount : 1) : 0 } );
            if ( used && off )
               perChannel[c].off = true;
         }
         // M11f (D129): the ghost's own floor value (0 without one)
         const ownFloor = MLRAdjustReflectionOff( adjust, s.id, MLRAdjustGhostKey( g ) ) ? null :
                          MLRAdjustReflectionTerms( MLRAdjustReflection( adjust, s.id, MLRAdjustGhostKey( g ) ) );
         ghosts.push( { ghost: g, sourceId: s.id, perChannel, halo: s.halo || null,
                        source: { x: at.x, y: at.y }, floor: (ownFloor !== null) ? ownFloor.floor : 0 } );
         any = true;
      }
      if ( any )
      {
         halos.push( { x: at.x, y: at.y, halo: s.halo || null, floor: !measured } );
         if ( !cores.some( k => k.x === at.x && k.y === at.y ) )
            cores.push( { x: at.x, y: at.y, rCore: s.rCore || 0 } );
      }
   }
   return {
      width, height, channelCount, items, ghosts, cores, halos,
      latticeAmount: (adjust !== null) ? adjust.latticeAmount : 1,
      ghostAmount: (adjust !== null) ? adjust.ghostAmount : 1,
      adjust,
      ghostAreas: MLROption( options, "ghostAreas", [] ),
      protectGhostArea: MLROption( options, "protectGhostArea", false )
   };
}

/*
 * D296 (design 7.41): what draws the ticked reflections of a plan item as
 * the donuts of a stack whose exposures did not line up: { lattice (one
 * exposure's, under the controls), geometry, copies: [ { star, weight } ]
 * (the whole pattern moved to each place), orders: { "m,n": true }, own (D300:
 * { "m,n": { lattice, geometry } } of the reflections with a Blur of their
 * own, from reflections, the item's terms; D306, design 7.45: or with fitted
 * edges, with copies too, D431: each with a geometry when its light differs
 * from place to place; when the places have parts, copies are all of these and places
 * the places alone, for the outline) }; null without a stack or with no
 * reflection ticked. The weights sum to 1, so a reflection keeps the light of
 * one donut. Not for a pattern already drawn as lattice copies (design 7.17).
 */
function MLRRemovalStack( lattice, adjust, sourceId, star, reflections )
{
   const e = MLRAdjustStack( adjust, lattice, sourceId );
   if ( e === null || e.orders.length === 0 )
      return null;
   const L = MLRAdjustLattice( lattice, adjust, sourceId, e );
   const sum = e.copies.reduce( ( s, c ) => s + c[2], 0 );
   const orders = {};
   const own = {};
   const Copies = ( dx, dy ) => e.copies.map( c =>
   {
      const s = MLRStarMoved( star, L.K, c[0], c[1] );
      return { star: Object.assign( s, { x: s.x + dx, y: s.y + dy } ), weight: c[2]/sum };
   } );
   const parts = (e.edges !== undefined && e.edges.parts !== undefined) ? e.edges.parts : null;
   const places = (MLRStackLightDiffers( e ) || parts !== null) ? e.copies.map( ( c, k ) => MLRStackAt( e, k ) ) : null;
   for ( const o of e.orders )
   {
      orders[o] = true;
      const t = (reflections !== null && reflections !== undefined) ? reflections[o] : undefined;
      // D306: a reflection whose edges were fitted has its own hole's place,
      // light and move
      const E = MLRStackOrder( e, o );
      const blur = (t !== undefined) ? t.blur : 0;
      if ( E !== e || blur !== 0 )
      {
         const Blurred = E => MLRStackBlurred( (E !== e) ? MLRAdjustLattice( lattice, adjust, sourceId, E ) : L, blur );
         const B = Blurred( E );
         own[o] = { lattice: B, geometry: MLRLatticeGeometry( B ) };
         if ( E !== e )
         {
            own[o].copies = Copies( E.own.at[0], E.own.at[1] );
            if ( places !== null )
               own[o].copies.forEach( ( c, k ) => { c.geometry = MLRLatticeGeometry( Blurred( MLRStackOrder( places[k], o ) ) ); } );
            if ( parts !== null )
            {
               own[o].places = own[o].copies;
               own[o].copies = own[o].places.flatMap( ( c, k ) => parts[k].map( q =>
               {
                  const s = MLRStarMoved( MLRTurnedStar( star, q[2] ), L.K, e.copies[k][0] + q[0], e.copies[k][1] + q[1] );
                  return { star: Object.assign( s, { x: s.x + E.own.at[0], y: s.y + E.own.at[1] } ), weight: c.weight*q[3], geometry: MLRTurnedGeometry( c.geometry, q[2] ) };
               } ) );
            }
         }
      }
   }
   return { lattice: L, geometry: MLRLatticeGeometry( L ), orders, own, copies: Copies( 0, 0 ) };
}

/*
 * D431: a lattice's geometry with the whole pattern turned about its star by so
 * many degrees (x towards y), the vanes with it.
 */
function MLRTurnedGeometry( geometry, degrees )
{
   return (degrees === 0) ? geometry :
          Object.assign( {}, geometry, { phi: geometry.phi + degrees*Math.PI/180,
                                         vanes: (geometry.vanes === null) ? null :
                                                Object.assign( {}, geometry.vanes, { anglesDeg: geometry.vanes.anglesDeg.map( a => a + degrees ) } ) } );
}

/*
 * D434 (design 7.95): the star of a pattern turned like that: the pattern's
 * middle lies beside the star, and turns about it too.
 */
function MLRTurnedStar( star, degrees )
{
   if ( degrees === 0 )
      return star;
   const c = Math.cos( degrees*Math.PI/180 );
   const s = Math.sin( degrees*Math.PI/180 );
   const a = star.a0 || 0;
   const b = star.b0 || 0;
   return Object.assign( {}, star, { a0: c*a - s*b, b0: s*a + c*b } );
}

/*
 * The stack that draws order (m,n) of a plan item, with the reflection's own
 * Blur (D300) in its lattice and geometry; or null: the one donut.
 */
function MLRItemStackOf( item, m, n )
{
   const key = m + "," + n;
   if ( item.stack === undefined || item.stack === null || item.stack.orders[key] !== true )
      return null;
   const own = item.stack.own[key];
   return (own !== undefined) ? Object.assign( {}, item.stack, own ) : item.stack;
}

/*
 * True when a plan changes nothing at all (no amplitude, or both amounts 0;
 * D368: or every reflection disabled).
 */
function MLRRemovalPlanIsEmpty( plan )
{
   const On = ( item, j ) => item.reflections === null || item.reflections === undefined ||
                             item.classes[j].orders.some( o => (item.reflections[o[0] + "," + o[1]] || {}).off !== true );
   const latticeOn = plan.latticeAmount !== 0;
   const ghostOn = plan.ghostAmount !== 0;
   if ( latticeOn )
      for ( const item of plan.items )
         for ( const a of item.amplitudes )
            for ( let j = 0; j < a.length; ++j )
               if ( a[j] > 0 && On( item, j ) )
                  return false;
   if ( ghostOn && plan.ghosts !== undefined )
      for ( const g of plan.ghosts )
         for ( const pc of g.perChannel )
            if ( pc.amplitude > 0 )
               return false;
   return true;
}

// ----------------------------------------------------------------------------
// Layers
// ----------------------------------------------------------------------------

/*
 * The lattice layer L on a tile: one Float32Array (tile size) per channel.
 * options: geometryMode (false; true: every class at unit height in every
 * channel, no gradient, overlaps not clipped; used by MLRMask.js), out
 * (arrays to fill), only (M11f, design 7.27, D130: one reflection alone,
 * { kind: "disc", item (its index in plan.items), order ("m,n") } with
 * every copy of it, its own terms and its class amplitudes, so that it is
 * that reflection's term of the layer by construction; { kind: "ghost" }
 * draws nothing here), ranges (D302: an array that receives the scanned tile
 * range of every disc drawn).
 */
function MLRRenderLatticeLayer( plan, tile, options )
{
   const width = tile.width;
   const geometryMode = MLROption( options, "geometryMode", false );
   const only = MLROption( options, "only", null );
   const scanned = MLROption( options, "ranges", null );
   const n = width*tile.height;
   let out = MLROption( options, "out", null );
   if ( out === null )
   {
      out = [];
      for ( let c = 0; c < plan.channelCount; ++c )
         out.push( new Float32Array( n ) );
   }
   else
      for ( const o of out )
         o.fill( 0 );
   const scratch = new Float64Array( n );
   for ( let index = 0; index < plan.items.length; ++index )
   {
      const item = plan.items[index];
      if ( only !== null && (only.kind !== "disc" || only.item !== index) )
         continue;
      const Drawn = g => geometryMode ? Object.assign( {}, g, { gradients: null, gradient: 0, interior: null } ) : g;
      const geometry = Drawn( item.geometry );
      for ( let j = 0; j < item.classes.length; ++j )
      {
         let used = geometryMode;
         for ( let c = 0; c < plan.channelCount && !used; ++c )
            used = item.amplitudes[c][j] > 0;
         if ( !used )
            continue;
         const ranges = [];
         // M10c: each order with its own amount, nudge and terms (geometry
         // mode honours the nudge alone)
         const Own = ( m, k, star, weight, geometry ) =>
         {
            const t = (item.reflections !== null && item.reflections !== undefined) ? item.reflections[m + "," + k] : undefined;
            const o = { out: scratch, edgeWidth: geometry.edgeWidth, ranges, weight };
            if ( t === undefined )
               return { star, o };
            // D368: disabled: not in the mask either
            if ( t.off === true )
            {
               o.weight = 0;
               return { star, o };
            }
            if ( !geometryMode )
            {
               o.weight = weight*t.amount;
               if ( t.shaped )
                  o.own = { sx: t.sx, sy: t.sy, bowl: t.bowl, axx: t.axx, axy: t.axy, epsilon: geometry.epsilon };
               // M11j (design 7.30, D161): its own vane value, when not 1
               if ( t.vane !== undefined && t.vane !== 1 )
                  o.vane = t.vane;
            }
            // M11n (design 7.31, D188 to D191): its edge values; geometry
            // mode draws where its edges are (Outer edge, Hole moved) alone
            if ( t.edges === true )
               MLRReflectionEdgeOptions( o, t, geometry, m, k, geometryMode ? { soft: false, rim: false } : null );
            return { star: (t.dx !== 0 || t.dy !== 0) ? Object.assign( {}, star, { x: star.x + t.dx, y: star.y + t.dy } ) : star, o };
         };
         // M11f: with only, the one order
         const Wanted = ( m, k ) => only === null || only.order === m + "," + k;
         if ( item.copies === null || item.copies === undefined )
            for ( const [ m, k ] of item.classes[j].orders )
            {
               if ( !Wanted( m, k ) )
                  continue;
               // D296: a reflection of a stack that did not line up, one
               // exposure's donut at each place
               const stack = MLRItemStackOf( item, m, k );
               if ( stack !== null )
               {
                  for ( const cp of stack.copies )
                  {
                     const g = Drawn( (cp.geometry !== undefined) ? cp.geometry : stack.geometry );
                     const s = Own( m, k, cp.star, geometryMode ? 1 : cp.weight, g );
                     if ( s.o.weight !== 0 )
                        MLRRenderOrder( tile, s.star, g, m, k, s.o );
                  }
                  continue;
               }
               const r = Own( m, k, item.star, 1, geometry );
               if ( r.o.weight !== 0 )
                  MLRRenderOrder( tile, r.star, geometry, m, k, r.o );
            }
         else
            // copies (design 7.17): each copy at its weight (the geometry
            // footprint at unit height per copy; the mask clips at 1)
            for ( const cp of item.copies )
               for ( const [ m, k ] of item.classes[j].orders )
               {
                  if ( !Wanted( m, k ) )
                     continue;
                  const r = Own( m, k, cp.star, geometryMode ? 1 : cp.weight, geometry );
                  if ( r.o.weight !== 0 )
                     MLRRenderOrder( tile, r.star, geometry, m, k, r.o );
               }
         if ( scanned !== null )
            for ( const r of ranges )
               scanned.push( r );
         for ( const r of ranges )
            for ( let jj = r.j0; jj <= r.j1; ++jj )
            {
               const row = jj*width;
               for ( let i = r.i0; i <= r.i1; ++i )
               {
                  const q = row + i;
                  const v = scratch[q];
                  if ( v === 0 )
                     continue;
                  scratch[q] = 0;
                  for ( let c = 0; c < plan.channelCount; ++c )
                  {
                     const a = geometryMode ? 1 : item.amplitudes[c][j];
                     if ( a > 0 )
                        out[c][q] += a*v;
                  }
               }
            }
      }
   }
   if ( plan.protectGhostArea && !geometryMode && tile.scale === 1 )
      for ( const g of plan.ghostAreas )
         for ( let jj = 0; jj < tile.height; ++jj )
         {
            const dy = tile.y0 + jj - g.cy;
            for ( let i = 0; i < width; ++i )
               if ( Math.hypot( tile.x0 + i - g.cx, dy ) <= g.R0 )
                  for ( const o of out )
                     o[jj*width + i] = 0;
         }
   return out;
}

/*
 * The ghost layer G on a tile: one Float32Array per channel, or null when
 * the plan has no ghost. options: geometryMode (every selected disc at unit
 * height, no gradient, in every channel; D368: not a disabled one), out, only (M11f: { kind: "ghost",
 * ghost (its index in plan.ghosts) }: that ghost alone; { kind: "disc" }:
 * nothing), ranges (D302: as MLRRenderLatticeLayer()'s).
 */
function MLRRenderGhostLayer( plan, tile, options )
{
   if ( plan.ghosts === undefined || plan.ghosts.length === 0 )
      return null;
   const geometryMode = MLROption( options, "geometryMode", false );
   const only = MLROption( options, "only", null );
   const scanned = MLROption( options, "ranges", null );
   const n = tile.width*tile.height;
   let out = MLROption( options, "out", null );
   if ( out === null )
   {
      out = [];
      for ( let c = 0; c < plan.channelCount; ++c )
         out.push( new Float32Array( n ) );
   }
   else
      for ( const o of out )
         o.fill( 0 );
   for ( let index = 0; index < plan.ghosts.length; ++index )
      for ( let c = 0; c < plan.channelCount; ++c )
      {
         if ( only !== null && (only.kind !== "ghost" || only.ghost !== index) )
            continue;
         const g = plan.ghosts[index];
         const pc = g.perChannel[c];
         if ( pc.geometry === null || pc.off === true || !(geometryMode || pc.amplitude > 0) )
            continue;
         const geometry = geometryMode ? Object.assign( {}, pc.geometry, { gradient: 0, profile: null, own: null, interior: null, fringe: 0 } ) : pc.geometry;
         const o = { out: out[c], weight: geometryMode ? 1 : pc.amplitude };
         if ( scanned !== null )
         {
            o.rangeOut = {};
            scanned.push( o.rangeOut );
         }
         MLRRenderGhostDisc( tile, geometry, o );
      }
   return out;
}

/*
 * D302 (design 7.43): the rectangle of the image outside which one
 * reflection of a plan (the adjust's source and key: "m,n", "2:m,n" or
 * "G<R>", as MLRFloorFindReflection() reads them) adds nothing to the
 * layers on any grid of up to MLR_REFLECTION_BOX_SCALE px per sample: [ x0,
 * y0, x1, y1 ), full-resolution px. It is read off the renderer's own
 * scanned ranges on a grid that coarse, whose margins about a disc are the
 * widest. [ 0, 0, 0, 0 ] when it draws nothing; null when the plan has no
 * such reflection.
 */
#define MLR_REFLECTION_BOX_SCALE 16

function MLRReflectionBox( plan, sourceId, key )
{
   const s = MLR_REFLECTION_BOX_SCALE;
   const tile = MLRNewTile( 0, 0, Math.ceil( plan.width/s ), Math.ceil( plan.height/s ), s );
   const ranges = [];
   let found = false;
   if ( key.charAt( 0 ) === "G" )
   {
      const R = Number( key.slice( 1 ) );
      ( plan.ghosts || [] ).forEach( ( g, index ) =>
      {
         const own = Number( MLRAdjustGhostKey( g.ghost ).slice( 1 ) );
         if ( g.sourceId !== sourceId || Math.abs( own - R ) > Math.max( 2, 0.02*R ) )
            return;
         found = true;
         MLRRenderGhostLayer( plan, tile, { only: { kind: "ghost", ghost: index }, ranges } );
      } );
   }
   else
   {
      const second = key.indexOf( "2:" ) === 0;
      const order = second ? key.slice( 2 ) : key;
      plan.items.forEach( ( item, index ) =>
      {
         if ( item.lattice.sourceId !== sourceId || (item.lattice.surface === 2) !== second ||
              !item.classes.some( cl => cl.orders.some( o => o[0] + "," + o[1] === order ) ) )
            return;
         found = true;
         MLRRenderLatticeLayer( plan, tile, { only: { kind: "disc", item: index, order }, ranges } );
      } );
   }
   if ( !found )
      return null;
   const box = [ Infinity, Infinity, -Infinity, -Infinity ];
   for ( const r of ranges )
      if ( r.i0 !== undefined && r.i1 >= r.i0 && r.j1 >= r.j0 )
      {
         box[0] = Math.min( box[0], r.i0*s );
         box[1] = Math.min( box[1], r.j0*s );
         box[2] = Math.max( box[2], (r.i1 + 1)*s );
         box[3] = Math.max( box[3], (r.j1 + 1)*s );
      }
   return (box[2] > box[0]) ? box : [ 0, 0, 0, 0 ];
}

// ----------------------------------------------------------------------------
// Outlines (M10: the dialog's pattern overlay)
// ----------------------------------------------------------------------------

/*
 * Codes of an outline pixel: a lattice disc, a disc of a further copy of a
 * lattice (design 7.17), a centre ghost disc, (M10d, D47) a support-vane
 * shadow of any of them, and (D368) a reflection that is disabled.
 */
#define MLR_OUTLINE_LATTICE   1
#define MLR_OUTLINE_COPY      2
#define MLR_OUTLINE_GHOST     3
#define MLR_OUTLINE_VANE      4
#define MLR_OUTLINE_OFF       5

/*
 * The vanes of an outline's second pass (M10d, D47): the shadows as the
 * controls set them, drawn at full depth without flanks, so that a shadow
 * is outlined whatever its fitted depth, and no narrower than least (half
 * its width, disc radii); null when there are none.
 */
function MLROutlineVanes( vanes, vaneLines, least )
{
   if ( vanes === null || vanes === undefined || !(vanes.width > 0) || vanes.anglesDeg.length === 0 )
      return null;
   const out = Object.assign( MLRCopyVanes( vanes ), { depth: 1, flank: 0, mode: "model" } );
   // D294: outlined as the vane itself, not as wide as its shadow is spread
   delete out.blur;
   // M10f (D86): a tabulated shadow is outlined where it crosses half depth
   if ( vaneLines !== undefined && vaneLines !== null && vaneLines.profile !== undefined && vaneLines.profile !== null )
      out.width = MLRVaneHalfDepth( vaneLines.profile )*((vaneLines.stretch > 0) ? vaneLines.stretch : 1);
   // D343: a thin one keeps its line on a coarse tile
   if ( least > out.width )
      out.width = least;
   return out;
}

/*
 * M10f (D86): the vane lines the outline's second pass draws: each arm at
 * its offset, as a sharp strip (the family at depth 1); null without them.
 */
function MLROutlineVaneLines( vaneLines )
{
   if ( vaneLines === undefined || vaneLines === null )
      return null;
   return { profile: null, offsets: vaneLines.offsets, placed: vaneLines.placed, blurUnplaced: 0 };
}

/*
 * The outlines of what a removal plan removes, on any tile. Every lattice
 * order of every item and copy, and every ghost disc, is rendered alone at
 * unit weight without its brightness terms (the geometry mode of
 * MLRRenderLatticeLayer()) and marked where it crosses half height: the
 * outer edge, a donut's hole and the vane shadows, at the positions the
 * removal uses (distortion, tilt, disc size and nudges included). D343: the
 * vane shadows with sharp edges and in one wavelength, where the disc itself
 * is, so that all of them are outlined however soft they are drawn. Only the
 * classes and ghosts the removal draws are outlined (options.all: every
 * class and every measured ghost).
 *
 * Returns { edges: Uint8Array of the tile (0, or an MLR_OUTLINE_* code),
 * centres: [ { item, copy, m, n, x, y } ] (each order's centroid in image
 * coordinates, for the lattice grid lines; orders outside the tile are not
 * listed), tile }.
 */
function MLROutlineMap( plan, tile, options )
{
   const all = MLROption( options, "all", false );
   const W = tile.width;
   const H = tile.height;
   const edges = new Uint8Array( W*H );
   const scratch = new Float32Array( W*H );
   const within = new Uint8Array( W*H );     // a disc drawn as its vane pass draws it, without the vanes
   const centres = [];

   // marks the half-height crossings of what scratch holds over ranges, and
   // clears it; returns the centroid in image coordinates, or null. A
   // broadband order is drawn once per wavelength sample, each with its own
   // range: their union is scanned once. D343: code 0 marks nothing, the
   // disc's cells go into within; a vane is marked only against them. Returns
   // the scanned range with the centroid.
   function Collect( ranges, code )
   {
      MLRHeartbeat();
      let i0 = W;
      let i1 = -1;
      let j0 = H;
      let j1 = -1;
      for ( const r of ranges )
         if ( r.i1 >= r.i0 && r.j1 >= r.j0 )
         {
            i0 = Math.min( i0, r.i0 );
            i1 = Math.max( i1, r.i1 );
            j0 = Math.min( j0, r.j0 );
            j1 = Math.max( j1, r.j1 );
         }
      if ( i1 < i0 || j1 < j0 )
         return null;
      let sw = 0;
      let sx = 0;
      let sy = 0;
      const vane = code === MLR_OUTLINE_VANE;
      const Out = vane ? (q => scratch[q] < 0.5 && within[q] === 1) : (q => scratch[q] < 0.5);
      for ( let j = j0; j <= j1; ++j )
         for ( let i = i0; i <= i1; ++i )
         {
            const q = j*W + i;
            const v = scratch[q];
            if ( v <= 0 )
               continue;
            sw += v;
            sx += v*i;
            sy += v*j;
            if ( code === 0 )
            {
               if ( v >= 0.5 )
                  within[q] = 1;
            }
            else if ( v >= 0.5 && edges[q] === 0 && (!vane || within[q] === 1) )
               if ( (i > 0 && Out( q - 1 )) || (i < W - 1 && Out( q + 1 )) || (j > 0 && Out( q - W )) || (j < H - 1 && Out( q + W )) )
                  edges[q] = code;
         }
      for ( let j = j0; j <= j1; ++j )
         scratch.fill( 0, j*W + i0, j*W + i1 + 1 );
      if ( !(sw > 0) )
         return null;
      return { x: MLRTileCentre( tile.x0, sx/sw, tile.scale ), y: MLRTileCentre( tile.y0, sy/sw, tile.scale ), i0, i1, j0, j1 };
   }

   // the vane pass of a disc: Draw( vaned ) draws it with or without its
   // vanes and returns the ranges
   function Vanes( Draw )
   {
      const disc = Collect( Draw( false ), 0 );
      if ( disc === null )
         return;
      Collect( Draw( true ), MLR_OUTLINE_VANE );
      for ( let j = disc.j0; j <= disc.j1; ++j )
         within.fill( 0, j*W + disc.i0, j*W + disc.i1 + 1 );
   }

   // the narrowest vane that shows as a line, in radii of R px
   const Thin = R => 0.55*tile.scale/R;

   for ( let k = 0; k < plan.items.length; ++k )
   {
      const item = plan.items[k];
      // M10d (D47): the disc and its hole without the vanes, then the vanes
      // alone in a second pass (MLROutlineVanes())
      const Outlined = g =>
      {
         const vaned = MLROutlineVanes( g.vanes, g.vaneLines, Thin( g.R0 ) );
         const geometry = Object.assign( {}, g, { gradients: null, gradient: 0, interior: null, vanes: (vaned !== null) ? null : g.vanes } );
         // M10f (D86): each arm outlined at its own offset
         const geometryVaned = (vaned !== null) ?
                               Object.assign( {}, geometry, { vanes: vaned, vaneLines: MLROutlineVaneLines( g.vaneLines ), edgeWidth: 0, holeEdgeWidth: -1,
                                                              edgeTail: 0, edgeTailLength: 0, fringe: 0, band: 0, passbandSamples: 1 } ) : null;
         return { fitted: g, geometry, geometryVaned };
      };
      const single = Outlined( item.geometry );
      // D296: the ticked reflections of a stack, each place outlined
      const stacked = (item.stack !== undefined && item.stack !== null) ? Outlined( item.stack.geometry ) : null;
      const copies = (item.copies !== null && item.copies !== undefined) ? item.copies : [ { star: item.star } ];
      for ( let j = 0; j < item.classes.length; ++j )
      {
         let used = all;
         for ( let c = 0; c < plan.channelCount && !used; ++c )
            used = item.amplitudes[c][j] > 0;
         if ( !used )
            continue;
         const Order = ( m, n, at0, code, drawn ) =>
         {
            const geometry = drawn.geometry;
            const geometryVaned = drawn.geometryVaned;
            const ranges = [];
            // M10c: a reflection's own nudge moves its outline
            const t = (item.reflections !== null && item.reflections !== undefined) ? item.reflections[m + "," + n] : undefined;
            const off = t !== undefined && t.off === true;
            const at = (t !== undefined && (t.dx !== 0 || t.dy !== 0)) ?
                       Object.assign( {}, at0, { x: at0.x + t.dx, y: at0.y + t.dy } ) : at0;
            // M11n (design 7.31, D192): its outer edge and hole where
            // Outer edge and Hole moved put them (Rim and Soft edge leave
            // the outline alone)
            const own = (t !== undefined && t.edges === true) ?
                        MLRReflectionEdgeOptions( {}, t, drawn.fitted, m, n, { soft: false, rim: false } ) : {};
            MLRRenderOrder( tile, at, geometry, m, n,
                            Object.assign( { out: scratch, edgeWidth: geometry.edgeWidth, ranges, weight: 1 }, own ) );
            const centre = Collect( ranges, off ? MLR_OUTLINE_OFF : code );
            // M11j (design 7.30, D161): a reflection at vane 0 has no vane
            // pass (in mask mode the value is ignored)
            if ( geometryVaned !== null && !off && !(t !== undefined && t.vane === 0 && drawn.fitted.vanes.mode !== "mask") )
               Vanes( vaned =>
               {
                  const rv = [];
                  MLRRenderOrder( tile, at, vaned ? geometryVaned : Object.assign( {}, geometryVaned, { vanes: null, vaneLines: null } ), m, n,
                                  Object.assign( { out: scratch, edgeWidth: 0, ranges: rv, weight: 1 }, own ) );
                  return rv;
               } );
            return centre;
         };
         for ( let p = 0; p < copies.length; ++p )
            for ( const [ m, n ] of item.classes[j].orders )
            {
               const stack = MLRItemStackOf( item, m, n );
               if ( stack === null )
               {
                  const centre = Order( m, n, copies[p].star, (p === 0) ? MLR_OUTLINE_LATTICE : MLR_OUTLINE_COPY, single );
                  if ( centre !== null )
                     centres.push( { item: k, copy: p, m, n, x: centre.x, y: centre.y } );
                  continue;
               }
               // the grid lines go through the places' weighted mean, the
               // fitted place of the reflection
               let x = 0;
               let y = 0;
               let all = true;
               for ( const cp of ((stack.places !== undefined) ? stack.places : stack.copies) )
               {
                  const c = Order( m, n, cp.star, MLR_OUTLINE_LATTICE, stacked );
                  if ( c === null )
                     all = false;
                  else
                  {
                     x += cp.weight*c.x;
                     y += cp.weight*c.y;
                  }
               }
               if ( all )
                  centres.push( { item: k, copy: p, m, n, x, y } );
            }
      }
   }

   for ( const g of (plan.ghosts || []) )
      for ( let c = 0; c < plan.channelCount; ++c )
      {
         const pc = g.perChannel[c];
         if ( pc.geometry === null || !(all || pc.amplitude > 0 || pc.off === true) )
            continue;
         const vaned = (pc.off === true) ? null : MLROutlineVanes( pc.geometry.vanes, null, Thin( pc.geometry.R ) );
         // D325: each donut of a stack by itself
         const places = (pc.geometry.copies !== undefined && pc.geometry.copies !== null) ? pc.geometry.copies : [ [ 0, 0, 1 ] ];
         for ( const [ dx, dy ] of places )
         {
            const range = {};
            const plainGeometry = Object.assign( {}, pc.geometry, { gradient: 0, profile: null, own: null, copies: null,
                                                                    cx: pc.geometry.cx + dx, cy: pc.geometry.cy + dy,
                                                                    vanes: (vaned !== null || pc.off === true) ? null : pc.geometry.vanes } );
            MLRRenderGhostDisc( tile, plainGeometry, { out: scratch, weight: 1, rangeOut: range } );
            Collect( (range.i0 !== undefined) ? [ range ] : [], (pc.off === true) ? MLR_OUTLINE_OFF : MLR_OUTLINE_GHOST );
            if ( vaned !== null )
               Vanes( lined =>
               {
                  const rv = {};
                  MLRRenderGhostDisc( tile, Object.assign( {}, plainGeometry, { vanes: lined ? vaned : null, edgeWidth: 0, fringe: 0 } ),
                                      { out: scratch, weight: 1, rangeOut: rv } );
                  return (rv.i0 !== undefined) ? [ rv ] : [];
               } );
         }
      }
   return { edges, centres, tile };
}

/*
 * The two layers at amount 1 on any tile (design 7.15): { lattice: [ per
 * channel ], ghost: [ per channel ] | null, tile }.
 */
function MLRCorrectionLayers( plan, tile, options )
{
   return {
      lattice: MLRRenderLatticeLayer( plan, tile, options ),
      ghost: MLRRenderGhostLayer( plan, tile, options ),
      tile
   };
}

/*
 * The lattice model L of rows y0 ... y0 + rows - 1 at full resolution (the
 * M6 call): MLRRenderLatticeLayer() on the strip tile.
 */
function MLRRemovalModelStrip( plan, y0, rows, options )
{
   return MLRRenderLatticeLayer( plan, MLRNewTile( 0, y0, plan.width, rows, 1 ), options );
}

// ----------------------------------------------------------------------------
// Composition
// ----------------------------------------------------------------------------

/*
 * True when (x, y) is within rCore of a source of the plan.
 */
function MLRRemovalInCore( plan, x, y )
{
   for ( const k of (plan.cores !== undefined) ? plan.cores : plan.items.map( it => ( { x: it.source.x, y: it.source.y,
                                                                                         rCore: it.rCore } ) ) )
      if ( k.rCore > 0 )
      {
         const dx = x - k.x;
         const dy = y - k.y;
         if ( dx*dx + dy*dy <= k.rCore*k.rCore )
            return true;
      }
   return false;
}

/*
 * The halo floor term H at (x, y) in channel c: the fitted halo (with its
 * background terms) of the plan's nearest ghost source.
 *
 * D351 (design 7.64): 0 where Fit edges measured the reflections around that
 * star. Where the detection had not found them, the halo it fitted has their
 * light in it, and would hold that light back.
 */
function MLRRemovalHaloAt( plan, c, x, y )
{
   let best = null;
   let bestD = Infinity;
   for ( const h of plan.halos )
   {
      const d = (x - h.x)*(x - h.x) + (y - h.y)*(y - h.y);
      if ( d < bestD )
      {
         bestD = d;
         best = h;
      }
   }
   if ( best === null || best.halo === null || best.floor === false )
      return 0;
   return MLRGhostHaloValue( best.halo, c, x, y, true );
}

/*
 * The correction of section 7.9 on a tile: samples (one array per channel,
 * the tile's values: pixels at scale 1, block means on a reduced tile) and
 * the layers of MLRCorrectionLayers() to the corrected tile.
 *
 * options: skyModels (MLRFitSkyModel() per channel; without one, no
 *          floor), sigmaSky (per channel; default the larger of the model's
 *          pixelSigma and sigma), floorK (2), floor (M11e: a map of
 *          MLRFloorPrepare() or MLRFloorMap(), or null: the background
 *          floor of design 7.27).
 * Returns { out: [ Float32Array ], changed, clamped, lifted (the samples the
 *           background floor raised) }.
 */
function MLRComposeCorrection( plan, samples, layers, tile, options )
{
   const width = tile.width;
   const rows = tile.height;
   const n = width*rows;
   const scale = tile.scale;
   const half = (scale - 1)/2;
   const floorK = MLROption( options, "floorK", MLR_REMOVAL_FLOOR_K );
   const skyModels = MLROption( options, "skyModels", null );
   const sigmaSky = MLROption( options, "sigmaSky", null );
   const aL = plan.latticeAmount;
   const aG = plan.ghostAmount;
   // M11e (D117): the background floor's map, or null; the column terms of
   // MLRFloorLift() once for the tile, the row's interpolated values once
   // per row (the same arithmetic, in the same order)
   const floorOption = MLROption( options, "floor", null );
   const floorMap = (floorOption !== null && floorOption.D !== undefined) ? floorOption : null;
   let colI0 = null;
   let colI1 = null;
   let colFx = null;
   let drow = null;
   if ( floorMap !== null )
   {
      colI0 = new Int32Array( width );
      colI1 = new Int32Array( width );
      colFx = new Float64Array( width );
      for ( let i = 0; i < width; ++i )
      {
         const gx = Math.min( Math.max( ((tile.x0 + i)*scale + half + 0.5)/floorMap.g - 0.5, 0 ), floorMap.GW - 1 );
         colI0[i] = Math.floor( gx );
         colI1[i] = Math.min( colI0[i] + 1, floorMap.GW - 1 );
         colFx[i] = gx - colI0[i];
      }
      drow = new Float64Array( floorMap.GW );
   }
   const out = [];
   let changed = 0;
   let clamped = 0;
   let lifted = 0;
   for ( let c = 0; c < plan.channelCount; ++c )
   {
      const I = samples[c];
      const D = (floorMap !== null) ? floorMap.D[c] : null;
      const L = layers.lattice[c];
      const G = (layers.ghost !== null && layers.ghost !== undefined && aG !== 0) ? layers.ghost[c] : null;
      const o = new Float32Array( n );
      const sky = (skyModels !== null && skyModels[c] !== undefined && skyModels[c] !== null) ? skyModels[c] : null;
      // the noise allowance: the larger of the pixel sigma and the sky fit's
      // residual scatter (choice made in M6: the pixel sigma of small blocks
      // is biased low, and structure the sky model leaves out must not
      // trigger the floor)
      const sigma = (sigmaSky !== null && sigmaSky[c] > 0) ? sigmaSky[c] :
                    ((sky !== null) ? Math.max( (sky.pixelSigma > 0) ? sky.pixelSigma : 0, (sky.sigma > 0) ? sky.sigma : 0 ) : 0);
      for ( let jj = 0; jj < rows; ++jj )
      {
         const y = (tile.y0 + jj)*scale + half;
         // M11e: the map read between this row's two grid rows
         if ( D !== null )
         {
            const GW = floorMap.GW;
            const gy = Math.min( Math.max( (y + 0.5)/floorMap.g - 0.5, 0 ), floorMap.GH - 1 );
            const j0 = Math.floor( gy );
            const fj0 = j0*GW;
            const fj1 = Math.min( j0 + 1, floorMap.GH - 1 )*GW;
            const fy = gy - j0;
            for ( let k = 0; k < GW; ++k )
               drow[k] = (1 - fy)*D[fj0 + k] + fy*D[fj1 + k];
         }
         for ( let i = 0; i < width; ++i )
         {
            const q = jj*width + i;
            const v = I[q];
            const l = L[q];
            const g = (G !== null) ? G[q] : 0;
            // revision 6 with no ghost: C is l exactly (aL is 1, aG*g is 0)
            const gl = (G !== null) ? aG*g : 0;
            const C = (aL === 1 && G === null) ? l : aL*l + gl;
            const x = (tile.x0 + i)*scale + half;
            if ( !(C > 0 || C < 0) || MLRRemovalInCore( plan, x, y ) )
            {
               o[q] = v;
               continue;
            }
            let r = v - C;
            if ( C > 0 )
            {
               if ( sky !== null )
               {
                  let fl = MLRSkyModelValue( sky, x, y ) - floorK*sigma;
                  if ( gl > 0 )
                     fl += MLRRemovalHaloAt( plan, c, x, y );
                  const floor = Math.min( v, fl );
                  if ( r < floor )
                  {
                     r = floor;
                     ++clamped;
                  }
               }
               if ( r > v )
                  r = v;
               // M11e (D117): the shortfall of the smooth level under the
               // background floor, given back up to the original
               if ( D !== null )
               {
                  const fx = colFx[i];
                  const d = (1 - fx)*drow[colI0[i]] + fx*drow[colI1[i]];
                  if ( d > 0 && r < v )
                  {
                     const up = r + d;
                     r = (up < v) ? up : v;
                     ++lifted;
                  }
               }
            }
            o[q] = r;
            if ( o[q] !== v )
               ++changed;
         }
      }
      out.push( o );
   }
   return { out, changed, clamped, lifted };
}

// ----------------------------------------------------------------------------
// Strips and whole images
// ----------------------------------------------------------------------------

/*
 * The strip evaluator of section 7.9: samples (one array per channel, rows x
 * width, rows y0 ...) to the corrected strip (new Float32Arrays).
 *
 * options: those of MLRComposeCorrection() (floor: the background
 *          floor's map, made for the whole image), model (a precomputed
 *          lattice layer of the strip, MLRRemovalModelStrip()).
 * Returns { out: [ Float32Array ], model: [ Float32Array ] (the lattice
 *           layer), ghost: [ Float32Array ] | null, correction (the combined
 *           C per channel, only when a ghost layer exists or an amount is not
 *           1; else the model), changed, clamped, lifted }.
 */
function MLRRemoveStrip( plan, samples, y0, rows, options )
{
   const tile = MLRNewTile( 0, y0, plan.width, rows, 1 );
   const model = MLROption( options, "model", null ) || MLRRenderLatticeLayer( plan, tile );
   const ghost = (plan.ghostAmount !== 0) ? MLRRenderGhostLayer( plan, tile ) : null;
   const layers = { lattice: model, ghost, tile };
   const r = MLRComposeCorrection( plan, samples, layers, tile, options );
   let correction = model;
   if ( ghost !== null || plan.latticeAmount !== 1 )
   {
      correction = [];
      for ( let c = 0; c < plan.channelCount; ++c )
      {
         const C = new Float32Array( model[c].length );
         for ( let q = 0; q < C.length; ++q )
            C[q] = plan.latticeAmount*model[c][q] + ((ghost !== null) ? plan.ghostAmount*ghost[c][q] : 0);
         correction.push( C );
      }
   }
   return { out: r.out, model, ghost, correction, changed: r.changed, clamped: r.clamped, lifted: r.lifted };
}

/*
 * Applies a plan to whole channels (tests and small images), strip by
 * strip. options: those of MLRRemoveStrip() plus stripRows (128),
 * keepModel (false: also return the full correction C per channel; the
 * lattice model when there is no ghost and the amounts are 1), floor (M11e:
 * undefined, the background floor of the plan's adjust, its map made here
 * from the channels before the first strip; null, none; or a map made by
 * the caller).
 * Returns { channels: [ Float32Array ], model: [ Float32Array ] | null,
 *           changed, clamped, lifted, floor (MLRFloorReport() of the plan's
 *           floor, or null) }. An empty plan returns copies of the input.
 */
function MLRApplyRemoval( channels, width, height, plan, options )
{
   const stripRows = MLROption( options, "stripRows", MLR_REMOVAL_STRIP_ROWS );
   const keepModel = MLROption( options, "keepModel", false );
   const out = [];
   const model = keepModel ? [] : null;
   for ( let c = 0; c < plan.channelCount; ++c )
   {
      out.push( Float32Array.from( channels[c] ) );
      if ( keepModel )
         model.push( new Float32Array( width*height ) );
   }
   let changed = 0;
   let clamped = 0;
   let lifted = 0;
   if ( MLRRemovalPlanIsEmpty( plan ) )
      return { channels: out, model, changed, clamped, lifted, floor: null };
   // M11e (D122): the background floor's map, once for the image
   let floorReport = null;
   let stripOptions = options;
   const given = (options !== undefined && options !== null) ? options.floor : undefined;
   if ( given === undefined )
   {
      const setting = (plan.adjust !== null && plan.adjust !== undefined) ? plan.adjust.floor : undefined;
      if ( setting !== undefined && setting !== null )
      {
         const prepared = MLRFloorPrepare( plan, channels, width, height, setting, options );
         floorReport = prepared.report;
         stripOptions = Object.assign( {}, options || {}, { floor: prepared.map } );
      }
   }
   for ( let y0 = 0; y0 < height; y0 += stripRows )
   {
      const rows = Math.min( stripRows, height - y0 );
      const samples = [];
      for ( let c = 0; c < plan.channelCount; ++c )
         samples.push( channels[c].subarray ? channels[c].subarray( y0*width, (y0 + rows)*width ) :
                                              Array.prototype.slice.call( channels[c], y0*width, (y0 + rows)*width ) );
      const r = MLRRemoveStrip( plan, samples, y0, rows, stripOptions );
      for ( let c = 0; c < plan.channelCount; ++c )
      {
         out[c].set( r.out[c], y0*width );
         if ( keepModel )
            model[c].set( r.correction[c], y0*width );
      }
      changed += r.changed;
      clamped += r.clamped;
      lifted += r.lifted;
   }
   return { channels: out, model, changed, clamped, lifted, floor: floorReport };
}

#endif   // __MLRRemoval_js

// ----------------------------------------------------------------------------
// EOF MLRRemoval.js - Released 2027-01-01
