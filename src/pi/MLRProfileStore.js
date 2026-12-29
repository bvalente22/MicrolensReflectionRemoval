// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRProfileStore.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.20
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The user's telescope profiles in PixInsight (milestone M11b; design 7.23,
 * D75): kept in Settings, one string key per profile and an index, and
 * written to and read from a shared file only by Export and Import. The
 * store itself is core/MLRProfiles.js (included by the entry script).
 *
 *    <prefix>Profiles/Index           { cameras: [ id ], trains: [ id ] }
 *    <prefix>Profiles/Camera/<id>     the camera profile's JSON
 *    <prefix>Profiles/Train/<id>      the optical train's JSON
 *
 * The prefix is MLR_PROFILE_SETTINGS_PREFIX; the PixInsight tests set it to
 * "MicrolensReflectionRemoval_Test/" and remove what they wrote, so the
 * owner's profiles are never read or touched by a test.
 *
 * M12 (design 7.38, D264): every key is written through
 * MLRSettingsWriteText(), as ASCII JSON, so that a name with a non-ASCII
 * letter ("H\u03b1 7 nm") survives; keys written before read as before.
 */

#ifndef __MLRProfileStore_js
#define __MLRProfileStore_js

#include <pjsr/DataType.jsh>
#include "MLRPersistence.js"

var MLR_PROFILE_SETTINGS_PREFIX = "MicrolensReflectionRemoval/";

/*
 * The Settings key of an index or a profile.
 */
function MLRProfileKey( prefix, kind, id )
{
   const p = ((prefix !== undefined && prefix !== null) ? prefix : MLR_PROFILE_SETTINGS_PREFIX) + "Profiles/";
   return (kind === "index") ? p + "Index" : p + ((kind === "camera") ? "Camera/" : "Train/") + id;
}

/*
 * The store kept in Settings: { store, problems: [ text ] }. A profile that
 * cannot be read or does not validate is left out and named.
 */
function MLRProfileStoreLoad( prefix )
{
   const problems = [];
   const store = { version: MLR_PROFILE_STORE_VERSION, cameras: [], trains: [] };
   const text = Settings.read( MLRProfileKey( prefix, "index" ), DataType_String );
   if ( !Settings.lastReadOK || typeof text !== "string" || text.length === 0 )
      return { store, problems };
   let index = null;
   try
   {
      index = JSON.parse( text );
   }
   catch ( x )
   {
      return { store, problems: [ "the profile index in Settings cannot be read" ] };
   }
   for ( const [ kind, ids, Make, list ] of [ [ "camera", index.cameras || [], MLRNewCameraProfile, store.cameras ],
                                              [ "train", index.trains || [], MLRNewOpticalTrain, store.trains ] ] )
      for ( const id of ids )
      {
         const s = Settings.read( MLRProfileKey( prefix, kind, id ), DataType_String );
         if ( !Settings.lastReadOK )
         {
            problems.push( "the " + kind + " profile " + id + " is listed but not stored" );
            continue;
         }
         try
         {
            list.push( Make( JSON.parse( s ) ) );
         }
         catch ( x )
         {
            problems.push( "the " + kind + " profile " + id + " cannot be used: " + String( x.message || x ) );
         }
      }
   return { store, problems };
}

/*
 * Writes a store to Settings: each profile, the index, and the keys of
 * profiles no longer in it removed. Throws when the store does not
 * validate (nothing is written then).
 */
function MLRProfileStoreSave( store, prefix )
{
   const problems = MLRProfileStoreValidate( store );
   if ( problems.length > 0 )
      throw new Error( "the profiles were not saved: " + problems.join( "; " ) );
   const old = Settings.read( MLRProfileKey( prefix, "index" ), DataType_String );
   let before = { cameras: [], trains: [] };
   if ( Settings.lastReadOK && typeof old === "string" && old.length > 0 )
      try
      {
         before = JSON.parse( old );
      }
      catch ( x )
      {
         before = { cameras: [], trains: [] };
      }
   for ( const c of store.cameras )
      MLRSettingsWriteText( MLRProfileKey( prefix, "camera", c.id ), JSON.stringify( c ) );
   for ( const t of store.trains )
      MLRSettingsWriteText( MLRProfileKey( prefix, "train", t.id ), JSON.stringify( t ) );
   for ( const id of (before.cameras || []) )
      if ( !store.cameras.some( c => c.id === id ) )
         Settings.remove( MLRProfileKey( prefix, "camera", id ) );
   for ( const id of (before.trains || []) )
      if ( !store.trains.some( t => t.id === id ) )
         Settings.remove( MLRProfileKey( prefix, "train", id ) );
   MLRSettingsWriteText( MLRProfileKey( prefix, "index" ),
                         JSON.stringify( { cameras: store.cameras.map( c => c.id ), trains: store.trains.map( t => t.id ) } ) );
}

/*
 * Removes every key of the store under prefix (the tests' clean-up).
 */
function MLRProfileStoreClear( prefix )
{
   const loaded = MLRProfileStoreLoad( prefix );
   for ( const c of loaded.store.cameras )
      Settings.remove( MLRProfileKey( prefix, "camera", c.id ) );
   for ( const t of loaded.store.trains )
      Settings.remove( MLRProfileKey( prefix, "train", t.id ) );
   Settings.remove( MLRProfileKey( prefix, "index" ) );
}

/*
 * The profiles a plan uses: the shipped ones, with the stored ones standing
 * in (MLRProfilesMerge()). { cameras, trains, problems }.
 */
function MLRProfilesForPlan( prefix )
{
   const loaded = MLRProfileStoreLoad( prefix );
   const merged = MLRProfilesMerge( null, loaded.store );
   return { cameras: merged.cameras, trains: merged.trains, problems: loaded.problems };
}

/*
 * Export: the store's shared form (D78) written to path.
 */
function MLRProfileStoreExport( store, path )
{
   File.writeTextFile( path, MLRProfileStoreToShared( store, null ) );
}

/*
 * Import: the shared file at path read and checked
 * (MLRProfileStoreFromShared()); nothing is written.
 */
function MLRProfileStoreImport( path )
{
   let text = "";
   try
   {
      text = File.readTextFile( path );
   }
   catch ( x )
   {
      return { store: null, dropped: [], problems: [ "the file cannot be read: " + String( x.message || x ) ] };
   }
   return MLRProfileStoreFromShared( text );
}

#endif   // __MLRProfileStore_js

// ----------------------------------------------------------------------------
// EOF MLRProfileStore.js - Released 2026-12-29
// ----------------------------------------------------------------------------
