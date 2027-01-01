// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRStore.js - Released 2027-01-01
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
 * What the tool keeps (milestone M12; design 7.38, D259, D263, D264): the
 * texts of the process icon parameters, of the dialog's look and of the
 * last session. Pure: no PJSR, no clock; pi/MLRPersistence.js reads and
 * writes them.
 *
 *    MLRParamEncode( text )        JSON as an icon parameter (D259)
 *    MLRParamDecode( text )        back to JSON; an older icon's as it is
 *    MLRAsciiJSON( text )          JSON with its non-ASCII as u-escapes
 *    MLRDialogStateDefaults()      the dialog's look as it opens today
 *    MLRDialogStateRead( text )    a full state from any text
 *    MLRDialogStateText( state )   its text
 *    MLRLastSessionRead( text )    the last session, or null
 *    MLRLastSessionText( record )  its text
 *
 * Why the parameter text (R45, run in PixInsight 1.9.6): executing a Script
 * icon passes each parameter through a command line whose double quotes are
 * not escaped. A lone double quote or a line break stops the icon, and JSON's
 * own double quotes close and reopen the command line's, so a space inside a
 * JSON string stops it too. The encoded text holds no double quote, no line
 * break and no backslash but those of u-escapes, so the whole value sits
 * inside the command line's one pair of quotes.
 */

#ifndef __MLRStore_js
#define __MLRStore_js

#include "MLRContrast.js"
#include "MLRDisplay.js"
#include "MLRMask.js"

/*
 * The escapes of JSON other than the u-escape, as the code they stand for.
 */
var MLR_STORE_ESCAPES = { "\"": 0x22, "\\": 0x5c, "/": 0x2f, b: 0x08, f: 0x0c, n: 0x0a, r: 0x0d, t: 0x09 };

/*
 * A UTF-16 code unit as a JSON u-escape (four lower-case hex digits).
 */
function MLRStoreUnicodeEscape( code )
{
   return "\\u" + ("000" + code.toString( 16 )).slice( -4 );
}

// ----------------------------------------------------------------------------
// Parameter text (D259)
// ----------------------------------------------------------------------------

/*
 * JSON text as an icon parameter: a double quote that opens or closes a
 * JSON string becomes an apostrophe; inside a string, an escape other than
 * a u-escape becomes the u-escape of the character it stands for, and an
 * apostrophe, a backslash and every character outside printable ASCII
 * become their u-escapes. Whitespace outside strings is dropped (JSON
 * ignores it). text must be JSON as JSON.stringify() writes it; anything
 * that is not a string is returned as it is.
 */
function MLRParamEncode( text )
{
   if ( typeof text !== "string" )
      return text;
   const out = [];
   let inString = false;
   for ( let i = 0; i < text.length; ++i )
   {
      const ch = text.charAt( i );
      const code = text.charCodeAt( i );
      if ( !inString )
      {
         if ( ch === "\"" )
         {
            inString = true;
            out.push( "'" );
         }
         else if ( ch !== " " && ch !== "\t" && ch !== "\n" && ch !== "\r" )
            out.push( ch );
         continue;
      }
      if ( ch === "\"" )
      {
         inString = false;
         out.push( "'" );
      }
      else if ( ch === "\\" )
      {
         const next = text.charAt( i + 1 );
         if ( next === "u" )
         {
            out.push( text.substr( i, 6 ) );
            i += 5;
         }
         else
         {
            const c = MLR_STORE_ESCAPES[next];
            out.push( MLRStoreUnicodeEscape( (c !== undefined) ? c : next.charCodeAt( 0 ) ) );
            ++i;
         }
      }
      else if ( ch === "'" || code < 0x20 || code > 0x7e )
         out.push( MLRStoreUnicodeEscape( code ) );
      else
         out.push( ch );
   }
   return out.join( "" );
}

/*
 * The JSON text of a parameter: a text with a double quote in it is an
 * older icon's (plain JSON, before M12) and is returned as it is; any other
 * has each apostrophe turned back into a double quote. JSON.parse() then
 * reads either. Anything that is not a string is returned as it is.
 */
