// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRPlan.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.32
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The run plan of a headless session (milestone M8): from an image's header
 * (FITS keywords and XISF properties), its size and channel count, its
 * processing history and the profiles, the options of MLRRunPipeline()
 * (design sections 3, 6.3, 7.1 and 7.12).
 *
 *    plan = MLRPlanRun( input, options )
 *
 * The PJSR adapter (src/pi/MLRImageAccess.js) gathers the input; the plan
 * itself touches nothing in PJSR, so the Node suite tests it and the local
 * harness can reproduce a PixInsight run.
 *
 * Choices made where the design leaves room (reported with M8):
 *
 * - Camera: an instrument-name match (MLRMatchCameraProfile()). Without one,
 *   the camera of the matched optical train when it is among the pitch and
 *   CFA candidates (method "train"). The Sirius master names only the driver
 *   ('ASI Camera (1)'); its train is matched by focal length.
 * - Optical train: by focal length, among trains of that camera (or any).
 * - Fit factor bF: 8 (design 7.2), or options.factor.
 * - Narrowband: s = lambda/p from the filter table or the train's filter
 *   entry. Broadband and no filter: s is fitted.
 * - Sensor frame: with WBPPCROP and a camera sensor size, the sensor's
 *   pixel array in image coordinates; without a crop but with a sensor size
 *   equal to the image (full frame), the image itself; otherwise the
 *   pipeline's default (the image grown by 10 %). sensorOrigin is the crop
 *   origin, or (0, 0) for a full frame.
 * - Seeds: every lattice reflector of MLRSeedReflectors() (profiles) and of
 *   the train's saved results for this filter and binning is a lattice seed
 *   { K, s, source }; seeds are ranked against the scan (MLRFitLattice()),
 *   never trusted. options.profileSeeds = false leaves them out.
 * - A CFA image that is not debayered (one channel with BAYERPAT) is not a
 *   v1 input: the plan is not ready.
 * - A missing focal ratio is not fatal (the disc radius is then seeded from
 *   K alone) but is reported; a missing pitch or sampling is.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRPlan_js
#define __MLRPlan_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"
#include "MLRMetadata.js"
#include "MLRWBPPLog.js"
#include "MLRExclusion.js"

#define MLR_PLAN_FIT_FACTOR   8

/*
 * The process ids in a processing-history XML text (the XISF property
 * PixInsight:ProcessingHistory): the class attribute of every <instance>
 * element, in order.
 */
function MLRHistoryIdsFromXML( text )
{
   const ids = [];
   if ( typeof text !== "string" )
      return ids;
   const re = /<instance\b[^>]*\bclass\s*=\s*"([^"]+)"/g;
   for ( let m = re.exec( text ); m !== null; m = re.exec( text ) )
      ids.push( m[1] );
   return ids;
}

/*
 * The process instances of a processing-history XML text with their scalar
 * parameters and tables (M9b, design 7.1): [ { id, parameters: { name:
 * value }, tables: { name: [ [ cell values ] ] } } ], in order. Stage 0
 * reads StarAlignment's distortionCorrection and ImageIntegration's images
 * table (its input files) from it. A ProcessContainer is not a step (D298):
 * the steps inside it are listed, as those of the text PixInsight gives for
 * a view's initial processing.
 */
