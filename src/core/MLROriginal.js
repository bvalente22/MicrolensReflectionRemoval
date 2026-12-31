// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLROriginal.js - Released 2026-12-31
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
 * An image that this tool has corrected already, and which other image it was
 * made from (D394; design 7.86).
 *
 *    MLRCorrectedSomething( sources )     whether a source report (the property
 *                                         MLR:Sources) had anything removed
 *    MLROriginalOf( corrected, list )     the entry of list that corrected was
 *                                         made from, or null
 *
 * Both sides are described by the same record: { id (the window's, or the
 * file's name without its extension), file (a path, or ""), width, height,
 * channels, keywords: [ { name, value } ], corrected (it has the property
 * MLR:Version itself), steps (of its history, 0 when not known), time (the
 * file's, 0 when not known) }.
 *
 * The corrected image keeps the FITS keywords of the original, so the header
 * tells the original from the other masters of the night. The names alone do
 * not: WBPP calls every master "integration" inside its file, and PixInsight
 * names the window MasterLight_OIII.
 */

#ifndef __MLROriginal_js
#define __MLROriginal_js

#include "MLRMetadata.js"

#define MLR_ORIGINAL_KEYWORDS_MIN  8      // with fewer to compare, the name has to say it
#define MLR_ORIGINAL_AGREE_MIN     0.9    // originals of real masters: 0.97 to 1; other masters of the same night: 0.61 at most

/*
 * True when the report names a pattern that was taken off: a lattice accepted
 * in a channel or removed on the user's word, or a ghost disc.
 */
function MLRCorrectedSomething( sources )
{
   return Array.isArray( sources ) && sources.some( s => s !== null && typeof s === "object" &&
      ((Array.isArray( s.lattices ) && s.lattices.some( L => L.forced === true || L.marked === true ||
         (Array.isArray( L.channelsAccepted ) && L.channelsAccepted.length > 0) ||
         (Array.isArray( L.channelsForced ) && L.channelsForced.length > 0) )) ||
       (Array.isArray( s.ghost ) && s.ghost.some( g => g.accepted === true || g.forced === true ))) );
}

/*
 * A keyword's value to compare: without quotes and blanks, a number as the
 * number (a file writes 1.0 where a window has 1).
 */
function MLROriginalValue( value )
{
   const t = MLRKeywordText( value ) || "";
   return (t.length > 0 && isFinite( Number( t ) )) ? String( Number( Number( t ).toPrecision( 10 ) ) ) : t;
}

function MLROriginalHeader( keywords )
{
   const out = {};
   for ( const k of (keywords || []) )
   {
      const name = String( k.name ).trim().toUpperCase();
      if ( name.length > 0 && name !== "HISTORY" && name !== "COMMENT" && !(name in out) )
         out[name] = MLROriginalValue( k.value );
   }
   return out;
}

/*
 * The share of the keywords of a that b has with the same value, or NaN when
 * a has too few to tell.
 */
function MLROriginalAgreement( a, b )
{
   const A = MLROriginalHeader( a );
   const B = MLROriginalHeader( b );
   const names = Object.keys( A );
   return (names.length < MLR_ORIGINAL_KEYWORDS_MIN) ? NaN : names.filter( n => B[n] === A[n] ).length/names.length;
}

/*
 * The names of an image without what the tool adds ("_mlr", "_mlr1"), lower
 * case: its window's and its file's.
 */
function MLROriginalNames( q )
{
   const file = String( q.file || "" ).replace( /^.*[\\/]/, "" ).replace( /\.[^.]*$/, "" );
   return [ String( q.id || "" ), file ].map( n => n.toLowerCase().replace( /_mlr[0-9]*$/, "" ) )
                                         .filter( ( n, i, all ) => n.length > 0 && all.indexOf( n ) === i );
}

function MLROriginalSameName( a, b )
{
   const names = MLROriginalNames( b );
   return MLROriginalNames( a ).some( n => names.indexOf( n ) >= 0 );
}

/*
 * Several can agree (a copy, or one whose stars were taken out later): then
 * the one of the same name, else the one with the shortest history, else the
 * oldest file.
 */
function MLROriginalOf( corrected, list )
{
   const fits = [];
   for ( const q of list )
   {
      if ( q.corrected === true || q.width !== corrected.width || q.height !== corrected.height || q.channels !== corrected.channels )
         continue;
      const agree = MLROriginalAgreement( corrected.keywords, q.keywords );
      const named = MLROriginalSameName( corrected, q );
      if ( isNaN( agree ) ? named : agree >= MLR_ORIGINAL_AGREE_MIN )
         fits.push( { q, agree: isNaN( agree ) ? 0 : agree, named: named ? 1 : 0, steps: q.steps || 0, time: q.time || 0 } );
   }
   fits.sort( ( a, b ) => (b.named - a.named) || (b.agree - a.agree) || (a.steps - b.steps) || (a.time - b.time) );
   return (fits.length > 0) ? fits[0].q : null;
}

#endif   // __MLROriginal_js

// ----------------------------------------------------------------------------
// EOF MLROriginal.js - Released 2026-12-31
// ----------------------------------------------------------------------------
