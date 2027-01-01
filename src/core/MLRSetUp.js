// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRSetUp.js - Released 2026-12-31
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
 * The set-up of the last session (D365; design 7.74): what step 1 of the
 * dialog was set to, kept on this computer and brought back when the script
 * is started again.
 *
 *    MLRSetUpRead( text ), MLRSetUpText( record )
 *    MLRSetUpSameImage( a, b )          whether two sessions had one image
 *    MLROthersReview( own, entry )      why a remembered image of another
 *                                       filter does not serve this one, by
 *                                       what is known before it is opened
 *    MLROthersFieldFault( a, b )        the same, by what two headers say of
 *                                       the place on the sky
 *    MLRSetUpOthers( ... )              what is remembered for the next time
 *
 * The record: { v, image: { file, width, height, channels }, name (the
 * telescope's, as MLRTelescopeSettingsName() gives it, or null), telescope,
 * exclude (parameter texts or null), log (the stacking log's path or null),
 * others: [ entry ], hand (D469: the pictures were chosen by hand, for this
 * image), pictures (the ids of the surveys chosen then, or null), adjusted
 * (true: Last/Session has this session's adjustments) }. An entry: { file, id,
 * filter, elsewhere (taken by another telescope), off (remembered, but not in
 * use for that image) }; file "" for an image that was never saved.
 *
 * It holds paths and names of files: it stays in PixInsight's settings, and
 * neither an icon, the image's history nor the run log gets any of it.
 */

#ifndef __MLRSetUp_js
#define __MLRSetUp_js

#include "MLRMetadata.js"
#include "MLRSky.js"

#define MLR_SETUP_VERSION      1
#define MLR_SETUP_OTHERS_MAX   40      // images of other filters remembered
#define MLR_SETUP_FIELD_DEG    0.25    // two images farther apart than this do not show the same field

/*
 * A path to compare: forward slashes, lower case.
 */
function MLRSetUpPath( path )
{
   return String( path || "" ).replace( /\\/g, "/" ).toLowerCase();
}

function MLRSetUpSameFile( a, b )
{
   return MLRSetUpPath( a ) !== "" && MLRSetUpPath( a ) === MLRSetUpPath( b );
}

function MLRSetUpEntryClean( e )
{
   if ( e === null || typeof e !== "object" || typeof e.file !== "string" || typeof e.id !== "string" || (e.file === "" && e.id === "") )
      return null;
   return { file: e.file, id: e.id, filter: (typeof e.filter === "string") ? e.filter : "", elsewhere: e.elsewhere === true, off: e.off === true };
}

/*
 * The record of an object of any shape, or null when it is not one.
 */
function MLRSetUpClean( o )
{
   if ( o === null || typeof o !== "object" || Array.isArray( o ) || o.v !== MLR_SETUP_VERSION )
      return null;
   const Text = v => (typeof v === "string" && v.length > 0) ? v : null;
   const im = (o.image !== null && typeof o.image === "object") ? o.image : {};
   const Size = v => (typeof v === "number" && v > 0 && Math.floor( v ) === v) ? v : 0;
   return { v: MLR_SETUP_VERSION,
            image: { file: Text( im.file ) || "", width: Size( im.width ), height: Size( im.height ), channels: Size( im.channels ) },
            name: Text( o.name ), telescope: Text( o.telescope ), exclude: Text( o.exclude ), log: Text( o.log ),
            others: (Array.isArray( o.others ) ? o.others : []).map( MLRSetUpEntryClean ).filter( e => e !== null ).slice( 0, MLR_SETUP_OTHERS_MAX ),
            hand: o.hand === true, pictures: Array.isArray( o.pictures ) ? o.pictures.filter( id => typeof id === "string" && /^[a-z]+$/.test( id ) ) : null,
            adjusted: o.adjusted === true };
}

/*
 * The record kept in a text, or null. Never throws.
 */
function MLRSetUpRead( text )
{
   if ( typeof text !== "string" || text.length === 0 )
      return null;
   try
   {
      return MLRSetUpClean( JSON.parse( text ) );
   }
   catch ( x )
   {
      return null;
   }
}

function MLRSetUpText( record )
{
   return JSON.stringify( MLRSetUpClean( Object.assign( { v: MLR_SETUP_VERSION }, record ) ) );
}

/*
 * Whether two records' images are one: the same file, of the same size.
 */
function MLRSetUpSameImage( a, b )
{
   return MLRSetUpSameFile( a.file, b.file ) && a.width === b.width && a.height === b.height && a.channels === b.channels;
}

/*
 * own: { file, filter, same (true: the image is the last session's, whose
 * images were ticked for it) }. Returns { kind: "" (it may serve), "self" or
 * "close", reason }. Too near in colour is MLRSkyTooClose()'s rule, as in the
 * window where they are ticked; there it can be ticked all the same, and what
 * was ticked for this very image stays.
 */
function MLROthersReview( own, entry )
{
   if ( MLRSetUpSameFile( own.file, entry.file ) )
      return { kind: "self", reason: "it is this image" };
   if ( own.same !== true && !entry.elsewhere && MLRSkyTooClose( own.filter, entry.filter ) )
      return { kind: "close", reason: "its colour is too near this image's own" };
   return { kind: "", reason: "" };
}

/*
 * a, b: { ra, dec (degrees, NaN: not said), object (the target's name, "":
 * not said), folder }. "" when they show the same field as far as their
 * headers tell, else why not: by the position, else by the target, else only
 * two images of one folder are taken to belong together.
 */
function MLROthersFieldFault( a, b )
{
   if ( isFinite( a.ra ) && isFinite( a.dec ) && isFinite( b.ra ) && isFinite( b.dec ) )
   {
      const r = Math.PI/180;
      let d = Math.abs( a.ra - b.ra ) % 360;
      d = Math.min( d, 360 - d );
      return (Math.hypot( d*Math.cos( (a.dec + b.dec)/2*r ), a.dec - b.dec ) <= MLR_SETUP_FIELD_DEG) ? "" : "it shows another part of the sky";
   }
   const Name = t => String( t || "" ).toLowerCase().replace( /[^a-z0-9]/g, "" );
   if ( Name( a.object ) !== "" && Name( b.object ) !== "" )
      return (Name( a.object ) === Name( b.object )) ? "" : "it is of another target";
   return MLRSetUpSameFile( a.folder, b.folder ) ? "" : "nothing in it says that it shows this field";
}

/*
 * The images of other filters to remember. before: those remembered until
 * now; chosen: the entries in use at the end of the session; left: those that
 * the review left out only because they are this image, or too near its
 * colour (the next image may be another); own: this image's entry, or null.
 * With none in use what was remembered stays (D469: as not in use), unless the
 * user forgot them.
 */
function MLRSetUpOthers( before, chosen, left, own, forgotten )
{
   if ( forgotten )
      return [];
   const Off = e => Object.assign( {}, e, { off: true } );
   if ( chosen.length === 0 )
      return before.map( Off );
   const out = [];
   for ( const e of chosen.concat( left.map( Off ), (own !== null) ? [ Off( own ) ] : [] ) )
      if ( !out.some( q => (e.file !== "") ? MLRSetUpSameFile( q.file, e.file ) : (q.file === "" && q.id === e.id) ) )
         out.push( e );
   return out.slice( 0, MLR_SETUP_OTHERS_MAX );
}

#endif   // __MLRSetUp_js

// ----------------------------------------------------------------------------
// EOF MLRSetUp.js - Released 2026-12-31
// ----------------------------------------------------------------------------