function MLRHistoryDetailFromXML( text )
{
   const out = [];
   if ( typeof text !== "string" )
      return out;
   const unescape = v => v.replace( /&quot;/g, "\"" ).replace( /&apos;/g, "'" ).replace( /&lt;/g, "<" )
                          .replace( /&gt;/g, ">" ).replace( /&amp;/g, "&" );
   const inst = /<instance\b[^>]*\bclass\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/instance>/g;
   const steps = text.replace( /<instance\b[^>]*\bclass\s*=\s*"ProcessContainer"[^>]*>/g, "" );
   for ( let m = inst.exec( steps ); m !== null; m = inst.exec( steps ) )
   {
      const body = m[2];
      const parameters = {};
      const tables = {};
      // M11c (design 7.25, D100): the cell ids of each table's first row
      const columns = {};
      // tables first, then the scalar parameters outside them
      const tab = /<table\b[^>]*\bid\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/table>/g;
      let rest = body;
      for ( let t = tab.exec( body ); t !== null; t = tab.exec( body ) )
      {
         const rows = [];
         const tr = /<tr\b[^>]*>([\s\S]*?)<\/tr>/g;
         for ( let r = tr.exec( t[2] ); r !== null; r = tr.exec( t[2] ) )
         {
            // M11c (D100): a cell is its value attribute, or else its
            // element text (PixInsight writes a text cell as <td id="path">
            // ...</td>, a number or a flag as <td id="enabled" value="true"/>)
            const cells = [];
            const ids = [];
            const td = /<td\b([^>]*?)(?:\/>|>([\s\S]*?)<\/td>)/g;
            for ( let c = td.exec( r[1] ); c !== null; c = td.exec( r[1] ) )
            {
               const value = /\bvalue\s*=\s*"([^"]*)"/.exec( c[1] );
               const id = /\bid\s*=\s*"([^"]*)"/.exec( c[1] );
               cells.push( unescape( (value !== null) ? value[1] : (c[2] || "").trim() ) );
               ids.push( (id !== null) ? id[1] : "" );
            }
            if ( rows.length === 0 )
               columns[t[1]] = ids;
            rows.push( cells );
         }
         tables[t[1]] = rows;
         rest = rest.replace( t[0], "" );
      }
      const par = /<parameter\b[^>]*\bid\s*=\s*"([^"]+)"[^>]*\bvalue\s*=\s*"([^"]*)"/g;
      for ( let q = par.exec( rest ); q !== null; q = par.exec( rest ) )
         parameters[q[1]] = unescape( q[2] );
      // D375: a text parameter is the element's own text (PixelMath's
      // expressions)
      const words = /<parameter\b[^>]*\bid\s*=\s*"([^"]+)"[^>\/]*>([^<]*)<\/parameter>/g;
      for ( let q = words.exec( rest ); q !== null; q = words.exec( rest ) )
         if ( parameters[q[1]] === undefined )
            parameters[q[1]] = unescape( q[2] );
      out.push( { id: m[1], parameters, tables, columns } );
   }
   return out;
}

/*
 * The input files of the last ImageIntegration instance of a history
 * detail (MLRHistoryDetailFromXML()): the enabled rows of its images table
 * (enabled, path, ...), as paths. Empty when there is none.
 */
function MLRHistoryIntegrationFiles( detail )
{
   for ( let k = (detail || []).length - 1; k >= 0; --k )
   {
      const d = detail[k];
      if ( d.id !== "ImageIntegration" || d.tables === undefined || d.tables.images === undefined )
         continue;
      // the columns by their ids when the history gives them (D100)
      const cols = (d.columns !== undefined && d.columns !== null) ? d.columns.images : undefined;
      const iEnabled = (cols !== undefined && cols.indexOf( "enabled" ) >= 0) ? cols.indexOf( "enabled" ) : 0;
      const iPath = (cols !== undefined && cols.indexOf( "path" ) >= 0) ? cols.indexOf( "path" ) : 1;
      const files = [];
      for ( const row of d.tables.images )
         if ( row.length > Math.max( iEnabled, iPath ) && String( row[iEnabled] ).toLowerCase() !== "false" && row[iPath].length > 0 )
            files.push( row[iPath] );
      return files;
   }
   return [];
}

/*
 * M11c (design 7.25, D100): the inputs of the last ImageIntegration of a
 * history detail: { files: the enabled rows of its images table, weights:
 * the column weightRK of its imageData table (empty without one) }. With
 * subs left out by weight, images has every row and imageData only the
 * integrated ones: the two line up by position only when their counts are
 * equal.
 */
function MLRHistoryIntegrationInputs( detail )
{
   const files = MLRHistoryIntegrationFiles( detail );
   for ( let k = (detail || []).length - 1; k >= 0; --k )
   {
      const d = detail[k];
      if ( d.id !== "ImageIntegration" || d.tables === undefined )
         continue;
      const weights = [];
      const rows = d.tables.imageData;
      if ( rows !== undefined )
      {
         const cols = (d.columns !== undefined && d.columns !== null) ? d.columns.imageData : undefined;
         const iw = (cols !== undefined && cols.indexOf( "weightRK" ) >= 0) ? cols.indexOf( "weightRK" ) : 0;
         for ( const row of rows )
         {
            const w = Number( row[iw] );
            if ( isFinite( w ) )
               weights.push( w );
         }
      }
      return { files, weights };
   }
   return { files, weights: [] };
}

