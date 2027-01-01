// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRGlowStars.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.42
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * MLR FixStarGlow (design section 14, D375): which stars of a combined colour
 * image had their ghosts corrected, and what was done to each colour.
 *
 * A colour image keeps nothing of the corrections of the images it was made
 * from, but its history names those images (MLRGlowCombinations()). What
 * MicrolensReflectionRemoval wrote about each of them is read as a note:
 *
 *    { ids        the names of the corrected image (the log's windows)
 *      at         when it was written, ms since 1970, or null
 *      by         "image" (its own MLR: properties) or "log" (a run log)
 *      width, height, filter, object
 *      stars      [ { x, y, exact (false: read from a log, to a hundredth
 *                 of the frame), disc (the radius of the pattern's
 *                 reflections, 0 when unknown), ghosts: [ { x, y (from the
 *                 star), R, hole (share of R), light, sigma (of the light),
 *                 removed } ] } ] }
 *
 * MLRGlowMatch() gives each colour its note, MLRGlowStarsOf() joins the notes'
 * stars, and MLRGlowRegion() says where the ghosts' light was: from "clear"
 * (inside every hole: no ghost ever reached the glow there) to "outer".
 *
 * Coordinates: full-resolution pixels, centres at integers.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRGlowStars_js
#define __MLRGlowStars_js

#include "MLRNumerics.js"
#include "MLRMetadata.js"
#include "MLRPlan.js"

#define MLR_GLOW_SAME_STAR       0.02   // two notes' stars are one within 2 % of the longer side
#define MLR_GLOW_SAME_ASPECT     0.005  // frames of one shape: a drizzled or resampled image
#define MLR_GLOW_SIGMA_UNKNOWN   0.5    // a ghost without a measured error: half its light

// ----------------------------------------------------------------------------
// The history of the colour image
// ----------------------------------------------------------------------------

/*
 * The images a colour image was made from, by its history
 * (MLRHistoryDetailFromXML()), the latest step first: [ { step, channels: [
 * names for R, for G, for B ] } ]. ChannelCombination names one image per
 * channel; PixelMath's expressions may name several.
 */
function MLRGlowCombinations( detail )
{
   const out = [];
   for ( let k = (detail || []).length - 1; k >= 0; --k )
   {
      const d = detail[k];
      if ( d.id === "ChannelCombination" && d.tables !== undefined && d.tables.channels !== undefined )
      {
         const cols = (d.columns !== undefined && d.columns !== null && d.columns.channels !== undefined) ? d.columns.channels : [];
         const iEnabled = (cols.indexOf( "enabled" ) >= 0) ? cols.indexOf( "enabled" ) : 0;
         const iId = (cols.indexOf( "id" ) >= 0) ? cols.indexOf( "id" ) : 1;
         const channels = [ [], [], [] ];
         d.tables.channels.slice( 0, 3 ).forEach( ( row, c ) =>
         {
            if ( String( row[iEnabled] ).toLowerCase() !== "false" && typeof row[iId] === "string" && row[iId].length > 0 )
               channels[c].push( row[iId] );
         } );
         out.push( { step: d.id, channels } );
      }
      else if ( d.id === "PixelMath" && d.parameters !== undefined )
      {
         const p = d.parameters;
         const single = String( p.useSingleExpression ).toLowerCase() !== "false";
         const channels = [ "expression", "expression1", "expression2" ].map( name =>
         {
            const text = String( (single ? p.expression : p[name]) || "" );
            const names = text.match( /[A-Za-z_][A-Za-z0-9_]*/g ) || [];
            return names.filter( ( n, i ) => names.indexOf( n ) === i );
         } );
         out.push( { step: d.id, channels } );
      }
   }
   return out;
}

// ----------------------------------------------------------------------------
// The notes
// ----------------------------------------------------------------------------

function MLRGlowNumber( x )
{
   return typeof x === "number" && isFinite( x );
}

/*
 * The notes of a run log's text (one per Apply whose fit was recorded; a log
 * may hold several): lines that cannot be read are skipped.
 */
function MLRGlowNotesFromLog( text )
{
   const notes = [];
   let start = null;
   let apply = null;
   for ( const line of String( text ).split( "\n" ) )
   {
      // only three kinds of lines matter; the others are not parsed
      if ( !/"e":"(start|apply|fitRecord)"/.test( line.substring( 0, 80 ) ) )
         continue;
      let r = null;
      try
      {
         r = JSON.parse( line );
      }
      catch ( x )
      {
         continue;
      }
      if ( r === null || typeof r !== "object" )
         continue;
      if ( r.e === "start" )
         start = r;
      else if ( r.e === "apply" )
         apply = (r.ok === true) ? r : null;
      else if ( r.e === "fitRecord" && apply !== null )
      {
         const note = MLRGlowNoteFromRecords( start, apply, r );
         if ( note !== null )
            notes.push( note );
         apply = null;
      }
   }
   return notes;
}

/*
 * One note from a log's start, apply and fitRecord records, or null.
 */
function MLRGlowNoteFromRecords( start, apply, fit )
{
   const frame = fit.frame;
   if ( !Array.isArray( frame ) || !(frame[0] > 0) || !(frame[1] > 0) )
      return null;
   const W = frame[0];
   const H = frame[1];
   const s = (start !== null) ? start : {};
   const windows = Array.isArray( apply.windows ) ? apply.windows.filter( w => typeof w === "string" ) : [];
   // the first window is the corrected image; in place it is the image itself
   const ids = (windows.length > 0) ? [ windows[0] ] : [];
   if ( ids.length === 0 && s.image !== undefined && s.image !== null && typeof s.image.id === "string" )
      ids.push( s.image.id );
   const at = MLRGlowTime( s.at );
   const stars = [];
   const Star = id =>
   {
      let q = stars.find( t => t.id === id );
      if ( q === undefined )
      {
         q = { id, x: NaN, y: NaN, exact: false, disc: 0, ghosts: [] };
         stars.push( q );
      }
      return q;
   };
   for ( const p of (Array.isArray( fit.patterns ) ? fit.patterns : []) )
      if ( p !== null && Array.isArray( p.star ) && MLRGlowNumber( p.star[0] ) && MLRGlowNumber( p.star[1] ) )
      {
         const q = Star( p.source );
         q.x = p.star[0]*W;
         q.y = p.star[1]*H;
         q.disc = Math.max( q.disc, (p.R > 0) ? p.R : 0 );
      }
   for ( const g of (Array.isArray( fit.around ) ? fit.around : []) )
      if ( g !== null && g.R > 0 && Array.isArray( g.at ) )
      {
         const light = Math.max( 0, ...(g.light || []).filter( MLRGlowNumber ) );
         Star( g.source ).ghosts.push( { x: (g.at[0] || 0)*g.R, y: (g.at[1] || 0)*g.R, R: g.R, hole: (g.hole > 0) ? g.hole : 0,
                                         light, sigma: ((g.error > 0) ? g.error : MLR_GLOW_SIGMA_UNKNOWN)*light,
                                         removed: g.drawn === true } );
      }
   const placed = stars.filter( q => MLRGlowNumber( q.x ) );
   if ( placed.length === 0 )
      return null;
   const header = (s.header !== undefined && s.header !== null) ? s.header : {};
   const optics = (fit.optics !== undefined && fit.optics !== null) ? fit.optics : {};
   return { ids, at: (at !== null) ? at + 1000*((fit.t > 0) ? fit.t : 0) : null, by: "log", width: W, height: H,
            filter: (typeof optics.filter === "string") ? optics.filter : null,
            object: (typeof header.OBJECT === "string") ? header.OBJECT : null, stars: placed };
}

/*
 * The milliseconds since 1970 of a time as the log writes it
 * (2026-12-28T03:50:29Z), or null.
 */
function MLRGlowTime( text )
{
   const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)/.exec( String( text ) );
   if ( m === null )
      return null;
   // days from the civil date (the core has no Date)
   const y = Number( m[1] ) - ((Number( m[2] ) <= 2) ? 1 : 0);
   const era = Math.floor( y/400 );
   const yoe = y - 400*era;
   const mp = (Number( m[2] ) + 9) % 12;
   const doy = Math.floor( (153*mp + 2)/5 ) + Number( m[3] ) - 1;
   const doe = 365*yoe + Math.floor( yoe/4 ) - Math.floor( yoe/100 ) + doy;
   const days = 146097*era + doe - 719468;
   return 1000*(86400*days + 3600*Number( m[4] ) + 60*Number( m[5] ) + Number( m[6] ));
}

