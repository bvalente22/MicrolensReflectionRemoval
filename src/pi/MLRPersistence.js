// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRPersistence.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.26
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * What the tool keeps in PixInsight (milestone M12; design 7.38, D262 to
 * D266): Settings texts, the dialog's look, the last session, the telescope
 * profile chosen per telescope, and the list of the tool's process icons.
 * The texts themselves are core/MLRStore.js's.
 *
 *    <prefix>Dialog/State      how the dialog looked (MLRDialogStateRead())
 *    <prefix>Last/Session      the last session's settings (never applied
 *                              by itself: only through Load settings)
 *    <prefix>Train/<telescope> the telescope profile chosen for a telescope
 *                              (a train's id, or "none")
 *    <prefix>Last/SetUp        what step 1 was set to in the last session, with
 *                              the files of the stacking log and of the other
 *                              filters (D365; core/MLRSetUp.js)
 *    <prefix>Measured/<camera> what Fit edges measured of the telescope on
 *                              the images of one size (D323)
 *    <prefix>Surveys/Source    another address or name of the survey pictures
 *                              (D334; pi/MLRSurveyFetch.js)
 *
 * The prefix is MLR_PROFILE_SETTINGS_PREFIX (the tests' own in the tests).
 * Settings belong to one PixInsight instance (D265). A string is written
 * with DataType_String, an 8-bit type: every text goes through
 * MLRAsciiJSON() first (D264), so that a non-ASCII letter survives.
 * Nothing here throws to its caller: a key that cannot be read is absent.
 */

#ifndef __MLRPersistence_js
#define __MLRPersistence_js

#include <pjsr/DataType.jsh>
#include "../core/MLRSetUp.js"
#include "../core/MLRStore.js"

/*
 * The file names (without folder and extension) of the scripts whose icons
 * Load settings lists: the tool's. The PixInsight tests add their wrapper.
 */
var MLR_TOOL_SCRIPT_NAMES = [ "MicrolensReflectionRemoval" ];

/*
 * The Settings key of name under the tool's prefix.
 */
function MLRPersistenceKey( name )
{
   return MLR_PROFILE_SETTINGS_PREFIX + name;
}

/*
 * D264: a text written as ASCII (a JSON text stays the same JSON).
 */
function MLRSettingsWriteText( key, text )
{
   Settings.write( key, DataType_String, MLRAsciiJSON( String( text ) ) );
}

/*
 * The text of a key, or null when it was never written or cannot be read.
 */
function MLRSettingsReadText( key )
{
   try
   {
      const v = Settings.read( key, DataType_String );
      return (Settings.lastReadOK && typeof v === "string") ? v : null;
   }
   catch ( x )
   {
      return null;
   }
}

/*
 * The dialog's look as it was left (a full state: MLRDialogStateRead()).
 */
function MLRPersistenceLoadState()
{
   return MLRDialogStateRead( MLRSettingsReadText( MLRPersistenceKey( "Dialog/State" ) ) );
}

function MLRPersistenceSaveState( state )
{
   try
   {
      MLRSettingsWriteText( MLRPersistenceKey( "Dialog/State" ), MLRDialogStateText( state ) );
   }
   catch ( x )
   {
   }
}

/*
 * The last session's record (MLRLastSessionRead()), or null.
 */
function MLRPersistenceLoadLast()
{
   return MLRLastSessionRead( MLRSettingsReadText( MLRPersistenceKey( "Last/Session" ) ) );
}

function MLRPersistenceSaveLast( record )
{
   try
   {
      const text = MLRLastSessionText( record );
      if ( text !== null )
         MLRSettingsWriteText( MLRPersistenceKey( "Last/Session" ), text );
   }
   catch ( x )
   {
   }
}

/*
 * D365: the last session's set-up (MLRSetUpRead()'s record), or null.
 */
function MLRPersistenceLoadSetUp()
{
   return MLRSetUpRead( MLRSettingsReadText( MLRPersistenceKey( "Last/SetUp" ) ) );
}

function MLRPersistenceSaveSetUp( record )
{
   try
   {
      MLRSettingsWriteText( MLRPersistenceKey( "Last/SetUp" ), MLRSetUpText( record ) );
   }
   catch ( x )
   {
   }
}

/*
 * D366: what Reset to defaults forgets: the last session and its set-up, and
 * the switch of the survey pictures.
 */
function MLRPersistenceForgetLast()
{
   for ( const name of [ "Last/Session", "Last/SetUp", "Surveys/Auto" ] )
      try
      {
         Settings.remove( MLRPersistenceKey( name ) );
      }
      catch ( x )
      {
      }
}

/*
 * D266: the telescope profile chosen for a telescope. name: the telescope's
 * name and focal length as MLRTelescopeSettingsName() gives them (null:
 * nothing kept). With id (a train's id, or "none") it is written; without
 * it the id kept is returned, or null.
 */
function MLRPersistenceTrain( name, id )
{
   if ( typeof name !== "string" || name.length === 0 )
      return null;
   const key = MLRPersistenceKey( "Train/" + name );
   if ( typeof id === "string" && id.length > 0 )
   {
      try
      {
         MLRSettingsWriteText( key, id );
      }
      catch ( x )
      {
      }
      return id;
   }
   const text = MLRSettingsReadText( key );
   return (text !== null && text.length > 0) ? text : null;
}

/*
 * D289: forgets the telescope profile kept for a telescope (Auto chosen in
 * the Telescope row).
 */
function MLRPersistenceForgetTrain( name )
{
   if ( typeof name !== "string" || name.length === 0 )
      return;
   try
   {
      Settings.remove( MLRPersistenceKey( "Train/" + name ) );
   }
   catch ( x )
   {
   }
}

/*
 * D323 (design 7.52): what Fit edges measured of a telescope, kept for its other
 * images. name: MLRSession's (the telescope, the camera, the image's size; null:
 * nothing kept). With record ( { id, filter, telescope (MLRFitEdges()'s) } ) it is
 * added to the list, in place of an older one of the same image; without it the
 * list is returned, the newest first.
 */
#define MLR_PERSISTENCE_MEASURED 8     // images kept for a telescope

function MLRPersistenceMeasured( name, record )
{
   if ( typeof name !== "string" || name.length === 0 )
      return [];
   const key = MLRPersistenceKey( "Measured/" + name );
   const list = MLRMeasuredRead( MLRSettingsReadText( key ) );
   if ( record === undefined )
      return list;
   const all = [ record ].concat( list.filter( q => q.id !== record.id ) ).slice( 0, MLR_PERSISTENCE_MEASURED );
   try
   {
      MLRSettingsWriteText( key, JSON.stringify( all ) );
   }
   catch ( x )
   {
   }
   return all;
}

/*
 * The local time as "YYYY-MM-DD HH:MM" (Last/Session's time).
 */
function MLRPersistenceTime()
{
   const d = new Date;
   const Two = n => ((n < 10) ? "0" : "") + n;
   return d.getFullYear() + "-" + Two( d.getMonth() + 1 ) + "-" + Two( d.getDate() ) + " " + Two( d.getHours() ) + ":" +
          Two( d.getMinutes() );
}

/*
 * D262: the process icons of the tool on the workspace, never executed:
 * [ { id, version, parameters: { id: value } } ] for each icon whose
 * instance is a Script of one of MLR_TOOL_SCRIPT_NAMES and whose parameters
 * hold "adjust".
 */
function MLRPersistenceIcons()
{
   const out = [];
   let ids = [];
   try
   {
      ids = ProcessInstance.icons();
   }
   catch ( x )
   {
      return out;
   }
   for ( const id of ids )
      try
      {
         const P = ProcessInstance.fromIcon( id );
         if ( P === null || P.processId() !== "Script" )
            continue;
         const name = File.extractName( String( P.filePath ).replace( /\\/g, "/" ) );
         if ( MLR_TOOL_SCRIPT_NAMES.indexOf( name ) < 0 )
            continue;
         const parameters = {};
         for ( const p of P.parameters )
            parameters[p[0]] = p[1];
         if ( typeof parameters.adjust !== "string" )
            continue;
         out.push( { id, version: (typeof parameters.version === "string") ? parameters.version : "", parameters } );
      }
      catch ( x )
      {
      }
   return out;
}

/*
 * Removes the keys of this file under prefix (the tests' clean-up): the
 * dialog's state, the last session, the trains kept per telescope.
 */
function MLRPersistenceClear( prefix )
{
   const p = (prefix !== undefined && prefix !== null) ? prefix : MLR_PROFILE_SETTINGS_PREFIX;
   for ( const group of [ "Dialog", "Last", "Train", "Stars", "Measured", "Surveys" ] )
      try
      {
         Settings.remove( p + group );
      }
      catch ( x )
      {
      }
}

#endif   // __MLRPersistence_js

// ----------------------------------------------------------------------------
// EOF MLRPersistence.js - Released 2026-12-29