function MLRParamDecode( text )
{
   if ( typeof text !== "string" || text.indexOf( "\"" ) >= 0 )
      return text;
   return text.replace( /'/g, "\"" );
}

// ----------------------------------------------------------------------------
// Settings text (D264)
// ----------------------------------------------------------------------------

/*
 * JSON text whose every character outside ASCII (and DEL) is written as its
 * u-escape: Settings' 8-bit string type keeps it, within a session and
 * across a restart (R45, run). A JSON text stays the same JSON: such a
 * character can only stand inside a string, where its u-escape means the
 * same. The control characters of valid JSON (whitespace outside strings)
 * are ASCII and stay as they are.
 */
function MLRAsciiJSON( text )
{
   if ( typeof text !== "string" )
      return text;
   const out = [];
   let start = 0;
   for ( let i = 0; i < text.length; ++i )
   {
      const code = text.charCodeAt( i );
      if ( code > 0x7e )
      {
         out.push( text.substring( start, i ), MLRStoreUnicodeEscape( code ) );
         start = i + 1;
      }
   }
   out.push( text.substring( start ) );
   return out.join( "" );
}

// ----------------------------------------------------------------------------
// The dialog's look (D263: Settings key Dialog/State)
// ----------------------------------------------------------------------------

#define MLR_DIALOG_STATE_VERSION  1

/*
 * The folds whose state is kept: the exclusive folds of the panel when open,
 * its first two steps when closed (D358), the stretch row's Fine settings and
 * the status line's Details (D350).
 */
var MLR_DIALOG_STATE_FOLDS = [ "vanes", "reflections", "floor", "adjust", "geometry", "setupClosed", "detectClosed", "fine", "details" ];

/*
 * The least and the largest window size kept, in pixels; the dialog uses a
 * size only when it fits the screen.
 */
#define MLR_DIALOG_STATE_SIZE_MIN   200
#define MLR_DIALOG_STATE_SIZE_MAX   16384

// D369 (design 7.76; the owner, 2026-12-27): Ghost correction at the first
// start, and after Reset to defaults
var MLR_GHOSTS_DEFAULT = false;

/*
 * The dialog's look as it opens today (before M12): the stretch at Auto,
 * unlinked; outlines and markers on, the outlines at 50 %; a new image, no
 * mask (its first mode), no grid; the first two steps open, every other fold closed; Keep open after Apply
 * off; the size the dialog chooses (null). D303, D304: the contrast off at
 * its default strength, no star removal tool chosen (Starless itself is not
 * kept: it runs that tool). D369: Ghost correction off. D452 (the owner,
 * 2026-12-31): the search starts when the script opens.
 */
function MLRDialogStateDefaults()
{
   return {
      v: MLR_DIALOG_STATE_VERSION,
      stretch: { preset: "Auto", linked: false },
      aids: { contrast: false, strength: MLR_CONTRAST_STRENGTH, starTool: "" },
      overlay: { outlines: true, opacity: 0.5, markers: true },
      output: { inPlace: false, solution: true, mask: false, maskMode: MLR_MASK_MODES[0], grid: false },
      ghosts: MLR_GHOSTS_DEFAULT,
      detectAtStart: true,
      folds: {},
      keepOpen: false,
      size: null
   };
}

/*
 * A full state from an object of any shape: each field that is missing, of
 * another type or outside its control's range is its default. An unknown
 * version gives the defaults whole.
 */
function MLRDialogStateClean( o )
{
   const d = MLRDialogStateDefaults();
   if ( o === null || typeof o !== "object" || Array.isArray( o ) || o.v !== MLR_DIALOG_STATE_VERSION )
      return d;
   const Obj = v => (v !== null && typeof v === "object" && !Array.isArray( v )) ? v : {};
   const Bool = ( v, def ) => (typeof v === "boolean") ? v : def;
   const stretch = Obj( o.stretch );
   if ( typeof stretch.preset === "string" && MLR_DISPLAY_PRESETS.some( p => p.name === stretch.preset ) )
      d.stretch.preset = stretch.preset;
   d.stretch.linked = Bool( stretch.linked, d.stretch.linked );
   const aids = Obj( o.aids );
   d.aids.contrast = Bool( aids.contrast, d.aids.contrast );
   if ( typeof aids.strength === "number" && aids.strength >= 0 && aids.strength <= 100 )
      d.aids.strength = Math.round( aids.strength );
   if ( typeof aids.starTool === "string" && aids.starTool.length <= 64 )
      d.aids.starTool = aids.starTool;
   const overlay = Obj( o.overlay );
   d.overlay.outlines = Bool( overlay.outlines, d.overlay.outlines );
   if ( typeof overlay.opacity === "number" && overlay.opacity >= 0 && overlay.opacity <= 1 )
      d.overlay.opacity = Math.round( 100*overlay.opacity )/100;
   d.overlay.markers = Bool( overlay.markers, d.overlay.markers );
   const output = Obj( o.output );
   d.output.inPlace = Bool( output.inPlace, d.output.inPlace );
   d.output.solution = Bool( output.solution, d.output.solution );
   d.output.mask = Bool( output.mask, d.output.mask );
   if ( typeof output.maskMode === "string" && MLR_MASK_MODES.indexOf( output.maskMode ) >= 0 )
      d.output.maskMode = output.maskMode;
   d.output.grid = Bool( output.grid, d.output.grid );
   d.ghosts = Bool( o.ghosts, d.ghosts );
   d.detectAtStart = Bool( o.detectAtStart, d.detectAtStart );
   const folds = Obj( o.folds );
   for ( const name of MLR_DIALOG_STATE_FOLDS )
      if ( folds[name] === true )
         d.folds[name] = true;
   d.keepOpen = Bool( o.keepOpen, d.keepOpen );
   if ( Array.isArray( o.size ) && o.size.length === 2 &&
        o.size.every( v => typeof v === "number" && Math.floor( v ) === v &&
                           v >= MLR_DIALOG_STATE_SIZE_MIN && v <= MLR_DIALOG_STATE_SIZE_MAX ) )
      d.size = [ o.size[0], o.size[1] ];
   return d;
}

/*
 * The state kept in a text (Settings' Dialog/State), always a full one: a
 * text that is missing or does not parse gives the defaults. Never throws.
 */
function MLRDialogStateRead( text )
{
   if ( typeof text !== "string" || text.length === 0 )
      return MLRDialogStateDefaults();
   let o = null;
   try
   {
      o = JSON.parse( text );
   }
   catch ( x )
   {
      return MLRDialogStateDefaults();
   }
   return MLRDialogStateClean( o );
}

/*
 * The text of a state (its fields cleaned as when read).
 */
function MLRDialogStateText( state )
{
   return JSON.stringify( MLRDialogStateClean( state ) );
}

// ----------------------------------------------------------------------------
// The last session (D263: Settings key Last/Session)
// ----------------------------------------------------------------------------

#define MLR_LAST_SESSION_VERSION  1

/*
 * The parameter texts a session keeps, as MLRParamEncode() writes them
 * (null where the session has none).
 */
var MLR_LAST_SESSION_PARAMS = [ "adjust", "sources", "telescope", "stacking", "exclude", "others", "edges" ];

/*
 * True when a parameter text decodes to JSON that parses to an object.
 */
function MLRStoreParamParses( text )
{
   try
   {
      const o = JSON.parse( MLRParamDecode( text ) );
      return o !== null && typeof o === "object";
   }
   catch ( x )
   {
      return false;
   }
}

/*
 * The record of a last session, cleaned: { v, version, time, applied,
 * image: { id, width, height, channels }, adjust, sources, telescope,
 * stacking, exclude, others, edges } (as parameter texts, adjust required, the
 * rest a text or null), or null when it is damaged: a missing or
 * misshapen field, or a parameter text that does not parse.
 */
function MLRLastSessionClean( o )
{
   if ( o === null || typeof o !== "object" || Array.isArray( o ) || o.v !== MLR_LAST_SESSION_VERSION )
      return null;
   if ( typeof o.version !== "string" || typeof o.time !== "string" || typeof o.applied !== "boolean" )
      return null;
   const im = o.image;
   if ( im === null || typeof im !== "object" || typeof im.id !== "string" || im.id.length === 0 )
      return null;
   for ( const k of [ "width", "height", "channels" ] )
      if ( typeof im[k] !== "number" || Math.floor( im[k] ) !== im[k] || im[k] < 1 )
         return null;
   const r = { v: MLR_LAST_SESSION_VERSION, version: o.version, time: o.time, applied: o.applied,
               image: { id: im.id, width: im.width, height: im.height, channels: im.channels } };
   for ( const k of MLR_LAST_SESSION_PARAMS )
   {
      const t = o[k];
      if ( t === undefined || t === null )
      {
         if ( k === "adjust" )
            return null;
         r[k] = null;
      }
      else if ( typeof t !== "string" || !MLRStoreParamParses( t ) )
         return null;
      else
         r[k] = t;
   }
   return r;
}

/*
 * The last session kept in a text, or null ("none") when there is none or
 * it is damaged. Never throws.
 */
function MLRLastSessionRead( text )
{
   if ( typeof text !== "string" || text.length === 0 )
      return null;
   try
   {
      return MLRLastSessionClean( JSON.parse( text ) );
   }
   catch ( x )
   {
      return null;
   }
}

/*
 * The text of a last session, or null when the record is not a valid one.
 */
function MLRLastSessionText( record )
{
   const r = MLRLastSessionClean( record );
   return (r !== null) ? JSON.stringify( r ) : null;
}

/*
 * D323 (design 7.52): the list of MLRPersistenceMeasured() from its text; what is
 * not a telescope's measurement is left out.
 */
function MLRMeasuredRead( text )
{
   let list = null;
   try
   {
      list = JSON.parse( text );
   }
   catch ( x )
   {
   }
   if ( !Array.isArray( list ) )
      return [];
   const Number01 = v => typeof v === "number" && v > 0 && v < 1;
   const Finite = v => typeof v === "number" && v - v === 0;
   return list.filter( q =>
   {
      if ( q === null || typeof q !== "object" || typeof q.id !== "string" || q.telescope === null || typeof q.telescope !== "object" )
         return false;
      const t = q.telescope;
      return Number01( t.hole ) && Finite( t.sigma ) && Finite( t.x ) && Finite( t.y ) && Array.isArray( t.ghosts ) && t.ghosts.every( v => Finite( v ) && v > 0 ) &&
             t.star !== null && typeof t.star === "object" && Finite( t.star.x ) && Finite( t.star.y ) &&
             (t.vanes === null || (typeof t.vanes === "object" && Array.isArray( t.vanes.angles ) && t.vanes.angles.every( Finite ) && Finite( t.vanes.width ) && Finite( t.vanes.depth )));
   } );
}

/*
 * What stands for an image in that list: a number from its name, never the name
 * (nothing of the user's file names is kept).
 */
function MLRMeasuredId( name )
{
   let h = 5381;
   for ( let k = 0; k < name.length; ++k )
      h = (h*33 + name.charCodeAt( k )) % 4294967296;
   return h.toString( 16 );
}

/*
 * The one of them that helps the image id: another image's, the best measured
 * hole of all, with the sizes around the star of them all (a reflection too
 * faint in one filter may be clear in another); null when there is none.
 */
function MLRMeasuredFor( list, id )
{
   const others = list.filter( q => q.id !== id );
   if ( others.length === 0 )
      return null;
   const best = others.reduce( ( a, b ) => (b.telescope.sigma < a.telescope.sigma) ? b : a );
   const ghosts = best.telescope.ghosts.slice();
   for ( const q of others )
      for ( const v of q.telescope.ghosts )
         if ( !ghosts.some( g => Math.abs( v/g - 1 ) < 0.03 ) )
            ghosts.push( v );
   return Object.assign( {}, best, { telescope: Object.assign( {}, best.telescope, { ghosts } ) } );
}

#endif   // __MLRStore_js

// ----------------------------------------------------------------------------
// EOF MLRStore.js - Released 2027-01-01
// ----------------------------------------------------------------------------
