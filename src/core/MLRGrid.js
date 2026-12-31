// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight Script for microlens reflections
// ----------------------------------------------------------------------------
// MLRGrid.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.40
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The places of a pattern's grid without a reflection (D341, D342; design
 * 7.60; R66). The lattice fit gives every group of reflections (all orders of
 * the same |m| and |n|) one brightness of at least 0. Over nebula a group can
 * end at 0 though its reflections are in the image, and it is then neither
 * outlined nor removed.
 *
 *    places = MLRGridPlaces( result, adjust, width, height )
 *    seen   = MLRGridMeasure( maps, result, adjust, { key, orders } )
 *    pipelineOptions.gridLook = MLRNewGridLook()
 *
 * A place is measured by the edges of a donut on it, on the fine structure of
 * the cells (as MLREdges.js does: the nebula's slopes drop out): the pattern's
 * own size and hole, a light that may be stronger on one side. The same donut
 * is fitted at MLR_GRID_BESIDE places around it: a reflection takes more on
 * its place than anywhere beside it, nebula does not (R66: on seven masters
 * and the grid turned by nine angles, where nothing can be).
 *
 * What the pipeline's look finds is as good as fitted: the group takes its
 * brightness (MLRGridLook()). The places it leaves can be added by hand
 * (MLRGridAdd()), one by one, at the brightness measured there.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRGrid_js
#define __MLRGrid_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"
#include "MLRAdjust.js"
#include "MLRRemoval.js"
#include "MLRPipeline.js"
#include "MLRReflections.js"
#include "MLRStack.js"
#include "MLREdges.js"

/*
 * Lengths in disc radii.
 */
var MLR_GRID_OPTIONS = {
   widths:   [ 0.05, 0.08, 0.12, 0.18, 0.27, 0.4 ],   // of the edges: the one that suits the pattern's own reflections
   sharp:    0.08,    // of the donut that decides, at most: a soft one also fits beside its place
   near:     0.06,    // the donut may be this far from the place
   start:    0.12,    // the edges the first weights are made with
   rounds:   2,       // of weights against the nebula
   ratio:    2,       // on its place it takes this many times what it takes beside it (the square roots of the chi-squares)
   ratioWeak: 1.75,   // the same for one the lattice fit has seen, however weak
   seen:     0.3,     // of the patch, for a decision
   weak:     0.33,    // a reflection drawn at less than this part of its light is measured as a place without one
   most:     1.5,     // the brightness is at most this many times the usual one of the pattern
   never:    3        // and a place this many times as bright is something else
};

// where the donut is fitted beside its place: [ distance, how many ]
const MLR_GRID_BESIDE = [ [ 0.16, 8 ], [ 0.28, 12 ], [ 0.4, 12 ] ];
#define MLR_GRID_RAMP     0.73    // the radius that stands for a donut's: the ramp's slope from one side to the other
#define MLR_GRID_SLOPE    1.2     // the ramp's slope, at most
#define MLR_GRID_MOVE     0.12    // D342: a reflection added to a pattern with fitted edges may lie this far from where they put it

function MLRGridClassOf( m, n )
{
   return Math.max( Math.abs( m ), Math.abs( n ) ) + "," + Math.min( Math.abs( m ), Math.abs( n ) );
}

/*
 * The places of the grids of the patterns drawn under adjust, inside the
 * image (width x height), where no reflection is drawn: [ { key (the
 * pattern's, MLRAdjustLadderKey()), sourceId, order: "m,n", m, n, cls, x, y
 * (its middle, image px), R (px), hole (px), seen (the share of the disc's
 * box inside the image) } ].
 */
function MLRGridPlaces( result, adjust, width, height )
{
   const out = [];
   if ( result === null || result === undefined )
      return out;
   const plan = MLRRemovalPlan( result.lattices, width, height, MLRGridChannelCount( result ), { sources: result.sources, adjust } );
   for ( const item of plan.items )
   {
      const L = item.lattice;
      const drawn = {};
      item.classes.forEach( ( c, j ) =>
      {
         if ( item.amplitudes.some( a => a[j] > 0 ) )
            for ( const [ m, n ] of c.orders )
               drawn[m + "," + n] = true;
      } );
      for ( const c of MLROrderClasses( item.geometry.maxOrder ) )
         for ( const [ m, n ] of c.orders )
         {
            if ( drawn[m + "," + n] === true )
               continue;
            const p = MLROrderPosition( m, n, item.geometry, item.star.a0, item.star.b0 );
            if ( p === null )
               continue;
            const x = item.star.x + p.x;
            const y = item.star.y + p.y;
            const R = L.discRadius;
            const w = Math.min( width - 0.5, x + R ) - Math.max( -0.5, x - R );
            const h = Math.min( height - 0.5, y + R ) - Math.max( -0.5, y - R );
            if ( !(w > 0.1*R) || !(h > 0.1*R) )
               continue;
            out.push( { key: MLRAdjustLadderKey( L, L.sourceId ), sourceId: L.sourceId, order: m + "," + n, m, n, cls: c.id, x, y, R,
                        hole: ((L.epsilon > 0) ? L.epsilon : 0)*R, seen: w*h/(4*R*R) } );
         }
   }
   return out;
}

/*
 * How many channels the lattices of a result speak of.
 */
function MLRGridChannelCount( result )
{
   let most = 0;
   for ( const L of result.lattices )
      for ( const pc of (L.perChannel || []) )
         most = Math.max( most, pc.channel + 1 );
   return Math.max( 1, most );
}

/*
 * The donut of a place on the cells of a record r (MLREdgesReflection()),
 * moved by (dx, dy) px, with edges w radii wide: its fine structure with an
 * even light and with one that grows outward, and their best mix on r.y with
 * r's weights: { gain, a (the even light), b (the outward one, |b| <= a),
 * flat, side }.
 */
function MLRGridDonut( r, R, shape, w, dx, dy )
{
   const g = Object.assign( {}, shape, { wo: w, wh: w, places: shape.copies.map( c => [ c[0] + dx, c[1] + dy, c[2] ] ) } );
   const flat = new Float64Array( r.n );
   const side = new Float64Array( r.n );
   MLREdgesDonuts( r, R, g, ( t, e, h, ct ) =>
   {
      flat[t] += e;
      side[t] += e*ct;
   } );
   MLREdgesFine( r, flat );
   MLREdgesFine( r, side );
   let ff = 0;
   let fs = 0;
   let ss = 0;
   let fy = 0;
   let sy = 0;
   for ( let t = 0; t < r.n; ++t )
   {
      const k = r.weight[t];
      ff += k*flat[t]*flat[t];
      fs += k*flat[t]*side[t];
      ss += k*side[t]*side[t];
      fy += k*flat[t]*r.y[t];
      sy += k*side[t]*r.y[t];
   }
   const best = { gain: 0, a: 0, b: 0, flat, side };
   const Try = ( a, b ) =>
   {
      const gain = 2*(a*fy + b*sy) - a*a*ff - 2*a*b*fs - b*b*ss;
      if ( a > 0 && gain > best.gain )
         Object.assign( best, { gain, a, b } );
   };
   const d = ff*ss - fs*fs;
   if ( d > 0 )
   {
      const a = (fy*ss - sy*fs)/d;
      const b = (sy*ff - fy*fs)/d;
      if ( Math.abs( b ) <= a )
         Try( a, b );
   }
   for ( const s of [ -1, 1 ] )
   {
      const q = ff + 2*s*fs + ss;
      if ( q > 0 )
         Try( (fy + s*sy)/q, s*(fy + s*sy)/q );
   }
   return best;
}

/*
 * D342: where the fitted edges of a stack's entry put a reflection and its
 * hole: a function ( m, n ) => [ dx, dy (px), hx, hy (radii) ]: its own
 * values, and for one that has none those of a plane through the others',
 * held within what they are. lattice, star: the plan item's.
 */
function MLRGridFollow( stack, geometry, star )
{
   const At = ( m, n ) =>
   {
      const p = MLROrderPosition( m, n, geometry, star.a0, star.b0 );
      return (p !== null) ? [ 1, p.x/geometry.K, p.y/geometry.K ] : null;
   };
   const own = stack.edges.orders;
   const rows = Object.keys( own ).map( o => ( { at: At.apply( null, o.split( "," ).map( Number ) ), v: own[o] } ) ).filter( q => q.at !== null );
   const planes = [ 0, 1, 2, 3 ].map( k =>
   {
      const mean = (rows.length > 0) ? rows.reduce( ( s, q ) => s + q.v[k], 0 )/rows.length : 0;
      const most = rows.reduce( ( s, q ) => Math.max( s, Math.abs( q.v[k] ) ), 0 );
      if ( rows.length < 4 )
         return { c: [ mean, 0, 0 ], most };
      const A = [ [ 0, 0, 0 ], [ 0, 0, 0 ], [ 0, 0, 0 ] ];
      const b = [ 0, 0, 0 ];
      for ( const q of rows )
         for ( let i = 0; i < 3; ++i )
         {
            b[i] += q.at[i]*q.v[k];
            for ( let j = 0; j < 3; ++j )
               A[i][j] += q.at[i]*q.at[j];
         }
      const c = MLRGridSolve3( A, b );
      return { c: (c !== null) ? c : [ mean, 0, 0 ], most };
   } );
   return ( m, n ) =>
   {
      const v = own[m + "," + n];
      const at = At( m, n );
      if ( v !== undefined )
         return v.slice( 0, 4 );
      return planes.map( p => (at === null) ? 0 : Math.max( -p.most, Math.min( p.most, p.c[0] + p.c[1]*at[1] + p.c[2]*at[2] ) ) );
   };
}

/*
 * The solution of three equations A x = b, null when they do not say it.
 */
function MLRGridSolve3( A, b )
{
   const Det = M => M[0][0]*(M[1][1]*M[2][2] - M[1][2]*M[2][1]) - M[0][1]*(M[1][0]*M[2][2] - M[1][2]*M[2][0]) + M[0][2]*(M[1][0]*M[2][1] - M[1][1]*M[2][0]);
   const d = Det( A );
   if ( !(Math.abs( d ) > 1e-9*Math.abs( A[0][0]*A[1][1]*A[2][2] )) )
      return null;
   return [ 0, 1, 2 ].map( k => Det( A.map( ( row, i ) => row.map( ( v, j ) => (j === k) ? b[i] : v ) ) )/d );
}

/*
 * The places of a pattern measured. maps: the pipeline's; result: the
 * pipeline's; adjust: the controls as the preview shows them (or null).
 * options: key (the pattern's, default the first), ref (the channel, 0),
 * orders ( [ "m,n" ], default all places without a reflection), starless (as
 * MLRFitEdges()'s, or null), width (of the edges, radii; default: found),
 * place (true: rows get move, [ dx, dy ] px, where the donut fits best near
 * the place), and any of MLR_GRID_OPTIONS.
 *
 * Returns { reason ("" or why nothing can be measured), edge (the width of the
 * edges that suits the pattern, radii), usual (the median brightness of its
 * own reflections by their edges, NaN without one), rows: [ { order, cls,
 * share (of its patch that can be used), light (its mean brightness, image
 * units), slope (of the ramp, as a lattice's gradient), drawn (how bright it
 * is drawn now, 0 for a place without a reflection), on, beside (the square
 * root of what the donut takes on its place, and at the second best place
 * beside it), ratio } ], known: the same of the pattern's own reflections;
 * beside and ratio are NaN there but for those drawn at less than weak times
 * their light }.
 */
function MLRGridMeasure( maps, result, adjust, options )
{
   const o = Object.assign( {}, MLR_GRID_OPTIONS );
   for ( const k in o )
      o[k] = MLROption( options, k, o[k] );
   const ref = MLROption( options, "ref", 0 );
   const a0 = (adjust !== null && adjust !== undefined) ? adjust : MLRNewAdjust( {} );
   const patterns = MLRStackPatterns( result, a0 );
   const key = MLROption( options, "key", null ) || ((patterns.length > 0) ? patterns[0].key : null);
   const out = { reason: "", edge: NaN, usual: NaN, rows: [], known: [] };
   const scene = MLRStackScene( maps, result, a0, key, ref, MLROption( options, "starless", null ) );
   if ( scene.reason !== undefined )
   {
      out.reason = scene.reason;
      return out;
   }
   const { item, discs, lattice } = scene;
   if ( discs.length === 0 )
   {
      out.reason = "There is no pattern to look in.";
      return out;
   }
   const R = lattice.discRadius;
   // (a place is judged by itself: from as many cells as that takes)
   const E = Object.assign( {}, MLR_EDGES_OPTIONS, { minCells: MLR_EDGES_OPTIONS.ownCells, minLit: 0 } );
   const grid = MLREdgesGrid( maps, scene.E, scene.usable, Math.max( 1, Math.floor( R/(maps.factor*E.cells) ) ) );
   const base = MLREdgesBase( lattice, item.star );
   const NA = R/lattice.K;
   const stack = (a0.stacks !== undefined && a0.stacks[key] !== undefined) ? a0.stacks[key] : null;
   const fitted = stack !== null && stack.edges !== undefined;
   const hole = (stack !== null) ? stack.hole : [ (lattice.epsilon > 0) ? lattice.epsilon : 0, 0, 0, 0 ];
   const angles = (hole[0] > 0) ? MLRStackVaneAngles( lattice, a0 ).map( a => a*Math.PI/180 ) : [];
   const shape = { ro: (stack !== null) ? stack.outer[0] : 1, rh: hole[0], hx: hole[2], hy: hole[3],
                   depth: (angles.length > 0) ? MLR_VANE_ASSUMED_DEPTH : 0, half: MLR_VANE_ASSUMED_WIDTH, blur: 0, angles,
                   centre: [ -(item.star.a0 || 0)/NA, -(item.star.b0 || 0)/NA ], fringe: 0, radial: null,
                   copies: (stack !== null) ? stack.copies : [ [ 0, 0, 1 ] ] };
   const scale = Math.max( ...discs.map( d => d.weight0 ) )/a0.latticeAmount;
   // (D342: with fitted edges, where these put it)
   const Follow = fitted ? MLRGridFollow( stack, item.geometry, item.star ) : null;
   const Shape = r =>
   {
      if ( Follow === null )
         return shape;
      if ( r.follow === undefined )
      {
         const v = Follow( r.rr.m, r.rr.n );
         r.follow = Object.assign( {}, shape, { hx: v[2], hy: v[3], copies: shape.copies.map( c => [ c[0] + v[0], c[1] + v[1], c[2] ] ) } );
      }
      return r.follow;
   };
   const Donut = ( r, w, at ) => MLRGridDonut( r, R, Shape( r ), w, at[0], at[1] );
   const Weigh = ( r, q ) =>
   {
      r.weight = MLREdgesWeights( r, Float64Array.from( r.y, ( v, t ) => v - q.a*q.flat[t] - q.b*q.side[t] ), R );
   };

   // the pattern's own reflections: how wide its edges are
   out.edge = MLROption( options, "width", fitted ? stack.outer[1] : NaN );
   const known = [];
   for ( const d of discs )
   {
      const r = MLREdgesReflection( grid, d, base, R, scale, E );
      if ( r === null || r.share < o.seen )
         continue;
      r.drawn = d.weight0/a0.latticeAmount;
      for ( let round = 0; round < o.rounds; ++round )
         Weigh( r, Donut( r, (out.edge > 0) ? out.edge : o.start, [ 0, 0 ] ) );
      known.push( r );
   }
   if ( !(out.edge > 0) )
   {
      let most = -1;
      for ( const w of o.widths )
      {
         const gain = known.reduce( ( s, r ) => s + Donut( r, w, [ 0, 0 ] ).gain/(r.sigma*r.sigma), 0 );
         if ( gain > most )
         {
            most = gain;
            out.edge = w;
         }
      }
   }
   const sharp = Math.min( o.sharp, out.edge );
   const Row = ( r, gain, at ) =>
   {
      const q = Donut( r, out.edge, at );
      return { order: r.order, cls: MLRGridClassOf( r.rr.m, r.rr.n ), share: r.share, light: q.a*scale,
               slope: (q.a > 0) ? Math.max( -MLR_GRID_SLOPE, Math.min( MLR_GRID_SLOPE, q.b/q.a/MLR_GRID_RAMP ) ) : 0,
               drawn: (r.drawn > 0) ? r.drawn : 0, on: Math.sqrt( gain ), beside: NaN, ratio: NaN };
   };
   // on its place against beside it
   const Look = r =>
   {
      let at = [ 0, 0 ];
      let on = null;
      for ( let round = 0; round <= o.rounds; ++round )
      {
         on = null;
         for ( let k = 0; k <= 8; ++k )
         {
            const t = k*Math.PI/4;
            const d = (k === 0) ? [ 0, 0 ] : [ o.near*R*Math.cos( t ), o.near*R*Math.sin( t ) ];
            const q = Donut( r, sharp, d );
            if ( on === null || q.gain > on.gain )
            {
               on = q;
               at = d;
            }
         }
         if ( round < o.rounds )
            Weigh( r, on );
      }
      const list = [];
      for ( const [ far, n ] of MLR_GRID_BESIDE )
         for ( let k = 0; k < n; ++k )
         {
            const t = 2*Math.PI*(k + ((n > 8) ? 0.5 : 0))/n;
            list.push( Donut( r, sharp, [ far*R*Math.cos( t ), far*R*Math.sin( t ) ] ).gain );
         }
      list.sort( ( a, b ) => b - a );
      if ( MLROption( options, "place", false ) )
         for ( let step = 0.5*o.near*R; step > 0.1*o.near*R; step /= 2 )
            for ( let moved = true; moved; )
            {
               moved = false;
               for ( const [ x, y ] of [ [ -1, 0 ], [ 1, 0 ], [ 0, -1 ], [ 0, 1 ] ] )
               {
                  const d = [ at[0] + x*step, at[1] + y*step ];
                  const q = Donut( r, sharp, d );
                  if ( q.gain > on.gain && Math.hypot( d[0], d[1] ) <= MLR_GRID_MOVE*R )
                  {
                     on = q;
                     at = d;
                     moved = true;
                  }
               }
            }
      const row = Row( r, on.gain, at );
      row.move = at;
      row.beside = Math.sqrt( list[1] );
      row.ratio = (row.beside > 0) ? Math.min( 99, row.on/row.beside ) : ((row.on > 0) ? 99 : 0);
      return row;
   };
   for ( const r of known )
   {
      const row = Row( r, Donut( r, sharp, [ 0, 0 ] ).gain, [ 0, 0 ] );
      out.known.push( (row.drawn < o.weak*row.light) ? Look( r ) : row );
   }
   const lights = out.known.map( q => q.light ).sort( ( a, b ) => a - b );
   if ( lights.length > 0 )
      out.usual = lights[lights.length >> 1];
   for ( const q of out.known )
      q.usual = MLRGridExpected( out.known, q.order, q.cls );

   const wanted = MLROption( options, "orders", null );
   for ( const p of MLRGridPlaces( result, a0, maps.fullWidth, maps.fullHeight ) )
   {
      if ( p.key !== key || (wanted !== null && wanted.indexOf( p.order ) < 0) )
         continue;
      const r = MLREdgesReflection( grid, { m: p.m, n: p.n }, base, R, scale, E );
      const row = (r !== null) ? Look( r ) : { order: p.order, cls: p.cls, share: 0, light: 0, slope: 0, drawn: 0, on: 0, beside: 0, ratio: 0 };
      row.usual = MLRGridExpected( out.known, p.order, p.cls );
      out.rows.push( row );
   }
   return out;
}

/*
 * D462 (design 7.105): the brightness to expect at the place "m,n" from the
 * measured reflections (known) of the nearest ring that is not farther out:
 * the light falls outward, so in a pattern of which mostly the faint outer
 * reflections are seen the usual one says too little for the inner places.
 * 0 without any.
 */
function MLRGridExpected( known, order, cls )
{
   const Far = q => Math.hypot( ...q.split( "," ).map( Number ) );
   const at = Far( order ) + 1e-9;
   const list = known.filter( q => q.cls !== cls && q.light > 0 && Far( q.order ) <= at );
   if ( list.length === 0 )
      return 0;
   const near = Math.max( ...list.map( q => Far( q.order ) ) ) - 1e-9;
   const lights = list.filter( q => Far( q.order ) >= near ).map( q => q.light ).sort( ( a, b ) => a - b );
   return lights[lights.length >> 1];
}

/*
 * The brightness a measured place is judged by: that of its ring, where this
 * is more than the usual one of the pattern.
 */
function MLRGridUsual( row, usual )
{
   return (row.usual > usual) ? row.usual : usual;
}

/*
 * True when a measured place (a row of MLRGridMeasure(), with its usual
 * brightness) holds a reflection.
 */
function MLRGridSeen( row, usual, options )
{
   const o = Object.assign( {}, MLR_GRID_OPTIONS, options || {} );
   return row.share >= o.seen && row.light > 0 && usual > 0 && row.light <= o.never*MLRGridUsual( row, usual ) &&
          row.ratio >= ((row.drawn > 0) ? o.ratioWeak : o.ratio);
}

/*
 * D341: the pipeline's look, once its patterns are found and before the light
 * inside the reflections is measured. scene, kept: as MLRVaneLook()'s. A group
 * whose brightness is 0, or next to nothing, takes that of its places that
 * show a reflection (their mean, weighted by what they take); lattice.byEdges
 * says which: [ { cls, order (the clearest place), ratio, light, was } ]. In a
 * colour image the other channels take it in the pattern's own proportions.
 * Returns how many groups were filled.
 */
function MLRGridLook( scene, kept )
{
   const { maps, sources, lattices, located, flags } = scene;
   const ref = MLRPipelineReferenceChannel( sources );
   const result = { sources, lattices, located, imageFlags: flags };
   let filled = 0;
   for ( const L of lattices )
   {
      if ( !(L.accepted || L.forced) || L.enabled === false || (L.copies !== undefined && L.copies !== null && L.copies.length > 0) )
         continue;
      const main = L.perChannel.find( pc => pc.channel === ref );
      if ( main === undefined || !MLRLatticeChannelUsed( L, main ) )
         continue;
      MLRHeartbeat( "edges" );
      const place = JSON.stringify( [ L.sourceId, L.surface || 1, L.K, L.s, L.patternCentre.x, L.patternCentre.y, L.discRadius, L.epsilon, ref,
                                      Array.from( main.amplitudes ) ] );
      if ( kept[place] === undefined )
         kept[place] = MLRGridMeasure( maps, result, null, { key: MLRAdjustLadderKey( L, L.sourceId ), ref } );
      const seen = kept[place];
      if ( seen.reason !== "" )
         continue;
      const usual = seen.usual;
      const rows = seen.rows.concat( seen.known.filter( q => q.ratio === q.ratio ) );
      L.gridLook = { edge: seen.edge, usual, rows: rows.map( q => Object.assign( { seen: MLRGridSeen( q, usual ) }, q ) ) };
      const classes = MLROrderClasses( L.maxOrder );
      const used = L.perChannel.filter( pc => MLRLatticeChannelUsed( L, pc ) );
      const Total = pc => pc.amplitudes.reduce( ( s, a ) => s + Math.max( 0, a ), 0 );
      const shares = used.map( pc => Total( pc )/Total( main ) );
      for ( let j = 0; j < classes.length; ++j )
      {
         const at = rows.filter( q => q.cls === classes[j].id && MLRGridSeen( q, usual ) );
         if ( at.length === 0 || (!(main.amplitudes[j] > 0) && used.some( pc => pc.amplitudes[j] > 0 )) )
            continue;
         const sw = at.reduce( ( s, q ) => s + q.on*q.on, 0 );
         const Mean = name => at.reduce( ( s, q ) => s + q.on*q.on*q[name], 0 )/sw;
         const light = Math.min( Mean( "light" ), MLR_GRID_OPTIONS.most*MLRGridUsual( at[0], usual ) );
         const was = Math.max( 0, main.amplitudes[j] );
         if ( !(light > was) )
            continue;
         const first = at.reduce( ( p, q ) => (q.ratio > p.ratio) ? q : p );
         MLRGridSetClass( L, j, main, used, used.map( ( pc, k ) => light*shares[k] ), 1/first.ratio );
         if ( L.gradients !== undefined && L.gradients !== null && j < L.gradients.length )
            L.gradients[j] = Mean( "slope" );
         L.byEdges = (L.byEdges || []).concat( [ { cls: classes[j].id, order: first.order, ratio: first.ratio, light, was } ] );
         ++filled;
      }
   }
   return filled;
}

/*
 * The brightness of group j of a lattice in the channels used (perChannel
 * entries; main: the one lattice.amplitudes speaks of), with its error as a
 * part of it.
 */
function MLRGridSetClass( lattice, j, main, used, amounts, error )
{
   const With = ( list, v ) =>
   {
      const out = Float64Array.from( list );
      out[j] = v;
      return out;
   };
   used.forEach( ( pc, k ) =>
   {
      pc.amplitudes = With( pc.amplitudes, amounts[k] );
      pc.sigma = With( pc.sigma, error*amounts[k] );
      if ( pc === main )
      {
         lattice.amplitudes = pc.amplitudes;
         lattice.sigma = pc.sigma;
      }
   } );
}

/*
 * What the detection's look added, in words ("" without): for the source's
 * report and the status line.
 */
function MLRGridText( lattice )
{
   const list = lattice.byEdges || [];
   if ( list.length === 0 )
      return "";
   const names = list.map( q => "(" + q.cls + ")" );
   return "Found by the edges of its reflections, where the fit of the brightness saw " + (list.every( q => !(q.was > 0) ) ? "nothing" : "next to nothing") + ": group" +
          ((names.length > 1) ? "s " + names.slice( 0, -1 ).join( ", " ) + " and " : " ") + names[names.length - 1] + ".";
}

/*
 * D342: a reflection added by hand at the place "m,n" of a pattern, at the
 * brightness measured there. maps, result, adjust: as MLRGridMeasure()'s.
 * options: key (the pattern's), order, ref (the channel, 0), starless.
 *
 * Returns { adjust (with it), order, light (its brightness in ref, image
 * units), usual (the pattern's, there: MLRGridUsual()), row (MLRGridMeasure()'s, or null), how: "seen"
 * (its edges are there), "faint" (they stand out little), "dark" (hardly any
 * light: drawn at MLR_GRID_FAINT of the usual one, to be set by eye) or
 * "guess" (too little of it can be measured: the usual one) }; { adjust,
 * order, how: "" } where nothing can be added (no pattern, or one is drawn
 * there).
 */
#define MLR_GRID_FAINT    0.25

function MLRGridAdd( maps, result, adjust, options )
{
   const { key, order } = options;
   const ref = MLROption( options, "ref", 0 );
   const width = maps.fullWidth;
   const height = maps.fullHeight;
   if ( !MLRGridPlaces( result, adjust, width, height ).some( p => p.key === key && p.order === order ) )
      return { adjust, order, how: "" };
   const plan = MLRRemovalPlan( result.lattices, width, height, maps.mean.length, { sources: result.sources, adjust } );
   const item = plan.items.find( it => MLRAdjustLadderKey( it.lattice, it.lattice.sourceId ) === key );
   const stack = (adjust.stacks !== undefined) ? adjust.stacks[key] : undefined;
   const seen = MLRGridMeasure( maps, result, adjust, { key, ref, orders: [ order ], starless: MLROption( options, "starless", null ),
                                                        place: stack !== undefined && stack.edges !== undefined } );
   const row = (seen.reason === "" && seen.rows.length > 0) ? seen.rows[0] : null;
   const Drawn = c => item.amplitudes[c].filter( ( a, j ) => a > 0 && item.classes[j].orders.length > 0 ).sort( ( a, b ) => a - b );
   const Middle = list => (list.length > 0) ? list[list.length >> 1] : 0;
   const all = (seen.usual > 0) ? seen.usual : Middle( Drawn( ref ) );
   const usual = (row !== null) ? MLRGridUsual( row, all ) : all;
   const o = MLR_GRID_OPTIONS;
   let how = "guess";
   let light = usual;
   if ( row !== null && row.share >= o.seen && row.light <= o.never*usual )
   {
      how = (row.light > 0 && row.ratio >= o.ratioWeak) ? "seen" : ((row.light < MLR_GRID_FAINT*usual) ? "dark" : "faint");
      light = (how === "seen") ? row.light : Math.max( MLR_GRID_FAINT*usual, Math.min( row.light, o.most*usual ) );
   }
   const Sum = c => item.amplitudes[c].reduce( ( s, a ) => s + a, 0 );
   const amounts = item.amplitudes.map( ( a, c ) => (c === ref) ? light : ((Sum( ref ) > 0) ? light*Sum( c )/Sum( ref ) : 0) );
   if ( !(amounts.some( a => a > 0 )) )
      return { adjust, order, how: "" };
   const slope = (row !== null && how !== "guess" && how !== "dark") ? row.slope : 0;
   let a = MLRAdjustSetPlace( adjust, key, order, { amounts: amounts.map( v => Number( v.toPrecision( 6 ) ) ), slope: Number( slope.toFixed( 3 ) ) } );
   // drawn as the pattern's others are: their donuts, their edges
   if ( stack !== undefined )
   {
      const fields = {};
      const drawn = item.classes.reduce( ( s, c, j ) => s + ((item.amplitudes[ref][j] > 0) ? c.orders.length : 0), 0 );
      if ( stack.orders.length > 0 && (stack.edges !== undefined || 2*stack.orders.length >= drawn) )
         fields.orders = stack.orders.concat( [ order ] );
      if ( stack.edges !== undefined )
      {
         const at = order.split( "," ).map( Number );
         const h = MLREdgesCrescent( MLR_GRID_RAMP*slope );
         const one = [ 1, h[1], 0, h[2], 0, h[3], 0 ];
         const place = MLRGridFollow( stack, item.geometry, item.star )( at[0], at[1] );
         if ( how === "seen" && row.share >= 0.5 )
            for ( const k of [ 0, 1 ] )
               place[k] = Math.max( -MLR_STACK_MAX_PX, Math.min( MLR_STACK_MAX_PX, place[k] + row.move[k] ) );
         const v = place.concat( one, one ).map( x => Number( x.toFixed( 4 ) ) );
         fields.edges = Object.assign( {}, stack.edges, { orders: Object.assign( {}, stack.edges.orders, { [order]: v } ) } );
      }
      a = MLRAdjustSetStack( a, key, fields );
   }
   return { adjust: a, order, light, usual, row, how };
}

/*
 * What was added, in a sentence or two, for the panel.
 */
function MLRGridAddText( label, found )
{
   const part = (100*found.light/found.usual).toFixed( 0 ) + " % of the usual brightness there";
   switch ( found.how )
   {
   case "seen":
      return label + " added: its edges are in the image, at " + part + ".";
   case "faint":
      return label + " added at " + part + ", as measured there. Its edges stand out little: check it, and set its Amount by eye.";
   case "dark":
      return label + " added at " + part + ". The image shows hardly any light of it there: set its Amount by eye, or take it off again.";
   case "guess":
      return label + " added at the usual brightness of this pattern: too little of it can be measured. Set its Amount by eye.";
   }
   return "Nothing was added: there is no free place of the pattern there.";
}

/*
 * What goes into the pipeline's options as gridLook.
 */
function MLRNewGridLook()
{
   const kept = {};
   return scene => MLRGridLook( scene, kept );
}

#endif   // __MLRGrid_js

// ----------------------------------------------------------------------------
// EOF MLRGrid.js - Released 2026-12-31
