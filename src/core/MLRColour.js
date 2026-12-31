// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight script
// ----------------------------------------------------------------------------
// MLRColour.js - Released 2026-12-31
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
 * The second colour of a broadband filter (D356; design 7.68; R71). A filter
 * reflects most where it stops passing light: at both ends of its band. The
 * pixel grid spreads the reflections by the wavelength, so the two ends make
 * two patterns around the same star: the same middle, reflections of the same
 * size with the same hole and vanes, one grid smaller than the other by the
 * ratio t of the wavelengths. The fit finds the stronger one; the other is
 * looked for here once the first is taken off.
 *
 *    seen  = MLRColourSearch( maps, result, adjust, { key, ref } )
 *    found = MLRColourFind( maps, result, adjust, { key, ref } )
 *
 * adjust.colours = { "S1": { t, by } } makes the plan (MLRWithColours()) draw a
 * lattice of surface 2 with the source's: the first one's with the grating
 * sine t times its own and no brightness. Its reflections are places added to
 * it (adjust.places, D342), each with its own light, and are drawn with the
 * first pattern's fitted edges (adjust.stacks, key "S1#2").
 *
 * The search: the map of ring fits of the search by the edges (MLREdgeSearch.js)
 * is read at the eight places next to the star, for t in two ranges, against
 * the same grid turned by 23 angles. Farther out a band's colours lie apart
 * and blur the rings: those places say nothing here.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRColour_js
#define __MLRColour_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"
#include "MLRAdjust.js"
#include "MLRRemoval.js"
#include "MLRPipeline.js"
#include "MLRStack.js"
#include "MLREdges.js"
#include "MLREdgeSearch.js"
#include "MLRGrid.js"

var MLR_COLOUR_OPTIONS = {
   ranges:   [ [ 0.74, 0.93 ], [ 1.08, 1.32 ] ],   // of t: from one end of a broad band to the other
   step:     0.005,
   cells:    18,      // of the map per disc radius
   broad:    0.09,    // the nebula's scale, radii
   star:     0.45,    // nothing this near the star, radii
   seen:     0.05,    // of a ring, for its place to count
   ratio:    1.5,     // the best t takes this many times what the turned grids do
   rest:     1.25,    // the same without its strongest place
   least:    3        // that many of the eight places in the image
};

// the places next to the star, and the angles of the turned grids (deg)
const MLR_COLOUR_NEAR = [ [ -1, 0 ], [ 1, 0 ], [ 0, -1 ], [ 0, 1 ], [ -1, -1 ], [ 1, -1 ], [ -1, 1 ], [ 1, 1 ] ];
const MLR_COLOUR_TURNS = Array.from( { length: 23 }, ( v, k ) => 12 + 3*k );

/*
 * Where the pattern's fitted edges have its middle and how much wider its grid
 * is than fitted: { x, y (px), grow }. Without fitted edges the fit's own.
 */
function MLRColourMiddle( item, stack )
{
   const At = ( m, n ) => MLROrderPosition( m, n, item.geometry, item.star.a0, item.star.b0 );
   const p0 = At( 0, 0 );
   const out = { x: item.star.x + p0.x, y: item.star.y + p0.y, grow: 1 };
   if ( stack === null || stack.edges === undefined )
      return out;
   const rows = Object.keys( stack.edges.orders ).map( o => ( { at: o.split( "," ).map( Number ), v: stack.edges.orders[o] } ) )
                      .filter( q => At( q.at[0], q.at[1] ) !== null );
   let sw = 0;
   let mx = 0;
   let my = 0;
   for ( const q of rows )
   {
      const w = 1/(q.at[0]*q.at[0] + q.at[1]*q.at[1]);
      sw += w;
      mx += w*q.v[0];
      my += w*q.v[1];
   }
   if ( !(sw > 0) )
      return out;
   mx /= sw;
   my /= sw;
   let num = 0;
   let den = 0;
   for ( const q of rows )
   {
      const p = At( q.at[0], q.at[1] );
      const x = p.x - p0.x;
      const y = p.y - p0.y;
      num += x*(q.v[0] - mx) + y*(q.v[1] - my);
      den += x*x + y*y;
   }
   return { x: out.x + mx, y: out.y + my, grow: (den > 0) ? 1 + num/den : 1 };
}

