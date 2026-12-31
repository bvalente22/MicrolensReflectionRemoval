// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRImageAccess.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.38
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The PJSR adapter (milestone M8, design sections 6.2 and 6.5): everything
 * that touches View, Image and ImageWindow, so that src/core/ stays free of
 * PJSR.
 *
 *    MLRViewInput( view )                 header, size and history for
 *                                         MLRPlanRun()
 *    MLRReadChannels( image )             whole channels as Float32Array
 *    MLRViewFingerprint( view )           every 64th row (Undo Apply's check)
 *    MLRBuildMapsFromImage( image, f )    MLRMaps from row strips
 *    MLRWriteStrips( view, flags, fn )    a processing session filled strip
 *                                         by strip
 *    MLRNewOutputWindow( ... )            a new window with a unique id
 *    MLRSetJSONProperty( view, id, o )    a storable string property
 *
 * Pixel coordinates: the core puts pixel centres at integers (design 6.2);
 * PJSR's pixel (x, y) covers [x, x+1), so its centre is at x + 0.5. Pixel
 * indices are the same in both: the sample at index y*width + x is pixel
 * (x, y) in both conventions. Only continuous positions differ: core x
 * equals PJSR x - 0.5. MLRCoreToPJSR() and MLRPJSRToCore() convert.
 *
 * Channels: a mono image gives one channel; an RGB image three, in R, G, B
 * order (a debayered OSC master: the core decorrelates them, design 7.8).
 * Other channel counts and CFA data are refused by MLRPlanRun().
 */

#ifndef __MLRImageAccess_js
#define __MLRImageAccess_js

#include <pjsr/UndoFlag.jsh>
#include <pjsr/PropertyType.jsh>
#include <pjsr/PropertyAttribute.jsh>

#define MLR_ACCESS_STRIP_ROWS   256

// ----------------------------------------------------------------------------
// Coordinates
// ----------------------------------------------------------------------------

/*
 * Core position (pixel centres at integers) to PJSR position (pixel
 * centres at +0.5), and back.
 */
function MLRCoreToPJSR( p )
{
   return { x: p.x + 0.5, y: p.y + 0.5 };
}

function MLRPJSRToCore( p )
{
   return { x: p.x - 0.5, y: p.y - 0.5 };
}

// ----------------------------------------------------------------------------
// Header, properties and history
// ----------------------------------------------------------------------------

/*
 * The FITS keywords of a view's window as [ { name, value, comment } ], the
 * raw value text (MLRReadMetadata() strips quotes).
 */
function MLRViewKeywords( view )
{
   const out = [];
   const keywords = view.window.keywords;
   for ( let i = 0; i < keywords.length; ++i )
   {
      const k = keywords[i];
      out.push( { name: k.name.trim(), value: k.value, comment: k.comment } );
   }
   return out;
}

/*
 * The scalar properties of a view as [ { id, value } ]: strings, numbers
 * and Booleans. Vectors, matrices, byte arrays and protected properties are
 * left out (MLRReadMetadata() reads only scalars).
 */
function MLRViewProperties( view )
{
   const out = [];
   const ids = view.properties;
   for ( let i = 0; i < ids.length; ++i )
   {
      const id = ids[i];
      let value = null;
      try
      {
         value = view.propertyValue( id );
      }
      catch ( x )
      {
         continue;
      }
      const t = typeof value;
      if ( t === "string" || t === "number" || t === "boolean" )
         out.push( { id, value } );
   }
   return out;
}

/*
 * The steps of this session that the image still has: PixInsight keeps those that
 * were undone in the same list, behind the others, until the next step is made
 * (D427).
 */
function MLRDoneSteps( view )
{
   const all = view.processing;
   const n = view.historyIndex;
   if ( all === null || all === undefined || !(n < all.length) )
      return all;
   const done = new ProcessContainer;
   for ( let k = 0; k < n; ++k )
      done.add( all[k] );
   return done;
}

/*
 * The process ids of a view's history: the initial processing (as loaded
 * from a file), the processing history, and the PixInsight:ProcessingHistory
 * property text when the view carries one. Duplicates are kept in order.
 */
function MLRViewHistory( view )
{
   const ids = [];
   function FromContainer( pc )
   {
      if ( pc === null || pc === undefined )
         return;
      for ( let j = 0; j < pc.length; ++j )
      {
         try
         {
            ids.push( pc[j].processId() );
         }
         catch ( x )
         {
         }
      }
   }
   FromContainer( view.initialProcessing );
   FromContainer( MLRDoneSteps( view ) );
   if ( view.hasProperty( "PixInsight:ProcessingHistory" ) )
   {
      let text = null;
      try
      {
         text = view.propertyValue( "PixInsight:ProcessingHistory" );
      }
      catch ( x )
      {
      }
      for ( const id of MLRHistoryIdsFromXML( (typeof text === "string") ? text : "" ) )
         ids.push( id );
   }
   return ids;
}

/*
 * The text of a view's processing history with every step's parameters, or
 * null when it has none: the PixInsight:ProcessingHistory property's when
 * the view carries it, else (D298) the initial processing's and the
 * session's own steps as XPSM. PixInsight takes the property away when it
 * opens a file and keeps its steps as the view's initial processing, so on
 * an opened master only the second way finds the integration.
 */
function MLRViewHistoryXML( view )
{
   if ( view.hasProperty( "PixInsight:ProcessingHistory" ) )
      try
      {
         const text = view.propertyValue( "PixInsight:ProcessingHistory" );
         if ( typeof text === "string" && text.length > 0 )
            return text;
      }
      catch ( x )
      {
      }
   const parts = [];
   for ( const steps of [ () => view.initialProcessing, () => MLRDoneSteps( view ) ] )
      try
      {
         const container = steps();
         if ( container !== null && container !== undefined && container.length > 0 )
            parts.push( container.toSource( "XPSM 1.0" ) );
      }
      catch ( x )
      {
      }
   return (parts.length > 0) ? parts.join( "\n" ) : null;
}

/*
 * The headers of the integrated subs (M9b, design 7.1 and R14: the sky
 * orientation of each sub): for each path that still exists, its FITS
 * keywords PIERSIDE, ROTATOR, ROTATANG, DATE-OBS and FOCPOS, read with
 * FileFormatInstance.open() and keywords (headers only, no pixels), at most
 * maxFiles (1000). A file that cannot be read is skipped. M11c (design
 * 7.25, D100): weights, the history's integration weights, are added to the
 * headers as weight when they line up with the paths (equal counts).
 */
function MLRSubHeaders( paths, maxFiles, weights )
{
   const w = (Array.isArray( weights ) && weights.length === paths.length) ? weights : null;
   const out = [];
   const wanted = [ "PIERSIDE", "ROTATOR", "ROTATANG", "DATE-OBS", "FOCPOS" ];
   const limit = (maxFiles > 0) ? maxFiles : 1000;
   for ( let k = 0; k < paths.length && out.length < limit; ++k )
   {
      const path = paths[k];
      try
      {
         if ( !File.exists( path ) )
            continue;
         const format = new FileFormat( File.extractExtension( path ), true/*toRead*/, false/*toWrite*/ );
         const f = new FileFormatInstance( format );
         const d = f.open( path, "verbosity 0" );
         if ( d === null || d.length === 0 )
            continue;
         const h = {};
         const keywords = f.keywords;
         for ( let i = 0; i < keywords.length; ++i )
         {
            const name = String( keywords[i].name ).trim().toUpperCase();
            if ( wanted.indexOf( name ) >= 0 && h[name] === undefined )
               h[name] = keywords[i].strippedValue;
         }
         f.close();
         if ( w !== null && w[k] >= 0 )
            h.weight = w[k];
         out.push( h );
      }
      catch ( x )
      {
      }
   }
   return out;
}

/*
 * The input of MLRPlanRun() for a view: { width, height, channelCount,
 * colour, keywords, properties, history, id }, and since M9b (design 7.1)
 * historyKnown, historyDetail (MLRHistoryDetailFromXML()), fileName and
 * subHeaders (the headers of the files of the last ImageIntegration of the
 * history; options.subHeaders false leaves them out).
 */
function MLRViewInput( view, options )
{
   const image = view.image;
   const history = MLRViewHistory( view );
   const xml = MLRViewHistoryXML( view );
   const detail = MLRHistoryDetailFromXML( (xml !== null) ? xml : "" );
   let fileName = null;
   try
   {
      fileName = view.window.filePath;
   }
   catch ( x )
   {
   }
   const readSubs = options === undefined || options === null || options.subHeaders !== false;
   return {
      id: view.id,
      width: image.width,
      height: image.height,
      channelCount: image.numberOfChannels,
      colour: image.isColor,
      keywords: MLRViewKeywords( view ),
      properties: MLRViewProperties( view ),
      history,
      historyKnown: history.length > 0 || xml !== null,
      historyDetail: detail,
      fileName,
      subHeaders: readSubs ? MLRSubHeadersOf( detail ) : []
   };
}

/*
 * M11c (D100): the headers of a history's integrated subs, with their
 * weights.
 */
function MLRSubHeadersOf( detail )
{
   const inputs = MLRHistoryIntegrationInputs( detail );
   return MLRSubHeaders( inputs.files, 0, inputs.weights );
}

/*
 * M11c (design 7.25, D101): WBPP's log for an image. path: the log file,
 * read whole and then dropped (nothing keeps the path or the text); input:
 * MLRViewInput() of the image. Returns MLRStackingFromLog()'s { ok,
 * stacking, processLog, reason, problems }.
 */
function MLRReadWBPPLog( path, input )
{
   const Refused = reason => ( { ok: false, stacking: null, reason, problems: [] } );
   let text = "";
   try
   {
      if ( !File.exists( path ) )
         return Refused( "the log file does not exist" );
      if ( (new FileInfo( path )).size > MLR_WBPP_LOG_MAX_BYTES )
         return Refused( "the log is larger than 256 MB: not read" );
      text = String( File.readTextFile( path ) );
   }
   catch ( x )
   {
      return Refused( "the log could not be read" );
   }
   const inputs = MLRImageIntegrationInputs( input );
   let filter = null;
   // D361: what ties WBPP's process log to the image
   let exposureS = 0;
   for ( const k of (input.keywords || []) )
      if ( /^(EXPTIME|EXPOSURE)$/i.test( k.name ) && !(exposureS > 0) )
         exposureS = parseFloat( String( k.value ).replace( /'/g, "" ) ) || 0;
   try
   {
      filter = MLRReadMetadata( input.keywords || [], input.properties || [] ).filterName;
   }
   catch ( x )
   {
   }
   return MLRStackingFromLog( text, { files: inputs.files, weights: inputs.weights, frames: inputs.frames, filter, exposureS,
                                      name: input.fileName || "", width: input.width, height: input.height } );
}

// ----------------------------------------------------------------------------
// Pixels
// ----------------------------------------------------------------------------

/*
 * Every channel of an image as a whole Float32Array (row-major), in [0, 1]
 * for integer images. Sirius: 3 x 243 MB.
 */
function MLRReadChannels( image )
{
   const channels = [];
   for ( let c = 0; c < image.numberOfChannels; ++c )
   {
      MLRHeartbeat( "read" );
      channels.push( image.toFloat32Array( 0, 0, image.width, image.height, c ) );
   }
   return channels;
}

/*
 * M12 (design 7.38, D267): every step-th row (64) of each channel of a
 * view's image, as a list of Float32Arrays: what Undo Apply compares to see
 * that the image is as it was before the write.
 */
#define MLR_ACCESS_FINGERPRINT_STEP 64

function MLRViewFingerprint( view, step )
{
   const image = view.image;
   const s = (step > 0) ? step : MLR_ACCESS_FINGERPRINT_STEP;
   const rows = [];
   for ( let c = 0; c < image.numberOfChannels; ++c )
      for ( let y = 0; y < image.height; y += s )
         rows.push( image.toFloat32Array( 0, y, image.width, y + 1, c ) );
   return rows;
}

/*
 * True when two fingerprints hold the same samples (NaN equal to NaN).
 */
function MLRFingerprintsEqual( a, b )
{
   if ( a === null || b === null || a.length !== b.length )
      return false;
   for ( let k = 0; k < a.length; ++k )
   {
      if ( a[k].length !== b[k].length )
         return false;
      for ( let i = 0; i < a[k].length; ++i )
         if ( a[k][i] !== b[k][i] && !(a[k][i] !== a[k][i] && b[k][i] !== b[k][i]) )
            return false;
   }
   return true;
}

/*
 * One strip of rows y0 ... y0 + rows - 1 of every channel.
 */
function MLRReadStrip( image, y0, rows )
{
   const strip = [];
   for ( let c = 0; c < image.numberOfChannels; ++c )
      strip.push( image.toFloat32Array( 0, y0, image.width, y0 + rows, c ) );
   return strip;
}

/*
 * MLRMaps at factor f built from row strips of the image (design 6.5: bulk
 * strip access into MLRMapBuilder.addStrip()). options: those of
 * MLRMapBuilder, plus stripRows (256).
 */
function MLRBuildMapsFromImage( image, factor, options )
{
   const W = image.width;
   const H = image.height;
   const nc = image.numberOfChannels;
   const stripRows = (options !== undefined && options !== null && options.stripRows > 0) ?
                     options.stripRows : MLR_ACCESS_STRIP_ROWS;
   const builder = new MLRMapBuilder( W, H, nc, factor, options );
   for ( let y0 = 0; y0 < H; y0 += stripRows )
   {
      MLRHeartbeat( "maps" );
      const rows = Math.min( stripRows, H - y0 );
      for ( let c = 0; c < nc; ++c )
         builder.addStrip( c, image.toFloat32Array( 0, y0, W, y0 + rows, c ), y0, rows );
   }
   return builder.finish();
}

/*
 * Fills a view's image strip by strip inside one processing session:
 * fn( y0, rows ) returns one array per channel (rows x width each). flags:
 * UndoFlag_PixelData for one undoable history step (an in-place correction),
 * UndoFlag_NoSwapFile for a new window. The session is cancelled if fn
 * throws. options: stripRows (256), channels (the indices fn's arrays map
 * to; default every channel of the image).
 */
function MLRWriteStrips( view, flags, fn, options )
{
   const image0 = view.image;
   const W = image0.width;
   const H = image0.height;
   const stripRows = (options !== undefined && options !== null && options.stripRows > 0) ?
                     options.stripRows : MLR_ACCESS_STRIP_ROWS;
   const channelList = (options !== undefined && options !== null && options.channels !== undefined) ?
                       options.channels : null;
   view.beginProcess( flags );
   let done = false;
   try
   {
      const image = view.image;
      for ( let y0 = 0; y0 < H; y0 += stripRows )
      {
         MLRHeartbeat( "write" );
         const rows = Math.min( stripRows, H - y0 );
         const strip = fn( y0, rows );
         for ( let k = 0; k < strip.length; ++k )
         {
            const c = (channelList !== null) ? channelList[k] : k;
            image.setSamples( strip[k], 0, y0, W, y0 + rows, c );
         }
      }
      done = true;
   }
   finally
   {
      if ( done )
         view.endProcess();
      else
         view.cancelProcess();
   }
}

// ----------------------------------------------------------------------------
// Windows and properties
// ----------------------------------------------------------------------------

/*
 * A valid image identifier from text: letters, digits and '_', not starting
 * with a digit.
 */
function MLRValidImageId( text )
{
   let id = String( text ).replace( /[^A-Za-z0-9_]/g, "_" );
   if ( id.length === 0 || /^[0-9]/.test( id ) )
      id = "_" + id;
   return id;
}

/*
 * A window identifier not used by any open window: base, else base_1,
 * base_2, ... (design 7.10: ids are made unique by the adapter).
 */
function MLRUniqueWindowId( base )
{
   const id0 = MLRValidImageId( base );
   if ( ImageWindow.windowById( id0 ).isNull )
      return id0;
   for ( let k = 1; ; ++k )
   {
      const id = id0 + "_" + k;
      if ( ImageWindow.windowById( id ).isNull )
         return id;
   }
}

/*
 * A new hidden image window: width x height, channelCount channels (3 is
 * RGB), bitsPerSample (32) and floatSample (true), with a unique id from
 * base. The caller fills it (MLRWriteStrips() with UndoFlag_NoSwapFile) and
 * shows it.
 */
function MLRNewOutputWindow( width, height, channelCount, base, bitsPerSample, floatSample )
{
   const bits = (bitsPerSample > 0) ? bitsPerSample : 32;
   const isFloat = (floatSample === undefined) ? true : floatSample;
   const id = MLRUniqueWindowId( base );
   const w = new ImageWindow( width, height, channelCount, bits, isFloat, channelCount >= 3, id );
   if ( w.mainView.id !== id )
      w.mainView.id = id;
   return w;
}

/*
 * Copies the FITS keywords and the scalar, non-reserved XISF properties of
 * a source view to a target view (the corrected image keeps its metadata). The
 * astrometric solution goes as a whole or not at all (MLRWriteCorrected()): its
 * scalars alone are none.
 */
function MLRCopyMetadata( fromView, toView )
{
   toView.window.keywords = fromView.window.keywords;
   for ( const p of MLRViewProperties( fromView ) )
   {
      if ( /^(PixInsight|PCL|XISF|AstrometricSolution):/.test( p.id ) || p.id.indexOf( ":" ) < 0 )
         continue;
      try
      {
         toView.setPropertyValue( p.id, p.value );
      }
      catch ( x )
      {
      }
   }
}

/*
 * Stores an object as a storable, permanent JSON string property (MLR:*,
 * design 7.10).
 */
function MLRSetJSONProperty( view, id, object )
{
   view.setPropertyValue( id, JSON.stringify( object ), PropertyType_String,
                          PropertyAttribute_Storable | PropertyAttribute_Permanent );
}

/*
 * The object of such a property, or null.
 */
function MLRJSONProperty( view, id )
{
   try
   {
      return view.hasProperty( id ) ? JSON.parse( String( view.propertyValue( id ) ) ) : null;
   }
   catch ( x )
   {
      return null;
   }
}

/*
 * Stores a number as a storable, permanent Float64 property.
 */
function MLRSetNumberProperty( view, id, value )
{
   view.setPropertyValue( id, value, PropertyType_Float64,
                          PropertyAttribute_Storable | PropertyAttribute_Permanent );
}

/*
 * Saves a window as an uncompressed XISF file without any dialog (the local
 * harness reads it in Node). Returns true on success.
 */
function MLRSaveWindowXISF( window, filePath )
{
   return window.saveAs( filePath, false/*queryOptions*/, false/*allowMessages*/, false/*strict*/,
                         false/*verifyOverwrite*/, "properties fits-keywords no-compress-data" );
}

#endif   // __MLRImageAccess_js

// ----------------------------------------------------------------------------
// EOF MLRImageAccess.js - Released 2026-12-31