/*
 * D361: what the FITS history of a master tells of its last integration, as
 * ImageIntegration (or DrizzleIntegration) writes it into HISTORY keywords ([ { name, value, comment
 * } ]): { frames (numberOfImages, 0 when not said), weights }. The masters of
 * earlier versions of WBPP have only this: no file names.
 */
function MLRKeywordIntegrationInputs( keywords )
{
   let frames = 0;
   let weights = [];
   for ( const k of (keywords || []) )
   {
      if ( String( k.name ).trim().toUpperCase() !== "HISTORY" )
         continue;
      const t = String( k.value || "" ) + " " + String( k.comment || "" );
      let m = /(ImageIntegration|DrizzleIntegration)\.numberOfImages:\s*(\d+)/.exec( t );
      if ( m !== null )
      {
         // (a later integration starts its list again)
         frames = Number( m[2] );
         weights = [];
         continue;
      }
      m = /ImageIntegration\.imageWeights_(\d+):\s*([-+0-9.eE]+)/.exec( t );
      if ( m !== null && isFinite( Number( m[2] ) ) )
         weights[Number( m[1] )] = Number( m[2] );
   }
   let n = 0;
   for ( let i = 0; i < weights.length; ++i )
      if ( weights[i] !== undefined )
         ++n;
   return { frames, weights: (n > 0 && n === weights.length && (frames === 0 || n === frames)) ? weights : [] };
}

/*
 * D361: the last integration of an image (MLRPlanRun()'s input): the files and
 * weights of its processing history, else the weights of its FITS history.
 * { files, weights, frames }.
 */
function MLRImageIntegrationInputs( input )
{
   const h = MLRHistoryIntegrationInputs( input.historyDetail || [] );
   const k = MLRKeywordIntegrationInputs( input.keywords );
   const weights = (h.weights.length > 0 || h.files.length > 0) ? h.weights : k.weights;
   return { files: h.files, weights, frames: Math.max( weights.length, h.files.length ) || k.frames };
}

/*
 * Lattice seeds { K, s, source } from a reflector list (MLRSeedReflectors()
 * or saved results): every reflector with a lattice and a height.
 */
function MLRPlanSeedsFromReflectors( reflectors, sImgUm, label )
{
   const seeds = [];
   for ( const r of reflectors )
   {
      if ( r === null || typeof r !== "object" || r.lattice === null || r.lattice === undefined )
         continue;
      let K = NaN;
      if ( r.hMm > 0 )
         K = MLRPlateConstant( r.hMm, sImgUm );
      else if ( r.lattice.S > 0 && r.lattice.s > 0 )
         K = MLRPlateConstantFromSpacing( r.lattice.S, r.lattice.s );
      if ( !(K > 0) )
         continue;
      const seed = { K, source: label + " " + r.id };
      if ( r.lattice.s > 0 )
         seed.s = r.lattice.s;
      seeds.push( seed );
   }
   return seeds;
}

/*
 * M11j (design 7.30, D159): the vane angles of another filter's saved
 * result of a train: the first record by sorted key, other than ownKey, any
 * binning, whose first lattice has vanesDeg, whose pier side is compatible
 * with the image's (imagePier: "east", "west" or null) and whose pitch, when
 * saved, is the image's. Returns { anglesDeg, filter, key } or null.
 */
function MLRPlanVanesAny( train, ownKey, imagePier, pitchUm )
{
   for ( const key of Object.keys( train.results || {} ).sort() )
   {
      const r = train.results[key];
      if ( key === ownKey || r === undefined || r === null || (r.lattices || []).length === 0 ||
           !Array.isArray( r.lattices[0].vanesDeg ) || r.lattices[0].vanesDeg.length === 0 )
         continue;
      const side = (r.patternOffset !== undefined && r.patternOffset !== null) ? r.patternOffset.pierSide : null;
      if ( (side === "east" || side === "west") && imagePier !== null && side !== imagePier )
         continue;
      const sv = (r.saved !== undefined && r.saved !== null) ? r.saved : null;
      if ( sv !== null && sv.pitchUm > 0 && pitchUm > 0 && Math.abs( sv.pitchUm - pitchUm ) > MLR_PITCH_MATCH_TOLERANCE*pitchUm )
         continue;
      return { anglesDeg: r.lattices[0].vanesDeg.slice(), filter: key.split( "|" )[0], key };
   }
   return null;
}