/*
 * The search. maps, result, adjust: as MLRFitEdges()'s, adjust with the fitted
 * edges of the pattern. options: key (the pattern's, default the first), ref
 * (the channel, 0), starless (as MLRFitEdges()'s, or null), and any of
 * MLR_COLOUR_OPTIONS.
 *
 * Returns { found, reason (why not, a sentence), t, z (what the eight places
 * take together, over the noise), ratio, rest (z, and z without the strongest
 * place, over the best of the turned grids'), places: [ [ m, n, z ] ], ranges:
 * the same numbers of each range }.
 */
function MLRColourSearch( maps, result, adjust, options )
{
   const o = Object.assign( {}, MLR_COLOUR_OPTIONS );
   for ( const k in o )
      o[k] = MLROption( options, k, o[k] );
   const ref = MLROption( options, "ref", 0 );
   const a0 = (adjust !== null && adjust !== undefined) ? adjust : MLRNewAdjust( {} );
   const out = { found: false, reason: "", t: NaN, z: 0, ratio: 0, rest: 0, places: [], ranges: [] };
   const patterns = MLRStackPatterns( result, a0 );
   const key = MLROption( options, "key", null ) || ((patterns.length > 0) ? patterns[0].key : null);
   const scene = MLRStackScene( maps, result, a0, key, ref, MLROption( options, "starless", null ) );
   if ( scene.reason !== undefined )
   {
      out.reason = scene.reason;
      return out;
   }
   const { item, lattice } = scene;
   const stack = (a0.stacks !== undefined && a0.stacks[key] !== undefined) ? a0.stacks[key] : null;
   const size = (stack !== null) ? stack.outer[0] : 1;
   const R = lattice.discRadius*size;
   const hole = (stack !== null) ? stack.hole[0]/size : ((lattice.epsilon > 0) ? lattice.epsilon : 0);
   const middle = MLRColourMiddle( item, stack );
   const f = maps.factor;
   const cells = MLREdgeSearchCells( scene.E, scene.usable, maps.width, maps.height, f, item.star, Math.max( 1, Math.floor( R/o.cells/f ) ) );
   const Rc = R/cells.cell;
   const sigma = Math.max( MLR_EDGESEARCH_BROAD_MIN, o.broad*Rc );
   const resp = MLREdgeSearchResponse( MLREdgeSearchEven( cells, sigma, o.star*Rc ), cells.w, cells.h, Rc, hole, sigma, {} );
   const cx = (middle.x + 0.5)/cells.cell - 0.5;
   const cy = (middle.y + 0.5)/cells.cell - 0.5;
   const K = lattice.K*middle.grow/cells.cell;
   const Place = ( m, n, t, turn ) =>
   {
      const d = Math.hypot( m, n );
      const s = lattice.s*t;
      if ( !(d*s < 0.95) )
         return null;
      const q = K*s/Math.sqrt( 1 - d*d*s*s );
      const c = Math.cos( item.geometry.phi + turn );
      const e = Math.sin( item.geometry.phi + turn );
      const x = cx + q*(m*c - n*e);
      const y = cy + q*(m*e + n*c);
      if ( x < -Rc || y < -Rc || x > cells.w - 1 + Rc || y > cells.h - 1 + Rc )
         return null;
      const x0 = Math.floor( x );
      const y0 = Math.floor( y );
      let sum = 0;
      let norm = 0;
      for ( const [ i, j, w ] of [ [ 0, 0, (x0 + 1 - x)*(y0 + 1 - y) ], [ 1, 0, (x - x0)*(y0 + 1 - y) ],
                                   [ 0, 1, (x0 + 1 - x)*(y - y0) ], [ 1, 1, (x - x0)*(y - y0) ] ] )
      {
         const k = ((y0 + j + resp.h) % resp.h)*resp.w + (x0 + i + resp.w) % resp.w;
         sum += w*resp.sum[k];
         norm += w*resp.norm[k];
      }
      return (norm < o.seen*resp.full) ? null : { m, n, sum, norm, z: sum/Math.sqrt( norm ) };
   };
   const Places = ( t, turn ) => MLR_COLOUR_NEAR.map( p => Place( p[0], p[1], t, turn ) ).filter( p => p !== null );
   const Best = ( range, turn ) =>
   {
      let best = { z: -Infinity, rest: -Infinity, t: NaN };
      for ( let k = 0, n = Math.round( (range[1] - range[0])/o.step ); k <= n; ++k )
      {
         const t = range[0] + k*o.step;
         const list = Places( t, turn );
         if ( list.length < o.least )
            continue;
         // a place counts by how much of its ring can be used
         const top = list.reduce( ( p, q ) => (q.sum > p.sum) ? q : p );
         const sum = list.reduce( ( p, q ) => p + q.sum, 0 );
         const norm = list.reduce( ( p, q ) => p + q.norm, 0 );
         const z = sum/Math.sqrt( norm );
         if ( z > best.z )
            best = { z, t, rest: (sum - top.sum)/Math.sqrt( norm - top.norm ) };
      }
      return best;
   };
   for ( const range of o.ranges )
   {
      MLRHeartbeat( "edges" );
      const best = Best( range, 0 );
      if ( !(best.t === best.t) )
         continue;
      const turned = MLR_COLOUR_TURNS.map( d => Best( range, d*Math.PI/180 ) ).filter( q => q.t === q.t );
      const Most = name => Math.max( 1, ...turned.map( q => q[name] ) );
      out.ranges.push( { t: best.t, z: best.z, ratio: best.z/Most( "z" ), rest: best.rest/Most( "rest" ),
                         places: Places( best.t, 0 ).map( p => [ p.m, p.n, p.z ] ) } );
   }
   if ( out.ranges.length === 0 )
   {
      out.reason = "Too few places next to the star lie in the image.";
      return out;
   }
   Object.assign( out, out.ranges.reduce( ( p, q ) => (q.ratio > p.ratio) ? q : p ) );
   out.found = out.ratio >= o.ratio && out.rest >= o.rest;
   if ( !out.found )
      out.reason = "No second pattern of another colour stands out.";
   return out;
}

