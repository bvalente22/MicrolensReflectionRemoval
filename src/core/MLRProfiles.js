// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRProfiles.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.46
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Telescope profiles kept by the user (milestone M11b; design 7.23,
 * "Profiles", D75 to D78). Pure: no Settings and no files here
 * (pi/MLRProfileStore.js keeps them).
 *
 *    MLRProfileStore { version: 1, cameras: [ MLRCameraProfile ],
 *                      trains: [ MLROpticalTrain ] }
 *
 * - The store holds only what the user saved: a stored profile with the id
 *   of a shipped one stands in for it (MLRProfilesMerge()).
 * - A fit gets into a train only by Save to profile:
 *   MLRProfileResultFromFit() makes the record of design 7.23 ("What a saved
 *   result is"), MLRTrainSaveResult() puts it under the train's key of the
 *   filter and binning. No date, no image name and nothing of the header go
 *   into it.
 * - The shared form (export and import) is written from lists of allowed
 *   fields (D78): MLRProfileStoreToShared(), MLRProfileStoreFromShared().
 */

#ifndef __MLRProfiles_js
#define __MLRProfiles_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"
#include "MLRMetadata.js"
#include "MLRAdjust.js"
#include "MLRFieldMap.js"

#define MLR_PROFILE_STORE_VERSION   1
#define MLR_PROFILE_ID_MAX          40      // an id: lower-case letters, digits and hyphens
#define MLR_PROFILE_MAX_LATTICES    2       // a saved result: at most two lattices ...
#define MLR_PROFILE_MAX_GHOSTS      3       // ... and three ghosts
#define MLR_PROFILE_WEAK_Z          5       // D50: a forced pattern under 5 sigma ...
#define MLR_PROFILE_WEAK_RATIO      3       // ... or with a turned pattern within 3 times is weak
#define MLR_PROFILE_SAME_PLACE_PX   2       // a field-map measurement within 2 px replaces the earlier one

var MLR_PROFILE_FORMAT = "MicrolensReflectionRemoval profiles";

// D78: the fields written to a shared file, and nothing else (M11r, D237: a
// train's vanes, when it has the field)
var MLR_PROFILE_CAMERA_FIELDS = [ "version", "id", "name", "match", "sensor", "pitchUm", "cfa", "coverGlass", "window",
                                  "provenance" ];
var MLR_PROFILE_TRAIN_FIELDS = [ "version", "id", "name", "cameraId", "apertureMm", "focalLengthMm", "obstruction", "vanes",
                                 "spiderAnglesDeg", "filters", "results", "fieldMap", "provenance" ];
var MLR_PROFILE_LATTICE_FIELDS = [ "surface", "K", "s", "sFixed", "discRadius", "epsilon", "kappa", "edgeWidth", "vanesDeg",
                                   "sumZ" ];
var MLR_PROFILE_OFFSET_FIELDS = [ "x", "y", "K", "sigma", "pierSide", "tiltShare" ];
var MLR_PROFILE_GHOST_FIELDS = [ "radius", "epsilon", "edgeWidth", "offset" ];
var MLR_PROFILE_MEASUREMENT_FIELDS = [ "x", "y", "q", "delta", "sigma", "K", "filter", "pierSide" ];

/*
 * D471 (the owner, 2027-01-01; design 7.114): a telescope's type, as it is
 * kept: a refractor is one without an obstruction.
 */
function MLRTrainType( train )
{
   return (train.obstruction > 0) ? "reflector" : "refractor";
}

// ----------------------------------------------------------------------------
// The store
// ----------------------------------------------------------------------------

/*
 * An id made from a name: lower-case letters, digits and hyphens, at most
 * 40, not one of taken (a suffix -2, -3, ... is added).
 */
function MLRProfileId( name, taken )
{
   let base = String( name || "" ).toLowerCase().replace( /[^a-z0-9]+/g, "-" ).replace( /^-+|-+$/g, "" );
   if ( base.length === 0 )
      base = "telescope";
   base = base.slice( 0, MLR_PROFILE_ID_MAX ).replace( /-+$/g, "" );
   const used = taken || [];
   if ( used.indexOf( base ) < 0 )
      return base;
   for ( let k = 2; ; ++k )
   {
      const suffix = "-" + k;
      const id = base.slice( 0, MLR_PROFILE_ID_MAX - suffix.length ).replace( /-+$/g, "" ) + suffix;
      if ( used.indexOf( id ) < 0 )
         return id;
   }
}

/*
 * True when an id is a valid store id.
 */
function MLRProfileIdValid( id )
{
   return typeof id === "string" && id.length > 0 && id.length <= MLR_PROFILE_ID_MAX && /^[a-z0-9-]+$/.test( id );
}

/*
 * A store from fields (each profile through MLRNewCameraProfile() and
 * MLRNewOpticalTrain(): throws on a problem).
 */
function MLRNewProfileStore( fields )
{
   const f = fields || {};
   return {
      version: MLR_PROFILE_STORE_VERSION,
      cameras: (f.cameras || []).map( c => MLRNewCameraProfile( c ) ),
      trains: (f.trains || []).map( t => MLRNewOpticalTrain( t ) )
   };
}

/*
 * The problems of a store (empty: valid): the version, the profiles'
 * validators (the saved record included), the ids, repeated ids.
 */
function MLRProfileStoreValidate( store )
{
   const problems = [];
   if ( store === null || typeof store !== "object" )
      return [ "profile store: not an object" ];
   if ( store.version !== MLR_PROFILE_STORE_VERSION )
      problems.push( "profile store: unsupported version " + store.version );
   for ( const [ kind, list, Validate ] of [ [ "camera", store.cameras, MLRValidateCameraProfile ],
                                             [ "train", store.trains, MLRValidateOpticalTrain ] ] )
   {
      if ( !Array.isArray( list ) )
      {
         problems.push( "profile store: " + kind + "s must be a list" );
         continue;
      }
      const seen = [];
      for ( const p of list )
      {
         for ( const e of Validate( p ) )
            problems.push( e );
         if ( p !== null && typeof p === "object" )
         {
            if ( !MLRProfileIdValid( p.id ) )
               problems.push( kind + " " + p.id + ": an id is lower-case letters, digits and hyphens, at most " +
                              MLR_PROFILE_ID_MAX );
            if ( seen.indexOf( p.id ) >= 0 )
               problems.push( kind + " " + p.id + ": the id is used twice" );
            seen.push( p.id );
         }
      }
   }
   return problems;
}

/*
 * The profiles a plan uses: the shipped ones, each replaced by a stored one
 * with its id, then the stored ones that are new. shipped: { cameras,
 * trains } (default MLRSeedCameraProfiles(), MLRSeedOpticalTrains());
 * stored: a store or null. Returns { cameras, trains }.
 */
function MLRProfilesMerge( shipped, stored )
{
   const sh = shipped || { cameras: MLRSeedCameraProfiles(), trains: MLRSeedOpticalTrains() };
   const Merge = ( a, b ) =>
   {
      const out = a.map( p => b.find( q => q.id === p.id ) || p );
      for ( const q of b )
         if ( !a.some( p => p.id === q.id ) )
            out.push( q );
      return out;
   };
   return {
      cameras: Merge( sh.cameras || [], (stored !== null && stored !== undefined) ? (stored.cameras || []) : [] ),
      trains: Merge( sh.trains || [], (stored !== null && stored !== undefined) ? (stored.trains || []) : [] )
   };
}

/*
 * True when a profile equals the shipped one of its id (unchanged).
 */
function MLRProfileIsShipped( profile, shipped )
{
   const s = (shipped || []).find( q => q.id === profile.id );
   return s !== undefined && JSON.stringify( s ) === JSON.stringify( profile );
}

/*
 * A store with a train put in (replacing the one with its id), and the
 * camera when one is given and new.
 */
function MLRProfileStorePut( store, train, camera )
{
   const out = { version: MLR_PROFILE_STORE_VERSION, cameras: (store.cameras || []).slice(), trains: (store.trains || []).slice() };
   if ( train !== null && train !== undefined )
   {
      const k = out.trains.findIndex( t => t.id === train.id );
      if ( k >= 0 )
         out.trains[k] = train;
      else
         out.trains.push( train );
   }
   if ( camera !== null && camera !== undefined && !out.cameras.some( c => c.id === camera.id ) )
      out.cameras.push( camera );
   return out;
}

/*
 * A store without the profile id (a train, or a camera that no train
 * names).
 */
function MLRProfileStoreRemove( store, id )
{
   return { version: MLR_PROFILE_STORE_VERSION, cameras: (store.cameras || []).filter( c => c.id !== id ),
            trains: (store.trains || []).filter( t => t.id !== id ) };
}

// ----------------------------------------------------------------------------
// The shared form (D78)
// ----------------------------------------------------------------------------

/*
 * The allowed fields of an object (a copy through JSON), and the names of
 * the others in dropped (prefixed by who).
 */
function MLRProfilePick( o, fields, who, dropped )
{
   const out = {};
   if ( o === null || typeof o !== "object" )
      return out;
   for ( const k of Object.keys( o ) )
      if ( fields.indexOf( k ) >= 0 )
         out[k] = (o[k] === undefined) ? undefined : JSON.parse( JSON.stringify( o[k] ) );
      else if ( dropped !== null )
         dropped.push( who + ": " + k );
   return out;
}

/*
 * A train's saved results in their allowed form (D78): the reflectors as
 * they are (heights typed by the user), the saved record's fields only.
 */
function MLRProfileResultsShared( results, who, dropped )
{
   const out = {};
   for ( const key of Object.keys( results || {} ) )
   {
      const r = results[key];
      if ( r === null || typeof r !== "object" )
         continue;
      const w = who + " results " + key;
      const e = { reflectors: Array.isArray( r.reflectors ) ? JSON.parse( JSON.stringify( r.reflectors ) ) : [] };
      if ( Array.isArray( r.lattices ) )
         e.lattices = r.lattices.map( L => MLRProfilePick( L, MLR_PROFILE_LATTICE_FIELDS, w + " lattice", dropped ) );
      if ( r.patternOffset !== undefined )
         e.patternOffset = (r.patternOffset !== null) ?
                           MLRProfilePick( r.patternOffset, MLR_PROFILE_OFFSET_FIELDS, w + " patternOffset", dropped ) : null;
      if ( Array.isArray( r.ghosts ) )
         e.ghosts = r.ghosts.map( g => MLRProfilePick( g, MLR_PROFILE_GHOST_FIELDS, w + " ghost", dropped ) );
      if ( r.saved !== undefined && r.saved !== null )
         e.saved = MLRProfilePick( r.saved, [ "count", "sImgUm", "pitchUm" ], w + " saved", dropped );
      for ( const k of Object.keys( r ) )
         if ( [ "reflectors", "lattices", "patternOffset", "ghosts", "saved" ].indexOf( k ) < 0 && dropped !== null )
            dropped.push( w + ": " + k );
      out[key] = e;
   }
   return out;
}

/*
 * A train in its allowed form.
 */
function MLRProfileTrainShared( t, dropped )
{
   const who = "train " + t.id;
   const out = MLRProfilePick( t, MLR_PROFILE_TRAIN_FIELDS, who, dropped );
   out.results = MLRProfileResultsShared( t.results, who, dropped );
   const fm = t.fieldMap || {};
   out.fieldMap = { c0: (fm.c0 !== undefined) ? fm.c0 : null, k1: (fm.k1 !== undefined) ? fm.k1 : null,
                    k3: (fm.k3 !== undefined) ? fm.k3 : null,
                    measurements: (fm.measurements || []).map( m => MLRProfilePick( m, MLR_PROFILE_MEASUREMENT_FIELDS,
                                                                                    who + " field measurement", dropped ) ) };
   return out;
}

/*
 * The text of a shared profile file: { format, version, cameras, trains },
 * from the allowed fields only. shipped: { cameras, trains } of the code
 * (profiles equal to a shipped one are not written).
 */
function MLRProfileStoreToShared( store, shipped )
{
   const sh = shipped || { cameras: MLRSeedCameraProfiles(), trains: MLRSeedOpticalTrains() };
   // R25: a stored copy of a shipped profile is written with a plain
   // provenance (the shipped texts name the owner's images)
   const Plain = ( p, list ) => list.some( q => q.id === p.id ) ? Object.assign( {}, p, { provenance: "a copy of a shipped profile" } ) : p;
   const cameras = (store.cameras || []).filter( c => !MLRProfileIsShipped( c, sh.cameras ) )
                                        .map( c => MLRProfilePick( Plain( c, sh.cameras ), MLR_PROFILE_CAMERA_FIELDS, "camera " + c.id, null ) );
   const trains = (store.trains || []).filter( t => !MLRProfileIsShipped( t, sh.trains ) )
                                      .map( t => MLRProfileTrainShared( Plain( t, sh.trains ), null ) );
   return JSON.stringify( { format: MLR_PROFILE_FORMAT, version: MLR_PROFILE_STORE_VERSION, cameras, trains }, null, 2 );
}

/*
 * A store from the text of a shared file: unknown fields are dropped and
 * named, every profile is validated. Returns { store (null when the text is
 * not a profile file), dropped: [ names ], problems: [ text ] }.
 */
function MLRProfileStoreFromShared( text )
{
   const dropped = [];
   const problems = [];
   let o = null;
   try
   {
      o = JSON.parse( text );
   }
   catch ( x )
   {
      return { store: null, dropped, problems: [ "the file is not a profile file (it is not JSON)" ] };
   }
   if ( o === null || typeof o !== "object" || o.format !== MLR_PROFILE_FORMAT )
      return { store: null, dropped, problems: [ "the file is not a profile file of this tool" ] };
   if ( o.version !== MLR_PROFILE_STORE_VERSION )
      return { store: null, dropped, problems: [ "the file's version " + o.version + " is not known" ] };
   for ( const k of Object.keys( o ) )
      if ( [ "format", "version", "cameras", "trains" ].indexOf( k ) < 0 )
         dropped.push( "file: " + k );
   const store = { version: MLR_PROFILE_STORE_VERSION, cameras: [], trains: [] };
   for ( const c of (Array.isArray( o.cameras ) ? o.cameras : []) )
   {
      const p = MLRProfilePick( c, MLR_PROFILE_CAMERA_FIELDS, "camera " + ((c && c.id) || "?"), dropped );
      try
      {
         const cam = MLRNewCameraProfile( p );
         if ( !MLRProfileIdValid( cam.id ) )
            throw new Error( "camera " + cam.id + ": not a valid id" );
         store.cameras.push( cam );
      }
      catch ( x )
      {
         problems.push( String( x.message || x ) );
      }
   }
   for ( const t of (Array.isArray( o.trains ) ? o.trains : []) )
   {
      const p = (t !== null && typeof t === "object") ? MLRProfileTrainShared( Object.assign( { results: {} }, t ), dropped ) : {};
      try
      {
         const train = MLRNewOpticalTrain( p );
         if ( !MLRProfileIdValid( train.id ) )
            throw new Error( "train " + train.id + ": not a valid id" );
         store.trains.push( train );
      }
      catch ( x )
      {
         problems.push( String( x.message || x ) );
      }
   }
   for ( const e of MLRProfileStoreValidate( store ) )
      if ( problems.indexOf( e ) < 0 )
         problems.push( e );
   return { store, dropped, problems };
}

// ----------------------------------------------------------------------------
// Saving a fit (D76)
// ----------------------------------------------------------------------------

/*
 * True when a lattice may not be saved: a forced pattern that is weak (D50:
 * under 5 sigma, or a turned pattern fits within 3 times as well).
 */
function MLRProfileLatticeWeak( L )
{
   if ( L.accepted === true )
      return false;
   if ( L.markedReport !== undefined && L.markedReport !== null && L.markedReport.weak === true )
      return true;
   const ratio = L.score/Math.max( L.nullScore, 1e-30 );
   return !(L.sumZ >= MLR_PROFILE_WEAK_Z) || !(ratio >= MLR_PROFILE_WEAK_RATIO);
}

/*
 * The record a source's fit saves (design 7.23, "What a saved result is"):
 * its removed lattices as drawn (at most two; the controls and the ladder
 * edit applied), the pattern offset when the source is a measured star of
 * one pier side, the removed ghosts (at most three), the sampling and pitch.
 *
 * result: a pipeline result; sourceId; adjust (MLRAdjust or fields); plan:
 * the run plan (MLRPlanRun()). Returns { key, record (null: nothing may be
 * saved), measurement (a field-map measurement, or null), notes: [ text ],
 * refused: "" | the reason }.
 */
function MLRProfileResultFromFit( result, sourceId, adjust, plan )
{
   const out = { key: "", record: null, measurement: null, notes: [], refused: "" };
   const a = MLRNewAdjust( adjust || {} );
   const src = (result.sources || []).find( s => s.id === sourceId );
   if ( src === undefined )
   {
      out.refused = "no source " + sourceId;
      return out;
   }
   const filterName = (plan.metadata !== undefined && plan.metadata !== null) ? plan.metadata.filterName : null;
   const binning = (plan.instrument !== undefined && plan.instrument !== null) ? plan.instrument.binning : 1;
   out.key = MLRTrainResultKey( filterName, binning );
   if ( filterName === null || filterName === undefined )
      out.notes.push( "the image names no filter: the result is saved for \"no filter\"" );
   // R25: what the removal draws (an accepted lattice with no accepted
   // channel removes nothing and is not saved)
   const removed = (src.lattices || []).filter( L => L.enabled !== false &&
      (L.forced === true || (L.accepted === true && (L.perChannel || []).some( pc => pc.accepted ))) );
   const usable = removed.filter( L => !MLRProfileLatticeWeak( L ) );
   if ( removed.length > 0 && usable.length === 0 )
   {
      out.refused = "the pattern is too weak to keep: it was removed at your request, under 5 sigma or with a turned " +
                    "pattern fitting nearly as well";
      return out;
   }
   if ( usable.length < removed.length )
      out.notes.push( "a weak pattern removed at your request is not saved" );
   const lattices = [];
   const drawn = [];
   for ( const L of usable.slice( 0, MLR_PROFILE_MAX_LATTICES ) )
   {
      const D = MLRAdjustLattice( L, a, src.id );
      drawn.push( D );
      const v = D.vanes;
      lattices.push( {
         surface: (typeof L.surface === "string") ? L.surface : ((lattices.length === 0) ? "lattice" : "second"),
         K: D.K, s: D.s, sFixed: L.sFixed > 0 || L.sFixed === true,
         discRadius: D.discRadius, epsilon: (D.epsilon > 0) ? D.epsilon : 0,
         kappa: (D.kappa > 0 || D.kappa < 0) ? D.kappa : 0, edgeWidth: (D.edgeWidth > 0) ? D.edgeWidth : 0,
         // (D293: only shadows seen, or set by hand)
         vanesDeg: (v !== null && v !== undefined && v.mode !== "mask" && (v.assumed !== true || a.vaneAngle !== 0) &&
                    v.anglesDeg !== undefined && v.anglesDeg.length > 0) ?
                   v.anglesDeg.slice() : null,
         sumZ: (L.sumZ === L.sumZ && L.sumZ !== undefined) ? L.sumZ : null } );
   }
   // the pattern offset (design 7.11's rule for a measurement): a measured
   // star, one pier side, no free copies
   let patternOffset = null;
   const flags = (result.imageFlags !== undefined && result.imageFlags !== null) ? result.imageFlags : {};
   const measuredStar = src.method === "star" || src.method === "user";
   const mixed = flags.mixedPierSides === true || flags.mixedOrientations === true;
   const D0 = (drawn.length > 0) ? drawn[0] : null;
   const copies = D0 !== null && D0.copies !== undefined && D0.copies !== null && D0.copies.length > 0;
   if ( D0 !== null && measuredStar && !mixed && !copies )
   {
      const nudge = MLRAdjustNudge( a, src.id, "source" );
      const sx = src.x + nudge[0];
      const sy = src.y + nudge[1];
      const cpSigma = (src.patternCentre !== undefined && src.patternCentre.sigma > 0) ? src.patternCentre.sigma : 0;
      const pierSide = (typeof flags.pierSide === "string") ? flags.pierSide.toLowerCase() : null;
      patternOffset = { x: D0.patternCentre.x - sx, y: D0.patternCentre.y - sy, K: D0.K,
                        sigma: Math.max( Math.hypot( (src.sigma > 0) ? src.sigma : 0, cpSigma ), 1e-3 ),
                        pierSide: (pierSide === "east" || pierSide === "west") ? pierSide : null,
                        tiltShare: (D0.tiltShare > 0 || D0.tiltShare < 0) ? D0.tiltShare : null };
      const c0 = (plan.pipeline !== undefined && plan.pipeline.sensorCentre !== undefined) ? plan.pipeline.sensorCentre : null;
      if ( c0 !== null )
      {
         out.measurement = MLRFieldMapMeasurement( { x: sx, y: sy, sigma: src.sigma, patternCentre: { x: D0.patternCentre.x,
                                                     y: D0.patternCentre.y, sigma: cpSigma }, K: D0.K },
                                                   { sensorCentre: c0, filter: (plan.pipeline.filter || "") } );
         out.measurement.pierSide = patternOffset.pierSide;
      }
   }
   else if ( D0 !== null )
      out.notes.push( !measuredStar ? "the source is not a measured star: no offset is saved" :
                      (mixed ? "the image mixes pier sides: no offset is saved" :
                               "the pattern is drawn as copies: no offset is saved") );
   // the removed ghosts, in the reference channel, against the source as
   // placed (the nudge applied, as for the offset)
   const ghosts = [];
   const ref = (src.referenceChannel >= 0) ? src.referenceChannel : 0;
   const placed = MLRAdjustNudge( a, src.id, "source" );
   for ( const g of MLRAdjustGhosts( src, a ) )
   {
      if ( ghosts.length >= MLR_PROFILE_MAX_GHOSTS || !MLRAdjustGhostSelected( g, a ) || !(g.accepted || g.forced) || !(g.R0 > 0) )
         continue;
      const pc = (g.perChannel || []).find( p => p.channel === ref && p.edgeWidth > 0 ) ||
                 (g.perChannel || []).find( p => p.edgeWidth > 0 );
      ghosts.push( { radius: g.R0, epsilon: (g.epsilon > 0) ? g.epsilon : 0,
                     edgeWidth: (pc !== undefined) ? pc.edgeWidth : 0,
                     offset: [ (g.centre.x - src.x - placed[0])/g.R0, (g.centre.y - src.y - placed[1])/g.R0 ] } );
   }
   if ( lattices.length === 0 && ghosts.length === 0 )
   {
      out.refused = "nothing of " + src.id + " is removed: there is nothing to save";
      return out;
   }
   out.record = { reflectors: [], lattices, patternOffset, ghosts,
                  saved: { count: 1, sImgUm: plan.sImgUm, pitchUm: plan.instrument.pitchUm } };
   return out;
}

/*
 * D287: what Save to profile offers to keep of a source's vanes: { vanes:
 * true | false, anglesDeg: [ 0 to 2 ], from: "hand" | "found" | "profile"
 * (drawn on this image) | "train" (the telescope's own, not seen here) |
 * "none" }. result, sourceId, adjust as MLRProfileResultFromFit(); train:
 * the telescope it would be saved under, or null.
 */
function MLRProfileVanesOf( result, sourceId, adjust, train )
{
   const a = MLRNewAdjust( adjust || {} );
   const src = (result.sources || []).find( s => s.id === sourceId );
   const used = (src !== undefined) ? (src.lattices || []).filter( L => L.enabled !== false && (L.accepted === true || L.forced === true) ) : [];
   for ( const L of used )
   {
      // (D316: found by Fit edges: in its entry)
      const stack = MLRAdjustStack( a, L, sourceId );
      const v = MLRAdjustLattice( L, a, sourceId, (MLRStackAngles( L.vanes, stack ) !== null) ? stack : undefined ).vanes;
      // (D293, D295: a profile's vanes that the image does not show are the
      // user's once turned with Vane angle)
      if ( v !== null && v !== undefined && v.mode !== "mask" && (v.assumed !== true || a.vaneAngle !== 0) &&
           v.anglesDeg !== undefined && v.anglesDeg.length > 0 )
         return { vanes: true, anglesDeg: MLRProfileVaneAngles( v.anglesDeg ),
                  from: (v.source === "hand" || v.source === "found") ? v.source : ((v.assumed === true) ? "hand" : "profile") };
   }
   const own = (train !== null && train !== undefined) ? train : null;
   const angles = (own !== null) ? MLRProfileVaneAngles( own.spiderAnglesDeg ) : [];
   const holed = used.some( L => L.epsilon > 0 );
   const has = (own !== null && (own.vanes === true || own.vanes === false)) ? own.vanes :
               ((own !== null) ? own.obstruction > 0 || angles.length > 0 : holed);
   return { vanes: has, anglesDeg: angles, from: (angles.length > 0) ? "train" : "none" };
}

/*
 * D287: vane angles as a profile keeps them: 0 ... <180 degrees, to 0.1.
 */
function MLRProfileVaneAngles( angles )
{
   return Array.from( angles || [] ).map( a => (Math.round( 10*(((a % 180) + 180) % 180) )/10) % 180 );
}

/*
 * D287: a train with what is known of its vanes: vanes true or false, and
 * its angles (one or two; an empty list leaves the train's own angles as
 * they are, so that a telescope known to have vanes keeps them for the
 * images that do not show them). Returns a new, validated train.
 */
function MLRTrainWithVanes( train, vanes, anglesDeg )
{
   const t = JSON.parse( JSON.stringify( train ) );
   t.vanes = vanes === true;
   if ( t.vanes && Array.isArray( anglesDeg ) && anglesDeg.length > 0 )
      t.spiderAnglesDeg = MLRProfileVaneAngles( MLRNewHandVanes( anglesDeg ) );
   return MLRNewOpticalTrain( t );
}

/*
 * A train with a saved record put under key (design 7.23, D76): the key's
 * lattices, offset and ghosts replaced, its count raised, its reflectors
 * kept; the field-map measurement added, replacing one at the same place
 * (within 2 px) and filter. Returns a new, validated train.
 */
function MLRTrainSaveResult( train, key, record, measurement )
{
   const t = JSON.parse( JSON.stringify( train ) );
   const old = t.results[key];
   const count = (old !== undefined && old.saved !== undefined && old.saved !== null && old.saved.count > 0) ? old.saved.count : 0;
   t.results[key] = {
      reflectors: (old !== undefined && Array.isArray( old.reflectors )) ? old.reflectors : [],
      lattices: JSON.parse( JSON.stringify( record.lattices || [] ) ),
      patternOffset: (record.patternOffset !== undefined) ? JSON.parse( JSON.stringify( record.patternOffset ) ) : null,
      ghosts: JSON.parse( JSON.stringify( record.ghosts || [] ) ),
      saved: { count: count + 1, sImgUm: record.saved.sImgUm, pitchUm: record.saved.pitchUm }
   };
   if ( measurement !== null && measurement !== undefined )
   {
      const list = t.fieldMap.measurements.filter( m => !(m.filter === measurement.filter &&
                                                          Math.hypot( m.x - measurement.x, m.y - measurement.y ) <=
                                                          MLR_PROFILE_SAME_PLACE_PX) );
      list.push( JSON.parse( JSON.stringify( measurement ) ) );
      t.fieldMap.measurements = list;
   }
   if ( t.provenance === undefined || t.provenance === null )
      t.provenance = "saved from a fit";
   return MLRNewOpticalTrain( t );
}

/*
 * D464 (the owner, 2026-12-31; design 7.107): the telescope that took a plan's
 * image, when none of the trains is its profile: what a new profile starts
 * from, or null (it has one, or the image names neither a telescope known by
 * its name nor a focal length: many headers give the mount's name).
 * Returns { name (one that no train has), known (by its name), focalLengthMm,
 * apertureMm, focalRatio, obstruction (null each: not known), missing [ words ] }.
 */
function MLRTelescopeOfPlan( plan, trains )
{
   const m = (plan !== null && plan !== undefined) ? plan.metadata : null;
   if ( m === null || m === undefined )
      return null;
   const known = MLRKnownTelescope( m.telescopeName );
   const focalLengthMm = (m.focalLengthMm > 0) ? m.focalLengthMm : null;
   if ( known === null && focalLengthMm === null )
      return null;
   const camera = (plan.camera !== null && plan.camera !== undefined) ? plan.camera.id : null;
   if ( MLRMatchOpticalTrain( trains, camera, m ).method === "focalLength" )
      return null;
   const text = (typeof m.telescopeName === "string") ? m.telescopeName.replace( /[_\s]+/g, " " ).trim().slice( 0, 40 ).trim() : "";
   const plain = (known !== null) ? known.name : ((text.length > 0) ? text : "Telescope " + focalLengthMm.toFixed( 0 ) + " mm");
   const Taken = name => trains.some( t => t.name.toLowerCase() === name.toLowerCase() );
   if ( focalLengthMm === null && Taken( plain ) )
      return null;
   // (the same telescope with a reducer, or on another camera)
   const names = [ plain ];
   if ( focalLengthMm !== null )
      names.push( plain + ", " + focalLengthMm.toFixed( 0 ) + " mm" );
   if ( typeof m.instrumentName === "string" && m.instrumentName.length > 0 )
      names.push( names[names.length - 1] + ", " + m.instrumentName );
   const name = names.find( q => !Taken( q ) ) || names[names.length - 1];
   // R25: never an aperture from a focal ratio that a profile supplied
   const N = (plan.summary !== undefined && plan.summary.focalRatioFrom === "profile") ? 0 : plan.instrument.focalRatio;
   const apertureMm = (focalLengthMm !== null && N > 0) ? focalLengthMm/N :
                      ((m.apertureMm > 0) ? m.apertureMm : ((known !== null) ? known.apertureMm : null));
   const obstruction = (known !== null) ? known.obstruction : null;
   const missing = [];
   if ( obstruction === null )
      missing.push( "obstruction" );
   if ( apertureMm === null )
      missing.push( "aperture" );
   if ( focalLengthMm === null )
      missing.push( "focal length" );
   return { name, known: known !== null, focalLengthMm, apertureMm, obstruction, missing,
            focalRatio: (focalLengthMm !== null && apertureMm !== null) ? focalLengthMm/apertureMm : null };
}

/*
 * D464: such a telescope in a few words ("Takahashi TOA-130, 992 mm, f/7.6").
 */
function MLRTelescopeText( t )
{
   const mm = (t.focalLengthMm !== null) ? t.focalLengthMm.toFixed( 0 ) + " mm" : "";
   return t.name + ((mm.length > 0 && t.name.indexOf( mm ) < 0) ? ", " + mm : "") +
          ((t.focalRatio !== null) ? ", f/" + t.focalRatio.toFixed( 1 ) : "");
}

/*
 * A new train (and camera, when the header names one that no profile
 * matches) from a plan, for Save to profile (design 7.23). options: name
 * (typed), taken (ids in use), obstruction (the Telescope row's value, or
 * null), epsilon (the fitted one). Returns { train, camera (new, or null) }.
 */
function MLRNewTrainFromPlan( plan, options )
{
   const name = MLROption( options, "name", "" ) || "Telescope";
   const taken = MLROption( options, "taken", [] );
   const id = MLRProfileId( name, taken );
   let camera = null;
   let cameraId = (plan.camera !== null && plan.camera !== undefined) ? plan.camera.id : null;
   const instrumentName = (plan.metadata !== undefined && plan.metadata !== null) ? plan.metadata.instrumentName : null;
   if ( cameraId === null && typeof instrumentName === "string" && instrumentName.length > 0 && plan.instrument.pitchUm > 0 )
   {
      const cid = MLRProfileId( instrumentName, taken.concat( [ id ] ) );
      const colour = (plan.summary !== undefined && plan.summary.channelCount === 3) ||
                     (plan.metadata.cfa !== null && plan.metadata.cfa !== undefined);
      camera = MLRNewCameraProfile( { id: cid, name: instrumentName, match: [ instrumentName ], pitchUm: plan.instrument.pitchUm,
                                      cfa: colour ? "unknown" : null, provenance: "saved from a fit" } );
      cameraId = cid;
   }
   const focalLengthMm = (plan.metadata !== undefined && plan.metadata.focalLengthMm > 0) ? plan.metadata.focalLengthMm : null;
   const N = plan.instrument.focalRatio;
   const userObstruction = MLROption( options, "obstruction", null );
   const epsilon = MLROption( options, "epsilon", 0 );
   const obstruction = (userObstruction !== null && userObstruction >= 0 && userObstruction < 1) ? userObstruction :
                       ((epsilon > 0 && epsilon < 1) ? Math.round( 100*epsilon )/100 : 0);
   // R25: an aperture only from a focal ratio the user or the header gave,
   // never from one a profile supplied
   const fromProfile = plan.summary !== undefined && plan.summary.focalRatioFrom === "profile";
   const train = MLRNewOpticalTrain( {
      id, name, cameraId, focalLengthMm,
      apertureMm: (focalLengthMm !== null && N > 0 && !fromProfile) ? focalLengthMm/N : null,
      obstruction, provenance: "saved from a fit" } );
   return { train, camera };
}

/*
 * The words of a saved record for the Save window (design 7.23): one line
 * per lattice, the offset, each ghost.
 */
function MLRProfileRecordLines( record )
{
   const lines = [];
   for ( const L of record.lattices || [] )
      lines.push( "Pattern   scale " + L.K.toFixed( 1 ) + " px, ring spread " + L.s.toFixed( 5 ) + ", discs " +
                  L.discRadius.toFixed( 1 ) + " px" + ((L.epsilon > 0) ? ", hole " + L.epsilon.toFixed( 2 ) : "") +
                  ((L.kappa !== 0) ? ", distortion " + L.kappa.toFixed( 3 ) : "") +
                  ((L.vanesDeg !== null) ? ", vanes " + L.vanesDeg.map( v => v.toFixed( 1 ) ).join( " and " ) + " deg" : "") );
   const o = record.patternOffset;
   if ( o !== null && o !== undefined )
      lines.push( "Offset    (" + ((o.x >= 0) ? "+" : "") + o.x.toFixed( 1 ) + ", " + ((o.y >= 0) ? "+" : "") + o.y.toFixed( 1 ) +
                  ") px from the star" + ((o.pierSide !== null) ? ", " + o.pierSide + " of the meridian" : "") );
   for ( const g of record.ghosts || [] )
      lines.push( "Ghost     " + g.radius.toFixed( 0 ) + " px" + ((g.epsilon > 0) ? ", hole " + g.epsilon.toFixed( 2 ) : "") );
   return lines;
}

#endif   // __MLRProfiles_js

// ----------------------------------------------------------------------------
// EOF MLRProfiles.js - Released 2027-01-01
// ----------------------------------------------------------------------------
