// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRSurveys.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.43
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The public sky surveys whose pictures can tell nebula from reflections
 * (design section 7.55, D328), and the requests that get them for a field
 * (D334): pi/MLRSurveyFetch.js sends them, only at a detection that is to use
 * them (pi/MLRAutoSurveys.js). They go to the CDS's service
 * hips2fits (Strasbourg), which cuts a picture with its sky coordinates out of
 * a survey. The service's address and the surveys' names there may change one
 * day, so both can be set (the source).
 *
 *    source = { at, names }        // the address; { id: name } of the surveys
 *    source = MLRSurveySourceRead( text )      // of what Settings keep
 *    text   = MLRSurveySourceText( source )    // null: nothing was changed
 *    field  = { ra, dec, size }    // of the image's middle; its diagonal; deg
 *    list   = MLRSurveysFor( field, source )
 *    fault  = MLRPictureFault( answer )        // "": it is a picture
 *    name   = MLRPictureName( file )  // for the window of a picture opened from it
 *
 * Core code: ES2020, plain objects only; no PJSR.
 */

#ifndef __MLRSurveys_js
#define __MLRSurveys_js

#include "MLRMetadata.js"

/*
 * hips: the survey's name there; pixel: of its pixels (arcsec); from: the
 * southernmost declination it has (deg); first: used without being asked for;
 * red (D469): for a narrowband image of the red lines too, where the narrowband
 * pictures are.
 */
var MLR_SURVEYS = [
   { id: "halpha", title: "H-alpha, narrowband (NSNS)", hips: "simg.de/P/NSNS/DR0_2/halpha", pixel: 5, from: -15, first: true },
   { id: "oiii", title: "OIII, narrowband (NSNS)", hips: "simg.de/P/NSNS/DR0_2/oiii", pixel: 5, from: -15, first: true },
   { id: "sii", title: "SII, narrowband (NSNS)", hips: "simg.de/P/NSNS/DR0_2/sii", pixel: 5, from: -15, first: true },
   { id: "continuum", title: "Starlight without the lines (NSNS)", hips: "simg.de/P/NSNS/DR0_2/vc", pixel: 5, from: -15, first: true },
   { id: "red", title: "Red photographic plate (DSS2)", hips: "CDS/P/DSS2/red", pixel: 2, from: -90, first: false, red: true },
   { id: "blue", title: "Blue photographic plate (DSS2)", hips: "CDS/P/DSS2/blue", pixel: 2, from: -90, first: false },
   { id: "infrared", title: "Near infrared photographic plate (DSS2)", hips: "CDS/P/DSS2/NIR", pixel: 2, from: -90, first: false },
   { id: "dust", title: "Warm dust, 12 microns, from space (WISE)", hips: "CDS/P/allWISE/W3", pixel: 3, from: -90, first: false }
];

var MLR_SURVEYS_AT = "https://alasky.cds.unistra.fr/hips-image-services/hips2fits";

const MLR_SURVEY_RED = [ 600, 720 ];  // nm: the lines whose nebula the red plate shows
const MLR_SURVEY_MARGIN = 1.08;      // the picture's side, of the image's diagonal
const MLR_SURVEY_SIDE = [ 300, 2000 ]; // its pixels, at least and at most
const MLR_SURVEY_COARSE = 0.25;      // deg: fields from this size on are asked for to 0.01 deg, which the margin
                                     // holds, so that the next filter of the field asks for the same picture

/*
 * Why text cannot be the address of the service, or "".
 */