/*
 * The entry of adjust.stacks for the second colour's reflections at orders
 * ( [ [ m, n, slope ] ] ): the first pattern's donut (stack: its entry, with
 * fitted edges), each where that pattern's edges are at the same angle: order
 * (m,n) of a grid t times as wide lies where the first one's (t m, t n) would.
 */
function MLRColourStack( stack, item, t, orders )
{
   const Follow = MLRGridFollow( stack, item.geometry, item.star );
   const own = {};
   for ( const [ m, n, slope ] of orders )
   {
      const h = MLREdgesCrescent( MLR_GRID_RAMP*slope );
      const one = [ 1, h[1], 0, h[2], 0, h[3], 0 ];
      own[m + "," + n] = Follow( t*m, t*n ).concat( one, one ).map( v => Number( v.toFixed( 4 ) ) );
   }
   const e = { centre: stack.edges.centre.slice(), orders: own };
   for ( const k of [ "fringe", "radial" ] )
      if ( stack.edges[k] !== undefined )
         e[k] = stack.edges[k];
   const out = { copies: stack.copies.map( c => c.slice() ), hole: stack.hole.slice(), outer: stack.outer.slice(),
                 orders: orders.map( q => q[0] + "," + q[1] ), edges: e };
   if ( stack.vanes !== undefined )
      out.vanes = MLRColourVanes( stack.vanes );
   return out;
}

/*
 * The first pattern's vanes for the second colour's: all but the places of the
 * single arms (D404), which are each reflection's own.
 */