/*
 * M11r (design 7.35, D237): does the telescope have spider vanes? train:
 * the optical train or null; obstructionFrom: MLRMakeInstrument()'s
 * sources.obstruction ("user", "train:<id>" or "default"); obstruction:
 * the instrument's. The train's vanes when it says; else by the optic: yes
 * for a reflector (an obstruction above 0, typed or the train's), no for a
 * refractor (an obstruction of 0, typed or the train's), and yes when the
 * optic is unknown (the search as before M11r). Returns { answer, from:
 * "profile" | "optic" | "unknown", text } with text as the plan's summary
 * gives it ("no (refractor)", "yes (profile)", ...).
 */
function MLRPlanVanesRule( train, obstructionFrom, obstruction )
{
   let answer = true;
   let from = "unknown";
   let why = "optic unknown";
   if ( train !== null && train !== undefined && (train.vanes === true || train.vanes === false) )
   {
      answer = train.vanes;
      from = "profile";
      why = "profile";
   }
   else if ( obstructionFrom !== "default" && obstructionFrom !== undefined )
   {
      answer = obstruction > 0;
      from = "optic";
      why = answer ? "reflector" : "refractor";
   }
   return { answer, from, text: (answer ? "yes" : "no") + " (" + why + ")" };
}

/*
 * The run plan (see the file header).
 *
 * input:   { width, height, channelCount, keywords: [ { name, value } ],
 *            properties: [ { id, value } ], history: [ process ids ] }
 * options: cameras (MLRSeedCameraProfiles()), trains
 *          (MLRSeedOpticalTrains()), cameraId, trainId (choose by id),
 *          pitchUm, focalRatio, obstruction (user values, which win),
 *          resampleScale (1), pixelSizeIncludesBinning (true), factor (8),
 *          stacking (M11c: MLRStacking of the image's WBPP log, used only
 *          when its key is this image's history's), profileSeeds (true),
 *          savedResults (true: M11b, the train's saved
 *          fit seeds the run, design 7.23 D77), exclusion (M11g, D133:
 *          { areas: [ [ x0, y0, x1, y1 ] ] } left out of the search, at most
 *          8; checked and clipped by MLRExclusionNormalize(), which throws
 *          on a bad one), nebulaRetry (M11g, D135: false turns the automatic
 *          area of the retry off), outputs (MLRRunPipeline() outputs),
 *          pipeline (further MLRRunPipeline() options, merged last)
 * Returns { ready, problems: [ text ], warnings: [ text ], metadata, filter,
 *           camera, cameraMethod, train, trainMethod, instrument,
 *           instrumentSources, missing, sImgUm, sensorSize, pipeline
 *           (the options of MLRRunPipeline()), summary (JSON-able),
 *           vanesRule (M11r: { answer, from }, MLRPlanVanesRule()) }.
 *
 * M11r (D237): when the telescope has no vanes, pipeline.findVanes is false
 * (and absent otherwise); summary.vanesRule is the answer as text.
 */