/*
 * The note of a corrected image that is open, from its MLR: properties:
 * image { id, width, height, filter, object }, properties { sources, ghosts,
 * adjust: the parsed MLR:Sources, MLR:Ghost and MLR:Adjust, or null }. Null
 * when it holds no star whose reflections were removed.
 */
function MLRGlowNoteFromProperties( image, properties )
{
   const p = properties || {};
   const ghosts = Array.isArray( p.ghosts ) ? p.ghosts : [];
   const stacks = (p.adjust !== null && p.adjust !== undefined && p.adjust.stacks !== undefined) ? p.adjust.stacks : {};
   const stars = [];
   for ( const s of (Array.isArray( p.sources ) ? p.sources : []) )
   {
      if ( s === null || !MLRGlowNumber( s.x ) || !MLRGlowNumber( s.y ) )
         continue;
      const lattices = (s.lattices || []).filter( L => L.accepted === true || L.forced === true || L.marked === true );
      const own = ghosts.filter( g => String( g.id ).indexOf( s.id + "G" ) === 0 && (g.selected === true || g.accepted === true) && g.R0 > 0 );
      if ( lattices.length === 0 && own.length === 0 )
         continue;
      stars.push( { id: s.id, x: s.x, y: s.y, exact: true, disc: Math.max( 0, ...lattices.map( L => L.discRadius || 0 ) ),
                    ghosts: own.map( g =>
                    {
                       // the edge fit's own numbers, where it drew this ghost
                       let sigma = NaN;
                       let light = Math.max( 0, ...(g.perChannel || []).map( c => c.amplitude || 0 ) );
                       for ( const key of Object.keys( stacks ) )
                       {
                          const e = (stacks[key] || {}).edges;
                          const f = (key.split( "#" )[0] === s.id && e !== undefined && e !== null && e.ghosts !== undefined && e.ghosts !== null) ?
                                    e.ghosts[String( g.id ).substring( s.id.length )] : undefined;
                          if ( f !== undefined && f !== null )
                          {
                             sigma = f.sigma;
                             light = Math.max( light, ...(f.amounts || []) );
                          }
                       }
                       return { x: g.cx - s.x, y: g.cy - s.y, R: g.R0, hole: (g.epsilon > 0) ? g.epsilon : 0, light,
                                sigma: (sigma > 0) ? sigma : MLR_GLOW_SIGMA_UNKNOWN*light, removed: g.selected === true };
                    } ) } );
   }
   if ( stars.length === 0 )
      return null;
   return { ids: [ image.id ], at: null, by: "image", width: image.width, height: image.height, filter: image.filter || null,
            object: image.object || null, stars };
}