function MLRColourVanes( vanes )
{
   const out = JSON.parse( JSON.stringify( vanes ) );
   delete out.arms;
   return out;
}

/*
 * The edges and the light of the second colour's reflections, fitted as any
 * pattern's (MLRFitEdges()) from the first one's donut. It is the same
 * telescope's: a hole or a size of another kind is the nebula's, and then they
 * stay as the first pattern's say. found: MLRColourFind()'s, whose adjust takes
 * the fit; found.edges: { fit (MLRFitEdges()'s), taken, reason }.
 */
var MLR_COLOUR_SAME = { hole: 0.04, outer: 0.05 };   // radii

function MLRColourEdges( maps, result, found, key, options )
{
   const second = key + "#2";
   const first = found.adjust.stacks[key];
   const fit = MLRFitEdges( maps, result, found.adjust, Object.assign( {}, options, { key: second, t: undefined, centre: false, findVanes: false, turnVanes: false,
                                                                                       vaneShape: false, images: null, telescope: null } ) );
   found.edges = { fit, taken: false, reason: fit.reason };
   if ( !fit.found )
      return;
   const Hole = e => e.hole[0]/e.outer[0];
   if ( Math.abs( Hole( fit.stack ) - Hole( first ) ) > MLR_COLOUR_SAME.hole || Math.abs( fit.stack.outer[0] - first.outer[0] ) > MLR_COLOUR_SAME.outer )
   {
      found.edges.reason = "The fit leaves the shape of the pattern's own reflections.";
      return;
   }
   // all of them are drawn so: they have one shape, and nothing else to be drawn with
   const entry = Object.assign( {}, fit.stack, { orders: Object.keys( fit.stack.edges.orders ).sort() } );
   if ( first.vanes !== undefined && entry.vanes !== undefined )
      entry.vanes = Object.assign( MLRColourVanes( first.vanes ), { x: entry.vanes.x, y: entry.vanes.y, depth: entry.vanes.depth } );
   found.adjust = MLRAdjustSetStack( MLRAdjustSetStack( found.adjust, second, null ), second, entry );
   found.edges.taken = true;
}

/*
 * The second colour of a pattern looked for and drawn. maps, result, adjust,
 * options: as MLRColourSearch()'s; key: the pattern's (its source's id),
 * adjust with its fitted edges; t: not looked for but taken (a hand's; then
 * the edges need not be fitted); off:
 * orders "m,n" left out; also: orders drawn too, wherever they are. A filter
 * whose one wavelength is known has no second colour: it is not looked for.
 *
 * All reflections of the second colour lie at the first one's angles times t:
 * the first pattern's fitted edges say where, and how they look. Their
 * brightness is measured on the places next to the star, a group (the same
 * |m| and |n|) at a time. Those are drawn; farther out a band's colours lie
 * apart, and what is there can be added by hand (D342).
 * Then their own edges and light are fitted (edges: false leaves that out).
 *
 * Returns { found, reason (why not, a sentence), search (MLRColourSearch()'s,
 * or null), t (as the reflections have it), adjust (with the second colour, or
 * as it was), orders (drawn), rows (MLRGridMeasure()'s), usual (their
 * brightness, image units), part (of the first pattern's next to the star),
 * edges (MLRColourEdges()) }.
 */