function MLRPlanRun( input, options )
{
   const width = input.width;
   const height = input.height;
   const channelCount = input.channelCount;
   const problems = [];
   const cameras = MLROption( options, "cameras", null ) || MLRSeedCameraProfiles();
   const trains = MLROption( options, "trains", null ) || MLRSeedOpticalTrains();
   const metadata = MLRReadMetadata( input.keywords || [], input.properties || [], {
      imageWidth: width, imageHeight: height,
      resampleScale: MLROption( options, "resampleScale", 1 ),
      pixelSizeIncludesBinning: MLROption( options, "pixelSizeIncludesBinning", true ) } );
   const warnings = metadata.warnings.slice();

   // camera and optical train
   let camera = null;
   let cameraMethod = "none";
   const cameraId = MLROption( options, "cameraId", null );
   const cameraMatch = MLRMatchCameraProfile( cameras, metadata );
   if ( cameraId !== null )
   {
      camera = cameras.find( c => c.id === cameraId ) || null;
      cameraMethod = (camera !== null) ? "user" : "none";
      if ( camera === null )
         warnings.push( "no camera profile with id " + cameraId );
   }
   else if ( cameraMatch.profile !== null )
   {
      camera = cameraMatch.profile;
      cameraMethod = "instrument";
   }
   let train = null;
   let trainMethod = "none";
   const trainId = MLROption( options, "trainId", null );
   if ( trainId === "none" )
      // M11b: the user chose no telescope profile
      trainMethod = "user";
   else if ( trainId !== null )
   {
      train = trains.find( t => t.id === trainId ) || null;
      trainMethod = (train !== null) ? "user" : "none";
      if ( train === null )
         warnings.push( "no optical train with id " + trainId );
   }
   else
   {
      const m = MLRMatchOpticalTrain( trains, (camera !== null) ? camera.id : null, metadata );
      train = m.train;
      trainMethod = m.method;
   }
   if ( camera === null && train !== null && train.cameraId !== null &&
        cameraMatch.candidates.indexOf( train.cameraId ) >= 0 )
   {
      camera = cameras.find( c => c.id === train.cameraId ) || null;
      if ( camera !== null )
         cameraMethod = "train";
   }

   // instrument
   const made = MLRMakeInstrument( metadata, camera, train, {
      imageWidth: width, imageHeight: height,
      resampleScale: MLROption( options, "resampleScale", 1 ),
      pitchUm: MLROption( options, "pitchUm", null ),
      focalRatio: MLROption( options, "focalRatio", null ),
      obstruction: MLROption( options, "obstruction", null ) } );
   for ( const w of made.warnings )
      if ( warnings.indexOf( w ) < 0 )
         warnings.push( w );
   const instrument = made.instrument;
   if ( !(instrument.pitchUm > 0) )
      problems.push( "the pixel pitch is unknown: give it, or a camera profile" );
   const sImgUm = (instrument.pitchUm > 0) ?
                  MLRImageSampling( instrument.pitchUm, instrument.binning, instrument.resampleScale ) : NaN;
   // M11b (design 7.23, D77): the train's saved fit for this filter and
   // binning, when its pitch is this image's; it seeds and nothing else
   const savedKey = MLRTrainResultKey( metadata.filterName, instrument.binning );
   const savedOn = MLROption( options, "savedResults", true ) !== false;
   let saved = null;
   let savedScale = 1;
   // R25: a record of another pixel size is ignored whole, its offset too
   let savedRefused = false;
   if ( savedOn && train !== null && train.results[savedKey] !== undefined && sImgUm > 0 )
   {
      const r = train.results[savedKey];
      const sv = (r.saved !== undefined && r.saved !== null) ? r.saved : null;
      if ( sv !== null && sv.pitchUm > 0 && instrument.pitchUm > 0 &&
           Math.abs( sv.pitchUm - instrument.pitchUm ) > MLR_PITCH_MATCH_TOLERANCE*instrument.pitchUm )
      {
         savedRefused = true;
         warnings.push( "the saved results of " + train.name + " are for another pixel size: they are not used" );
      }
      else if ( (r.lattices || []).length > 0 || (r.ghosts || []).length > 0 )
      {
         saved = r;
         savedScale = (sv !== null && sv.sImgUm > 0) ? sv.sImgUm/sImgUm : 1;
      }
   }
   // the focal ratio of the saved pattern, K/( 2 discRadius ), when the
   // header, the Telescope row and the train give none
   let focalFrom = made.sources.focalRatio || "none";
   if ( !(instrument.focalRatio > 0) && saved !== null && (saved.lattices || []).length > 0 &&
        saved.lattices[0].K > 0 && saved.lattices[0].discRadius > 0 )
   {
      instrument.focalRatio = saved.lattices[0].K/(2*saved.lattices[0].discRadius);
      made.sources.focalRatio = "profile";
      focalFrom = "profile";
   }
   if ( !(instrument.focalRatio > 0) )
      warnings.push( "the focal ratio is unknown: the disc radius is seeded from the lattice scale alone" );
   if ( metadata.cfa !== null && channelCount === 1 )
      problems.push( "the image is CFA (not debayered) data, which v1 does not process" );
   if ( !(channelCount === 1 || channelCount === 3) )
      problems.push( "the image has " + channelCount + " channels; v1 needs one (mono) or three (RGB)" );

   // filter
   const filter = MLRLookupFilter( metadata.filterName, (train !== null) ? train.filters : null );
   let s = 0;
   if ( filter.kind === "narrowband" && filter.lambdaNm > 0 && instrument.pitchUm > 0 )
      s = MLRGratingSine( filter.lambdaNm/1000, instrument.pitchUm );
   if ( filter.kind === "unknown" && metadata.filterName !== null )
      warnings.push( "unknown filter '" + metadata.filterName + "': treated as broadband (s is fitted)" );
   const filterId = (filter.id !== null) ? filter.id : ((metadata.filterName !== null) ? metadata.filterName : "");

   // sensor frame
   const binning = instrument.binning;
   let sensorFrame = null;
   let sensorOrigin = null;
   let sensorSize = { width, height };
   const hasSensor = camera !== null && camera.sensor.widthPx > 0 && camera.sensor.heightPx > 0;
   if ( hasSensor )
   {
      const sw = Math.floor( camera.sensor.widthPx/binning );
      const sh = Math.floor( camera.sensor.heightPx/binning );
      if ( metadata.crop !== null )
      {
         sensorFrame = { x0: -metadata.crop.x0, y0: -metadata.crop.y0,
                         x1: sw - 1 - metadata.crop.x0, y1: sh - 1 - metadata.crop.y0 };
         sensorOrigin = { x: metadata.crop.x0, y: metadata.crop.y0 };
         sensorSize = { width: sw, height: sh };
      }
      else if ( sw === width && sh === height )
      {
         sensorFrame = { x0: 0, y0: 0, x1: width - 1, y1: height - 1 };
         sensorOrigin = { x: 0, y: 0 };
         sensorSize = { width: sw, height: sh };
      }
   }

   // seeds from the profiles and the train's saved results
   const latticeSeeds = [];
   if ( MLROption( options, "profileSeeds", true ) && sImgUm > 0 )
   {
      for ( const seed of MLRPlanSeedsFromReflectors( MLRSeedReflectors( instrument, camera, train, filter ), sImgUm, "profile" ) )
         latticeSeeds.push( seed );
      if ( train !== null )
      {
         const saved = train.results[MLRTrainResultKey( metadata.filterName, binning )];
         if ( saved !== undefined )
            for ( const seed of MLRPlanSeedsFromReflectors( saved.reflectors, sImgUm, "saved" ) )
               latticeSeeds.push( seed );
      }
   }
   // M11b (D77): the saved lattices as ranked seeds, K scaled by the
   // sampling (the scan still runs in full); the ghosts as places to look
   const ghostSeeds = [];
   if ( saved !== null )
   {
      const label = "saved " + train.id + " " + ((filter.id !== null) ? filter.id : (metadata.filterName || "none"));
      for ( const L of (saved.lattices || []) )
      {
         const seed = { K: L.K*savedScale, source: label };
         if ( !L.sFixed && L.s > 0 )
            seed.s = L.s;
         latticeSeeds.push( seed );
      }
      // R25: a saved ghost seeds the ghost search only on request
      // (savedGhostSeeds): a wrong record's seeds changed which ghosts were
      // removed on Sirius, and no sample in hand tests a right one
      if ( MLROption( options, "savedGhostSeeds", false ) === true )
         for ( const g of (saved.ghosts || []) )
            ghostSeeds.push( { R: g.radius*savedScale, offset: g.offset.slice(), epsilon: g.epsilon,
                               edgeWidth: g.edgeWidth*savedScale, source: label } );
   }
   // the image's pier side from its header (PIERSIDE), for the saved offset
   let imagePier = null;
   for ( const k of (input.keywords || []) )
      if ( String( k.name ).toUpperCase() === "PIERSIDE" )
      {
         const v = String( MLRKeywordText( k.value ) || "" ).toLowerCase();
         imagePier = (v.indexOf( "east" ) >= 0) ? "east" : ((v.indexOf( "west" ) >= 0) ? "west" : null);
      }
   let patternOffset = null;
   let fieldMeasurements = [];
   if ( train !== null && savedOn && !savedRefused )
   {
      const r = train.results[MLRTrainResultKey( metadata.filterName, binning )];
      if ( r !== undefined && r.patternOffset !== undefined && r.patternOffset !== null )
      {
         // left out when its pier side and the image's are known and differ
         const side = r.patternOffset.pierSide;
         if ( (side === "east" || side === "west") && imagePier !== null && side !== imagePier )
            warnings.push( "the saved pattern offset of " + train.name + " is for the other side of the meridian: not used" );
         else
            patternOffset = r.patternOffset;
      }
      fieldMeasurements = train.fieldMap.measurements.slice();
   }
   // M11h (design 7.29, D143): the saved offset of another filter of the
   // train at this binning and pier side (the first by key), for a marked
   // fit's reference point when this filter has none
   let patternOffsetAny = null;
   if ( train !== null && savedOn && !savedRefused && patternOffset === null )
   {
      const own = MLRTrainResultKey( metadata.filterName, binning );
      const bin = "|bin" + ((binning > 0) ? binning : 1);
      for ( const key of Object.keys( train.results ).sort() )
      {
         const r = train.results[key];
         if ( key === own || key.slice( -bin.length ) !== bin || r === undefined || r === null ||
              r.patternOffset === undefined || r.patternOffset === null )
            continue;
         const side = r.patternOffset.pierSide;
         if ( (side === "east" || side === "west") && imagePier !== null && side !== imagePier )
            continue;
         patternOffsetAny = r.patternOffset;
         break;
      }
   }

   const pipeline = {
      factor: MLROption( options, "factor", MLR_PLAN_FIT_FACTOR ),
      pitchUm: instrument.pitchUm,
      sImgUm,
      focalRatio: (instrument.focalRatio > 0) ? instrument.focalRatio : 0,
      obstruction: instrument.obstruction,
      filter: filterId,
      sensorCentre: (instrument.sensorCentre !== null) ? instrument.sensorCentre :
                    { x: (width - 1)/2, y: (height - 1)/2 },
      sensorSize,
      history: (input.history || []).slice(),
      // stage 0 of M9b (design 7.1): the header, the history's detail, the
      // file name and the headers of the integrated subs
      historyKnown: input.historyKnown === true || (input.history || []).length > 0,
      historyDetail: (input.historyDetail || []).slice(),
      keywords: (input.keywords || []).slice(),
      fileName: (input.fileName !== undefined) ? input.fileName : null,
      subHeaders: (input.subHeaders || []).slice(),
      latticeSeeds,
      fieldMeasurements,
      patternOffset,
      outputs: MLROption( options, "outputs", { corrected: true, mask: null, grid: false } )
   };
   if ( s > 0 )
      pipeline.s = s;
   if ( patternOffsetAny !== null )
      pipeline.patternOffsetAny = patternOffsetAny;
   // R17 (owner, 2026-11-30): no train and no user value for the
   // obstruction: the lattice fit decides between rings and filled discs
   if ( made.sources.obstruction === "default" )
   {
      pipeline.obstructionUnknown = true;
      warnings.push( "the telescope's central obstruction is not known: the fit decides between ring-shaped and " +
                     "filled reflections (set the telescope type to skip this)" );
   }
   if ( train !== null && train.spiderAnglesDeg.length > 0 )
      pipeline.vanes = { anglesDeg: train.spiderAnglesDeg.slice() };
   else if ( saved !== null && train.obstruction > 0 && (saved.lattices || []).length > 0 &&
             Array.isArray( saved.lattices[0].vanesDeg ) && saved.lattices[0].vanesDeg.length > 0 )
      // M11b (D77): the saved vane angles as seeds when the train has none
      pipeline.vanes = { anglesDeg: saved.lattices[0].vanesDeg.slice() };
   // M11j (design 7.30, D159): another filter's saved vane angles, when this
   // filter's record has none (vanesAny false: not looked for)
   let vanesFrom = null;
   if ( pipeline.vanes === undefined && train !== null && savedOn && !savedRefused && train.obstruction > 0 &&
        MLROption( options, "vanesAny", true ) !== false )
   {
      const any = MLRPlanVanesAny( train, savedKey, imagePier, instrument.pitchUm );
      if ( any !== null )
      {
         pipeline.vanes = { anglesDeg: any.anglesDeg };
         vanesFrom = "the saved " + any.filter + " result";
      }
   }
   if ( ghostSeeds.length > 0 )
      pipeline.ghostSeeds = ghostSeeds;
   // M11r (design 7.35, D237): no vanes, no vane search (the pipeline turns
   // the flag into its fits' options); yes leaves the plan as it was
   const vanesRule = MLRPlanVanesRule( train, made.sources.obstruction, instrument.obstruction );
   if ( !vanesRule.answer )
      pipeline.findVanes = false;
   // M11c (design 7.25, D98): the stacking log's numbers, on the image they
   // were read for only
   const stacking = MLROption( options, "stacking", null );
   if ( stacking !== null )
   {
      const key = MLRStackingKey( MLRImageIntegrationInputs( input ).weights );
      const k = stacking.key || {};
      if ( k.subs === key.subs && Math.abs( k.weightSum - key.weightSum ) < 1e-9 && k.weightHash === key.weightHash && key.subs > 0 )
         pipeline.stacking = stacking;
      else
         warnings.push( "the stacking log's numbers are of another image: not used" );
   }
   if ( sensorFrame !== null )
   {
      pipeline.sensorFrame = sensorFrame;
      pipeline.sensorOrigin = sensorOrigin;
   }
   // M11g (design 7.28, D133, D135): the areas left out of the search, and
   // the automatic area's switch (only when off)
   const exclusion = MLRExclusionNormalize( MLROption( options, "exclusion", null ), width, height );
   if ( exclusion !== null )
      pipeline.exclusion = exclusion;
   if ( MLROption( options, "nebulaRetry", true ) === false )
      pipeline.nebulaRetry = false;
   Object.assign( pipeline, MLROption( options, "pipeline", {} ) );

   const summary = {
      width, height, channelCount,
      camera: (camera !== null) ? camera.id : null, cameraMethod,
      train: (train !== null) ? train.id : null, trainMethod,
      filter: { name: metadata.filterName, id: filter.id, kind: filter.kind, lambdaNm: filter.lambdaNm },
      pitchUm: instrument.pitchUm, binning, sImgUm, focalRatio: instrument.focalRatio,
      obstruction: instrument.obstruction, s: (s > 0) ? s : null,
      vanes: (pipeline.vanes !== undefined) ? pipeline.vanes.anglesDeg : [],
      crop: metadata.crop, sensorFrame, sensorOrigin, sensorCentre: pipeline.sensorCentre, sensorSize,
      factor: pipeline.factor, seeds: latticeSeeds.map( q => q.source + " K " + q.K.toFixed( 0 ) ),
      savedResult: (saved !== null) ? savedKey : null, focalRatioFrom: focalFrom,
      history: pipeline.history, sources: Object.assign( {}, metadata.sources, made.sources ),
      // M11g: the areas left out of the search
      exclusion: (exclusion !== null) ? { areas: exclusion.areas.map( a => a.slice() ),
                                          share: MLRExclusionShare( exclusion, width, height ) } : null
   };
   // M11j: where the vane angles came from, when another filter's record
   // gave them (the report names it)
   if ( vanesFrom !== null )
      summary.vanesFrom = vanesFrom;
   // M11r (D237): "vanes: yes (profile)", "no (refractor)", ...
   summary.vanesRule = vanesRule.text;
   return {
      ready: problems.length === 0, problems, warnings, metadata, filter, camera, cameraMethod, train, trainMethod,
      instrument, instrumentSources: made.sources, missing: made.missing, sImgUm, sensorSize, pipeline, summary,
      vanesRule: { answer: vanesRule.answer, from: vanesRule.from }
   };
}

#endif   // __MLRPlan_js

// ----------------------------------------------------------------------------
// EOF MLRPlan.js - Released 2026-12-30