function MLRSurveyAddressFault( text )
{
   const t = String( text ).trim();
   if ( t.length === 0 )
      return "The address is empty.";
   if ( /[\s\x22<>\\^\x60{|}#]/.test( t ) || !/^[\x21-\x7e]+$/.test( t ) )
      return "The address holds a character that a web address cannot have.";
   const m = /^([a-z]+):\/\/([^\/?]+)/i.exec( t );
   if ( m === null )
      return "The address must begin with https://";
   if ( m[2].indexOf( "@" ) >= 0 )
      return "The address must not hold a user name or a password.";
   // (a service on the user's own computer needs no encryption)
   if ( m[1].toLowerCase() !== "https" && !(m[1].toLowerCase() === "http" && /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test( m[2] )) )
      return "The address must begin with https://";
   return "";
}

/*
 * Why text cannot be a survey's name there (or the web address of its data,
 * which the service takes too), or "".
 */
function MLRSurveyNameFault( text )
{
   const t = String( text ).trim();
   return (t.length === 0) ? "The name is empty." : ((t.length > 300 || !/^[\x21-\x7e]+$/.test( t )) ? "The name holds a character it cannot have." : "");
}

/*
 * The source as shipped, a new object.
 */
function MLRSurveySourceShipped()
{
   const names = {};
   for ( const s of MLR_SURVEYS )
      names[s.id] = s.hips;
   return { at: MLR_SURVEYS_AT, names };
}

/*
 * The source of a text of Settings (null: none). What it does not hold, or
 * holds wrongly, is as shipped.
 */
function MLRSurveySourceRead( text )
{
   const out = MLRSurveySourceShipped();
   let o = null;
   try
   {
      o = JSON.parse( text );
   }
   catch ( x )
   {
   }
   if ( o === null || typeof o !== "object" )
      return out;
   if ( typeof o.at === "string" && MLRSurveyAddressFault( o.at ) === "" )
      out.at = o.at.trim();
   if ( o.names !== null && typeof o.names === "object" )
      for ( const s of MLR_SURVEYS )
         if ( typeof o.names[s.id] === "string" && MLRSurveyNameFault( o.names[s.id] ) === "" )
            out.names[s.id] = o.names[s.id].trim();
   return out;
}

/*
 * The text to keep: only what differs from the shipped source, so that a
 * later version's new address reaches everybody who did not set their own.
 * null when nothing does.
 */
function MLRSurveySourceText( source )
{
   const o = {};
   if ( source.at.trim() !== MLR_SURVEYS_AT )
      o.at = source.at.trim();
   for ( const s of MLR_SURVEYS )
      if ( source.names[s.id].trim() !== s.hips )
         o.names = Object.assign( o.names || {}, { [s.id]: source.names[s.id].trim() } );
   return (Object.keys( o ).length > 0) ? JSON.stringify( o ) : null;
}

/*
 * D438: who receives the requests, for a sentence that starts with "The
 * request goes to".
 */
function MLRSurveyReceiver( source )
{
   const host = MLRSurveyHost( source );
   return (host === MLRSurveyHost( MLRSurveySourceShipped() )) ?
      "the CDS, the astronomical data centre in Strasbourg, France (" + host + ")" :
      host + ", the address set under Source... in the window Survey pictures";
}

/*
 * The computer a source's address names ("alasky.cds.unistra.fr").
 */
function MLRSurveyHost( source )
{
   const m = /^[a-z]+:\/\/([^\/?:]+)/i.exec( source.at );
   return (m !== null) ? m[1] : source.at;
}

/*
 * Eight hexadecimal digits of a text (FNV-1a).
 */
function MLRSurveyHash( text )
{
   let h = 0x811c9dc5;
   for ( let i = 0; i < text.length; ++i )
      h = Math.imul( h ^ text.charCodeAt( i ), 0x01000193 );
   return (h >>> 0).toString( 16 ).padStart( 8, "0" );
}

function MLRSurveyTitle( id )
{
   const s = MLR_SURVEYS.find( q => q.id === id );
   return (s !== undefined) ? s.title : "a survey picture";
}

/*
 * D469 (design 7.112): whether a survey is used without being asked for, for an
 * image of a filter ("" or undefined: not known) where the narrowband survey has
 * pictures: these, and the red plate for H-alpha, NII and SII (R93: with it
 * H-alpha reflections were found that were not without; the other images it
 * does not help).
 */
function MLRSurveyFirst( survey, filter )
{
   if ( survey.first || survey.red !== true )
      return survey.first;
   const f = MLRLookupFilter( filter || "", null );
   return f.kind === "narrowband" && f.lambdaNm > MLR_SURVEY_RED[0] && f.lambdaNm < MLR_SURVEY_RED[1];
}

/*
 * The surveys that have the field, each with its request: [ { id, title,
 * first (whether it is used without being asked for: MLRSurveyFirst(), or all
 * where the narrowband survey has nothing), url, file (the name its picture is
 * kept under, the same for the same request) } ]; [] without a field.
 */
function MLRSurveysFor( field, source, filter )
{
   if ( field === null || field === undefined || !(field.size > 0) || !(field.ra >= 0 && field.ra <= 360) || !(field.dec >= -90 && field.dec <= 90) )
      return [];
   const from = (source !== undefined && source !== null) ? source : MLRSurveySourceShipped();
   const have = MLR_SURVEYS.filter( s => field.dec - field.size/2 >= s.from );
   const some = have.some( s => s.first );
   const digits = (field.size >= MLR_SURVEY_COARSE) ? 2 : 4;
   const fov = Math.ceil( MLR_SURVEY_MARGIN*field.size*Math.pow( 10, digits ) - 1e-6 )/Math.pow( 10, digits );
   return have.map( s =>
   {
      const side = Math.round( Math.max( MLR_SURVEY_SIDE[0], Math.min( MLR_SURVEY_SIDE[1], fov*3600/s.pixel ) ) );
      const q = [ [ "hips", from.names[s.id] ], [ "ra", field.ra.toFixed( digits ) ], [ "dec", field.dec.toFixed( digits ) ], [ "fov", fov.toFixed( digits ) ],
                  [ "width", side ], [ "height", side ], [ "projection", "TAN" ], [ "format", "fits" ] ]
                .map( v => v[0] + "=" + encodeURIComponent( String( v[1] ) ) ).join( "&" );
      return { id: s.id, title: s.title, first: !some || MLRSurveyFirst( s, filter ), url: from.at + ((from.at.indexOf( "?" ) >= 0) ? "&" : "?") + q,
               file: "survey_" + s.id + "_" + MLRSurveyHash( q ) + ".fits" };
   } );
}

/*
 * Why what came is not a picture, in words for the user, or "". answer:
 * { code (the server's, 0: none), bytes, head (its first characters, a few
 * hundred), error (PixInsight's words for a failed transfer), silent (the
 * seconds after which the tool stopped waiting, or 0) }.
 */
function MLRPictureFault( answer )
{
   const a = Object.assign( { code: 0, bytes: 0, head: "", error: "", silent: 0 }, answer );
   if ( a.silent > 0 )
      return "nothing came for " + a.silent + " seconds. Try again later.";
   if ( a.error.length > 0 )
   {
      if ( /resolve host/i.test( a.error ) )
         return "its address was not found. Either this computer is not connected to the internet, or the address has changed (Source...).";
      if ( /connect|timed? ?out/i.test( a.error ) )
         return "the server does not answer. Try again later; if it stays so, its address may have changed (Source...).";
      if ( /missing|closed|reset|recv|partial/i.test( a.error ) )
         return "the connection was lost. Try again.";
      return "the transfer failed: " + a.error.replace( /^NetworkTransfer::\w+\(\): */, "" ).replace( /: https?:.*$/, "" ).slice( 0, 160 ) + ".";
   }
   if ( a.code >= 300 && a.code < 400 )
      return "the server says that the service has moved (" + a.code + "). Set its new address in Source...";
   if ( a.code === 429 || a.code >= 500 )
      return "the server cannot do it now (" + a.code + "). Try again later.";
   if ( a.code >= 400 )
   {
      // what the service says of itself: { "title": ..., "description": ... }
      const m = /\x22description\x22\s*:\s*\x22((?:[^\x22\\]|\\.)*)\x22/.exec( a.head );
      const said = (m !== null) ? m[1].replace( /\\(.)/g, "$1" ).replace( /[^\x20-\x7e]+/g, " " ).slice( 0, 160 ) : "";
      return (said.length > 0) ? "the server says: " + said + ". The survey's name may have changed (Source...)." :
                                 "there is no such service at this address (" + a.code + "). It may have moved (Source...).";
   }
   if ( a.head.indexOf( "SIMPLE  =" ) !== 0 )
      return "the server sent something that is not a FITS picture. The address may be wrong (Source...).";
   if ( a.bytes <= 2880 || a.bytes%2880 !== 0 )
      return "the picture arrived incomplete. Try again.";
   return "";
}

/*
 * The pictures to delete when new ones were kept: of list ([ { name, size,
 * time } ]), those with a kept picture's name beyond keepBytes together, the
 * oldest first; never one of names (in use now), and never another file.
 */
function MLRPicturesPrune( list, names, keepBytes )
{
   const files = list.filter( f => /^survey_[a-z]+_[0-9a-f]{8}\.fits$/.test( f.name ) && names.indexOf( f.name ) < 0 ).sort( ( a, b ) => b.time - a.time );
   let bytes = 0;
   for ( const f of list )
      if ( names.indexOf( f.name ) >= 0 )
         bytes += f.size;
   const out = [];
   for ( const f of files )
   {
      bytes += f.size;
      if ( bytes > keepBytes )
         out.push( f.name );
   }
   return out.reverse();
}

/*
 * A name for the image opened from a file (its name without folder and
 * extension): "survey_halpha" for a picture kept by this tool and for what
 * the service sends to a browser ("cutout-" and the survey's name), else the
 * file's own, as an identifier may be.
 */
function MLRPictureName( file )
{
   const kept = /^(survey_[a-z]+)_[0-9a-f]{8}$/.exec( file );
   if ( kept !== null )
      return kept[1];
   for ( const s of MLR_SURVEYS )
      if ( file.indexOf( s.hips.split( "/" ).join( "_" ) ) >= 0 )
         return "survey_" + s.id;
   const name = file.replace( /[^A-Za-z0-9]+/g, "_" ).replace( /^_+|_+$/g, "" );
   return (name.length > 0) ? (/^[0-9]/.test( name ) ? "_" + name : name) : "picture";
}

#endif   // __MLRSurveys_js

// ----------------------------------------------------------------------------
// EOF MLRSurveys.js - Released 2027-01-01
// ----------------------------------------------------------------------------