function MLRColourFind( maps, result, adjust, options )
{
   const ref = MLROption( options, "ref", 0 );
   const key = options.key;
   const starless = MLROption( options, "starless", null );
   const off = MLROption( options, "off", [] );
   const out = { found: false, reason: "", search: null, t: NaN, adjust, orders: [], rows: [], usual: NaN, part: NaN };
   const No = text =>
   {
      out.reason = text;
      return out;
   };
   const entry = (adjust.stacks || {})[key];
   const stack = (entry !== undefined && entry.edges !== undefined) ? entry : null;
   // (a hand's needs none: it is then drawn with the pattern's own hole and size)
   if ( stack === null && (entry !== undefined || MLROption( options, "t", null ) === null) )
      return No( "The edges of the pattern are not fitted." );
   // without an earlier one
   const without = MLRAdjustSetColour( adjust, key, null );
   const width = maps.fullWidth;
   const height = maps.fullHeight;
   const plan = MLRRemovalPlan( result.lattices, width, height, maps.mean.length, { sources: result.sources, adjust: without } );
   const item = plan.items.find( it => MLRAdjustLadderKey( it.lattice, it.lattice.sourceId ) === key );
   if ( item === undefined || (item.copies !== null && item.copies !== undefined) )
      return No( "There is no pattern to look in." );
   if ( plan.items.some( it => it.lattice.sourceId === key && it.lattice.surface === 2 ) )
      return No( "The source has a second pattern already." );
   let t = MLROption( options, "t", null );
   const by = (t !== null) ? "hand" : "found";
   const given = t;
   if ( t === null )
   {
      if ( item.lattice.sFixed === true )
         return No( "A filter that passes one wavelength has no second colour." );
      out.search = MLRColourSearch( maps, result, without, options );
      if ( !out.search.found )
         return No( out.search.reason );
      t = out.search.t;
   }
   const second = key + "#2";
   const main = item.amplitudes[ref];
   const most = Math.max( ...main );
   const Sum = c => item.amplitudes[c].reduce( ( s, a ) => s + a, 0 );
   // (a colour image: in the first pattern's proportions)
   const Amounts = light => item.amplitudes.map( ( a, c ) => Number( ((c === ref) ? light : light*Sum( c )/Sum( ref )).toPrecision( 6 ) ) );
   if ( !(most > 0) )
      return No( "There is no pattern to look in." );
   const At = q => q.order.split( "," ).map( Number );
   const Near = q => Math.max( ...At( q ).map( Math.abs ) ) === 1;
   const Drawn = ( orders, light ) =>
   {
      const f = JSON.parse( MLRAdjustToJSON( MLRAdjustSetColour( without, key, { t: Number( t.toFixed( 5 ) ), by, off } ) ) );
      f.places = f.places || {};
      f.places[second] = {};
      for ( const o of orders )
         f.places[second][o.order] = { amounts: Amounts( light( o ) ), slope: 0 };
      if ( stack !== null )
         f.stacks[second] = MLRColourStack( stack, item, t, orders.map( o => At( o ) ) );
      return MLRNewAdjust( f );
   };
   let seen = null;
   for ( let round = 0; round < 3; ++round )
   {
      const at = MLRGridPlaces( result, MLRAdjustSetColour( without, key, { t, by } ), width, height ).filter( p => p.key === second );
      if ( at.length === 0 )
         return No( "None of its places lie in the image." );
      // (drawn with next to no light, so that every place is measured)
      seen = MLRGridMeasure( maps, result, Drawn( at, () => 1e-4*most ), { key: second, ref, starless, place: true } );
      if ( seen.reason !== "" )
         return No( seen.reason );
      // t once more, from where the reflections are found
      let num = 0;
      let den = 0;
      const c = MLROrderPosition( 0, 0, item.geometry, item.star.a0, item.star.b0 );
      for ( const q of seen.known )
      {
         if ( !Near( q ) || !(q.ratio >= MLR_GRID_OPTIONS.ratio) || q.move === undefined )
            continue;
         const p = MLROrderPosition( t*At( q )[0], t*At( q )[1], item.geometry, item.star.a0, item.star.b0 );
         const x = p.x - c.x;
         const y = p.y - c.y;
         num += q.on*q.on*(q.move[0]*x + q.move[1]*y);
         den += q.on*q.on*(x*x + y*y);
      }
      const more = (den > 0) ? num/den : 0;
      if ( Math.abs( more ) < 0.002 || round === 2 )
         break;
      t *= 1 + Math.max( -0.03, Math.min( 0.03, more ) );
      if ( given !== null )
         t = Math.max( 0.97*given, Math.min( 1.03*given, t ) );
   }
   out.t = t;
   out.rows = seen.known.concat( seen.rows ).filter( q => off.indexOf( q.order ) < 0 );

   // the brightness: of the places next to the star that can be measured
   const Median = list => list.slice().sort( ( a, b ) => a - b )[(list.length - 1) >> 1];
   const near = out.rows.filter( q => Near( q ) && q.share >= MLR_GRID_OPTIONS.seen && q.light > 0 );
   if ( near.length === 0 )
      return No( "Too little of its places can be measured." );
   const clear = near.filter( q => q.ratio >= MLR_GRID_OPTIONS.ratioWeak );
   out.usual = Median( ((clear.length > 0) ? clear : near).map( q => q.light ) );
   const Held = v => Math.max( out.usual/MLR_GRID_OPTIONS.most, Math.min( out.usual*MLR_GRID_OPTIONS.most, v ) );
   const light = {};
   for ( const q of near )
      light[q.cls] = Held( Median( near.filter( p => p.cls === q.cls ).map( p => p.light ) ) );
   const first = item.classes.map( ( c, j ) => (Math.max( c.i, c.j ) === 1 && main[j] > 0) ? main[j] : 0 ).filter( v => v > 0 );
   out.part = out.usual/((first.length > 0) ? Median( first ) : most);
   const also = MLROption( options, "also", [] );
   const drawn = out.rows.filter( q => Near( q ) || also.indexOf( q.order ) >= 0 );
   out.orders = drawn.map( q => q.order );
   out.adjust = Drawn( drawn, q => (light[q.cls] !== undefined) ? light[q.cls] : (Near( q ) ? out.usual : Held( q.light )) );
   out.found = true;
   if ( stack !== null && MLROption( options, "edges", true ) )
      MLRColourEdges( maps, result, out, key, options );
   return out;
}