// ----------------------------------------------------------------------------
// Which note belongs to which colour
// ----------------------------------------------------------------------------

/*
 * The colour (0, 1, 2) of a filter's name, or -1.
 */
function MLRGlowFilterChannel( name )
{
   const t = String( name || "" ).trim().toUpperCase();
   return (t === "R" || t === "RED") ? 0 : ((t === "G" || t === "GREEN") ? 1 : ((t === "B" || t === "BLUE") ? 2 : -1));
}

/*
 * How well an image's name fits a note: 2 the note's own name, 1 the name
 * with something added (Red_mlr_registered; not Red_mlr_1, another image), 0
 * not at all.
 */
function MLRGlowNameFits( name, note )
{
   let best = 0;
   for ( const id of note.ids )
      if ( name === id )
         best = 2;
      else if ( best === 0 && name.indexOf( id + "_" ) === 0 && !/^\d+(_|$)/.test( name.substring( id.length + 1 ) ) )
         best = 1;
   return best;
}

/*
 * The note of each colour of a colour image, or null where there is none:
 * { notes: [ R, G, B ], how: "names" (the image's history names the corrected
 * images), "filters" (the newest logs of the same object, of the same size and
 * filter) or "" }.
 *
 * combinations: MLRGlowCombinations(); notes: every note known; frame {
 * width, height, object }; before: the time the colour image was saved (ms
 * since 1970), or null: a later correction cannot be in it.
 */
