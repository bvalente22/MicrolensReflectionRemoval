// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRCellStore.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.23
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * D391 (design 7.83): what a detection with other filters works out from the
 * pixels alone, kept between sessions: an image's cells with the stars taken
 * out (minutes an image on a computer without a fast graphics card), and the
 * filters' own reflections (MLRSkyClean()). A small file each, named for a
 * digest of everything that goes into it, so that a changed image, another
 * tool or another setting never gets what was kept for the old one.
 *
 *    name = MLRCellsName( [ texts and typed arrays ] )
 *    MLRCellsWrite( name, note, arrays )     Float32Arrays, and an object for JSON
 *    MLRCellsRead( name )                    { note, arrays }, or null
 *
 * The files lie in "MicrolensReflectionRemoval/cells" in the home folder,
 * MLR_CELLS_KEEP_BYTES together at most, none for longer than
 * MLR_CELLS_KEEP_DAYS (a star removal tool may get a new model without a
 * word). No image's name or path is in them. Nothing here throws: without the
 * store everything is worked out again.
 */

#ifndef __MLRCellStore_js
#define __MLRCellStore_js

#include "MLRPersistence.js"

/*
 * A folder named outright (the PixInsight tests), or null: the home folder's
 * under the shipped Settings prefix, else nothing is kept.
 */
var MLR_CELLS_FOLDER = null;

var MLR_CELLS_KEEP_BYTES = 300*1024*1024;
var MLR_CELLS_KEEP_DAYS = 30;

function MLRCellsFolder()
{
   if ( MLR_CELLS_FOLDER !== null )
      return MLR_CELLS_FOLDER;
   if ( MLR_PROFILE_SETTINGS_PREFIX !== "MicrolensReflectionRemoval/" )
      return null;
   return File.homeDirectory.replace( /\\/g, "/" ).replace( /\/+$/, "" ) + "/MicrolensReflectionRemoval/cells";
}

/*
 * The name of the file for these parts, or "" when nothing is kept.
 */
function MLRCellsName( parts )
{
   if ( MLRCellsFolder() === null )
      return "";
   try
   {
      const H = new CryptographicHash( CryptographicHash.SHA256 );
      H.initialize();
      for ( const p of parts )
      {
         // (each part's length too: no two lists of parts read alike)
         H.update( "|" + p.length + "|" );
         H.update( p );
      }
      return "cells_" + H.finalize().toHex().substring( 0, 40 ).toLowerCase() + ".mlr";
   }
   catch ( x )
   {
      return "";
   }
}

/*
 * The time before which a file is too old.
 */
function MLRCellsOldest()
{
   return Date.now() - 86400000*MLR_CELLS_KEEP_DAYS;
}

function MLRCellsRead( name )
{
   try
   {
      const file = MLRCellsFolder() + "/" + name;
      if ( name === "" || !File.exists( file ) || Number( (new FileInfo( file )).lastModified ) < MLRCellsOldest() )
         return null;
      const b = File.readFile( file );
      const end = b.linearSearch( 10 );
      const head = JSON.parse( b.utf8ToString( 0, end ) );
      if ( head.format !== 1 || b.length !== end + 1 + 4*head.lengths.reduce( ( s, n ) => s + n, 0 ) )
         return null;
      let at = end + 1;
      const arrays = head.lengths.map( n =>
      {
         const a = (n > 0) ? b.toFloat32Array( at, 4*n ) : new Float32Array( 0 );
         at += 4*n;
         return a;
      } );
      return { note: head.note, arrays };
   }
   catch ( x )
   {
      return null;
   }
}

function MLRCellsWrite( name, note, arrays )
{
   if ( name === "" )
      return false;
   try
   {
      const folder = MLRCellsFolder();
      if ( !File.directoryExists( folder ) )
         File.createDirectory( folder, true );
      const b = ByteArray.stringToUTF8( JSON.stringify( { format: 1, note, lengths: arrays.map( a => a.length ) } ) + "\n" );
      for ( const a of arrays )
         if ( a.length > 0 )
            b.add( new ByteArray( a ) );
      const file = folder + "/" + name;
      File.writeFile( file + ".part", b );
      if ( File.exists( file ) )
         File.remove( file );
      File.move( file + ".part", file );
      for ( const old of MLRCellsPrune( MLRCellsFiles(), name, MLR_CELLS_KEEP_BYTES, MLRCellsOldest() ) )
         File.remove( folder + "/" + old );
      return true;
   }
   catch ( x )
   {
      return false;
   }
}

/*
 * The files of the store: [ { name, size, time } ].
 */
function MLRCellsFiles()
{
   const list = [];
   const f = new FileFind;
   if ( f.begin( MLRCellsFolder() + "/cells_*.mlr*" ) )
      do
         if ( f.isFile )
            list.push( { name: String( f.name ), size: f.size, time: Number( f.lastModified ) } );
      while ( f.next() );
   f.end();
   return list;
}

/*
 * Which of list to delete when the file name was written: those made before
 * the time oldest, and the oldest beyond keepBytes together; never that one,
 * and never a file that is not the store's.
 */
function MLRCellsPrune( list, name, keepBytes, oldest )
{
   let bytes = 0;
   for ( const f of list )
      if ( f.name === name )
         bytes += f.size;
   const out = [];
   for ( const f of list.filter( q => /^cells_[0-9a-f]{40}\.mlr(\.part)?$/.test( q.name ) && q.name !== name ).sort( ( a, b ) => b.time - a.time ) )
   {
      bytes += f.size;
      if ( bytes > keepBytes || f.time < oldest )
         out.push( f.name );
   }
   return out;
}

#endif   // __MLRCellStore_js

// ----------------------------------------------------------------------------
// EOF MLRCellStore.js - Released 2026-12-29
// ----------------------------------------------------------------------------