/*
 * A click on the middle of a reflection between the pattern's own (x, y, px):
 * { t, order } of the second colour that has one of its places next to the star
 * there, or null; also on one of the pattern's own. item: the plan's, of the
 * first pattern; stack: its entry in adjust.stacks, with fitted edges, or null.
 */
#define MLR_COLOUR_CLICK    0.2      // radii: from the click to the place
#define MLR_COLOUR_APART    0.05     // t this near 1 is the pattern itself

function MLRColourAt( item, stack, x, y )
{
   const Follow = (stack !== null && stack !== undefined && stack.edges !== undefined) ? MLRGridFollow( stack, item.geometry, item.star ) : () => [ 0, 0 ];
   let best = null;
   for ( const [ m, n ] of MLR_COLOUR_NEAR )
      for ( let k = 0, count = Math.round( (MLR_COLOUR_T[1] - MLR_COLOUR_T[0])/0.0025 ); k <= count; ++k )
      {
         const t = MLR_COLOUR_T[0] + 0.0025*k;
         const p = MLROrderPosition( t*m, t*n, item.geometry, item.star.a0, item.star.b0 );
         if ( p === null )
            continue;
         const v = Follow( t*m, t*n );
         const d = Math.hypot( item.star.x + p.x + v[0] - x, item.star.y + p.y + v[1] - y );
         if ( best === null || d < best.d )
            best = { t, order: m + "," + n, d };
      }
   return (best !== null && best.d <= MLR_COLOUR_CLICK*item.lattice.discRadius && Math.abs( best.t - 1 ) >= MLR_COLOUR_APART) ? { t: best.t, order: best.order } : null;
}

/*
 * What MLRColourFind() found, in a sentence; "" where it found nothing.
 */
function MLRColourText( found )
{
   if ( found === null || found === undefined || !found.found )
      return "";
   return "A second, " + ((found.t < 1) ? "smaller" : "larger") + " grid of " + found.orders.length + " fainter reflections is removed too: those of a second colour " +
          "that the filter reflects (its grid is " + (100*found.t).toFixed( 0 ) + " % as wide, its reflections about " + (100*found.part).toFixed( 0 ) + " % as bright).";
}

#endif   // __MLRColour_js

// ----------------------------------------------------------------------------
// EOF MLRColour.js - Released 2026-12-31