function MLRGlowMatch( combinations, notes, frame, before )
{
   const early = notes.filter( n => !(before > 0) || n.at === null || n.at <= before );
   // an open image's own note first, then the newest log
   const Newest = list => list.slice().sort( ( a, b ) => ((b.by === "image") ? 1 : 0) - ((a.by === "image") ? 1 : 0) || (b.at || 0) - (a.at || 0) )[0] || null;
   for ( const c of (combinations || []) )
   {
      const found = c.channels.map( names =>
      {
         for ( const fit of [ 2, 1 ] )
         {
            // the longest name first: Red_mlr_1 before Red_mlr
            const list = early.filter( n => names.some( name => MLRGlowNameFits( name, n ) === fit ) );
            if ( list.length > 0 )
            {
               const longest = Math.max( ...list.map( n => Math.max( ...n.ids.map( id => id.length ) ) ) );
               return Newest( (fit === 2) ? list : list.filter( n => n.ids.some( id => id.length === longest ) ) );
            }
         }
         return null;
      } );
      if ( found.some( n => n !== null ) )
         return { notes: found, how: "names" };
   }
   const object = String( frame.object || "" ).trim().toUpperCase();
   if ( object.length > 0 )
   {
      const same = early.filter( n => n.width === frame.width && n.height === frame.height &&
                                      String( n.object || "" ).trim().toUpperCase() === object );
      const found = [ 0, 1, 2 ].map( c => Newest( same.filter( n => MLRGlowFilterChannel( n.filter ) === c ) ) );
      if ( found.filter( n => n !== null ).length >= 2 )
         return { notes: found, how: "filters" };
   }
   return { notes: [ null, null, null ], how: "" };
}

// ----------------------------------------------------------------------------
// The stars and where the ghosts' light was
// ----------------------------------------------------------------------------

/*
 * The stars of three notes on the colour image's frame (W x H), the one with
 * the largest ghost light first: [ { x, y, exact, disc, channels: [ { ghosts,
 * removed (some ghost's light was taken away) } or null (no note) ] } ]. A
 * note of another size and the same shape is scaled; of another shape, left
 * out.
 */
function MLRGlowStarsOf( notes, W, H )
{
   const out = [];
   notes.forEach( ( note, c ) =>
   {
      if ( note === null )
         return;
      const k = W/note.width;
      if ( Math.abs( (H/note.height)/k - 1 ) > MLR_GLOW_SAME_ASPECT )
         return;
      for ( const s of note.stars )
      {
         const x = (s.x + 0.5)*k - 0.5;
         const y = (s.y + 0.5)*k - 0.5;
         let q = out.find( t => Math.hypot( t.x - x, t.y - y ) < MLR_GLOW_SAME_STAR*Math.max( W, H ) );
         if ( q === undefined )
         {
            q = { x, y, exact: s.exact, disc: 0, channels: [ null, null, null ] };
            out.push( q );
         }
         else if ( s.exact && !q.exact )
            Object.assign( q, { x, y, exact: true } );
         q.disc = Math.max( q.disc, k*s.disc );
         q.channels[c] = { ghosts: s.ghosts.map( g => Object.assign( {}, g, { x: k*g.x, y: k*g.y, R: k*g.R } ) ),
                           removed: s.ghosts.some( g => g.removed ) };
      }
   } );
   const Light = q => Math.max( 0, ...q.channels.map( c => (c !== null) ? Math.max( 0, ...c.ghosts.map( g => g.light ) ) : 0 ) );
   return out.sort( ( a, b ) => Light( b ) - Light( a ) );
}

/*
 * Where the ghosts' light about a star was, over every colour: { clear (px
 * from the star: nearer than this no ghost has light, 0 when one has no
 * hole), outer (px: farther than this none has), ghosts (how many) }, or null
 * when no ghost is known. With the pattern's reflections alone, their size is
 * the ghost's (the same surface makes both).
 */
function MLRGlowRegion( star )
{
   let clear = Infinity;
   let outer = 0;
   let n = 0;
   for ( const c of star.channels )
      for ( const g of ((c !== null) ? c.ghosts : []) )
      {
         const d = Math.hypot( g.x, g.y );
         clear = Math.min( clear, Math.max( 0, g.hole*g.R - d ) );
         outer = Math.max( outer, g.R + d );
         ++n;
      }
   if ( n > 0 )
      return { clear, outer, ghosts: n };
   return (star.disc > 0) ? { clear: 0, outer: star.disc, ghosts: 0 } : null;
}

#endif   // __MLRGlowStars_js

// ----------------------------------------------------------------------------
// EOF MLRGlowStars.js - Released 2026-12-31
// ----------------------------------------------------------------------------
