// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRMetadata.js - Released 2027-01-01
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
 * Image metadata to model inputs (design sections 3.1 to 3.3): reading FITS
 * keywords and XISF Instrument:* properties, the filter table, the camera
 * and optical-train profile types with their validators and seeds, profile
 * matching, the instrument record (design section 6.3) and the reflector
 * list seeded from the profiles.
 *
 * Inputs are plain arrays of { name, value } (FITS keywords: value as the
 * raw or stripped string, or a number) and of { name (or id), value } (XISF
 * properties). The PJSR adapter builds them; nothing here touches PJSR.
 *
 * Choices made where the design leaves room (reported with M2):
 *
 * - XISF properties win over FITS keywords (design section 3.2), and an
 *   entry of the keyword list whose name contains ':' is read as a property.
 * - Every pixel-size source (XPIXSZ, PIXSIZE, PIXSIZE1, Instrument:Sensor:
 *   XPixelSize) is taken to include binning, as WBPP, MaxIm and SBIG write
 *   it; N.I.N.A. is assumed to do the same (unverified). The option
 *   pixelSizeIncludesBinning = false overrides it, and MLRMakeInstrument()
 *   warns when a camera profile's pitch agrees with the other reading.
 * - The focal ratio comes from FOCRATIO, else FOCALLEN/APTDIA, else from the
 *   optical-train profile. It is never guessed.
 * - A camera profile is chosen only by an INSTRUME (or Instrument:Camera:
 *   Name) match. Profiles whose pitch and CFA agree with the header are
 *   returned as candidates for the user, never chosen silently: the Sirius
 *   master's INSTRUME is the driver name 'ASI Camera (1)', which names no
 *   model.
 * - Filter names match the table exactly after normalisation (case, spaces,
 *   '-', '_', '.', and a bandwidth such as "3nm" removed); there is no prefix
 *   match, so "L-eXtreme" is not taken for luminance. An optical-train
 *   filter entry overrides the table.
 * - WBPPCROP "(x0,y0)x(x1,y1)" is read as the top-left corner and the
 *   exclusive bottom-right corner in sensor pixels of the image's binning
 *   (the Sirius master: (28,7)x(9572,6368) for a 9544 x 6361 image).
 * - The ASI6200MC Pro seed holds the ZWO window as specified (2 mm at
 *   n = 1.52) at the measured inner-face height 7.73 mm, so its outer face
 *   is predicted at 9.05 mm (396 px), against 400 px measured (design
 *   section 4.4, within about 1 %).
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRMetadata_js
#define __MLRMetadata_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"

/*
 * Version of the profile objects, stored in each profile.
 */
#define MLR_PROFILE_VERSION         1

/*
 * Relative band seeds (design section 7.10): narrowband 1 %, OSC and
 * broadband 10 %.
 */
#define MLR_BAND_SEED_NARROW        0.01
#define MLR_BAND_SEED_BROAD         0.10

/*
 * Relative pitch tolerance when proposing camera-profile candidates, and
 * relative focal-length tolerance when matching an optical train.
 */
#define MLR_PITCH_MATCH_TOLERANCE   0.005
#define MLR_FOCAL_MATCH_TOLERANCE   0.02

// ----------------------------------------------------------------------------
// Keyword values
// ----------------------------------------------------------------------------

/*
 * The text of a keyword or property value: a FITS string value loses its
 * enclosing quotes (a doubled quote inside becomes one) and surrounding
 * blanks; a number becomes its decimal text. null for a missing value.
 */
function MLRKeywordText( value )
{
   if ( value === undefined || value === null )
      return null;
   if ( typeof value === "number" )
      return String( value );
   let t = String( value ).trim();
   if ( t.length >= 2 && t[0] === "'" && t[t.length - 1] === "'" )
      t = t.slice( 1, -1 ).split( "''" ).join( "'" ).trim();
   return t;
}

/*
 * The numeric value of a keyword or property value, or NaN. Accepts FITS
 * Fortran exponents (1.5D3).
 */
function MLRKeywordNumber( value )
{
   if ( typeof value === "number" )
      return value;
   const t = MLRKeywordText( value );
   if ( t === null || t.length === 0 )
      return NaN;
   const x = Number( t.replace( /[dD]/, "E" ) );
   return isFinite( x ) ? x : NaN;
}

/*
 * Builds a lookup of the first non-empty value per name, upper-cased.
 */
function MLRIndexEntries( entries )
{
   const index = {};
   if ( entries === undefined || entries === null )
      return index;
   for ( let i = 0; i < entries.length; ++i )
   {
      const e = entries[i];
      if ( e === null || typeof e !== "object" )
         continue;
      const name = (e.name !== undefined) ? e.name : e.id;
      if ( typeof name !== "string" )
         continue;
      const key = name.trim().toUpperCase();
      const text = MLRKeywordText( e.value );
      if ( text === null || text.length === 0 || index[key] !== undefined )
         continue;
      index[key] = e.value;
   }
   return index;
}

// ----------------------------------------------------------------------------
// Filter table
// ----------------------------------------------------------------------------

/*
 * Known filters. Narrowband lines are rest wavelengths in air; the SII
 * entry is the mean of the 671.6/673.1 nm doublet. Broadband and "none"
 * entries carry no wavelength: lambdaEff is then fitted (design section 3.1;
 * for a coated window it is set by the coating, not the filter).
 */
// (D362: one letter, as many filter wheels are named: H, O, S, N)
var MLR_FILTER_TABLE = [
   { id: "Ha",     kind: "narrowband", lambdaNm: 656.28, names: [ "ha", "halpha", "hydrogenalpha", "h" ] },
   { id: "NII",    kind: "narrowband", lambdaNm: 658.35, names: [ "nii", "n2", "n" ] },
   { id: "SII",    kind: "narrowband", lambdaNm: 672.4,  names: [ "sii", "s2", "s" ] },
   { id: "OIII",   kind: "narrowband", lambdaNm: 500.7,  names: [ "oiii", "o3", "o" ] },
   { id: "Hb",     kind: "narrowband", lambdaNm: 486.13, names: [ "hb", "hbeta" ] },
   { id: "L",      kind: "broadband",  lambdaNm: null,   names: [ "l", "lum", "luminance", "clear", "uvir", "uvircut", "ircut" ] },
   { id: "R",      kind: "broadband",  lambdaNm: null,   names: [ "r", "red" ] },
   { id: "G",      kind: "broadband",  lambdaNm: null,   names: [ "g", "green" ] },
   { id: "B",      kind: "broadband",  lambdaNm: null,   names: [ "b", "blue" ] },
   { id: "none",   kind: "none",       lambdaNm: null,   names: [ "nofilter", "none", "open", "empty" ] }
];

/*
 * Normalises a filter name: { key, bandwidthNm }. Lower case; blanks, '-',
 * '_', '.', '(' and ')' removed; a trailing bandwidth "<number>nm" is taken
 * out and returned.
 */
function MLRNormalizeFilterName( name )
{
   let key = String( name ).toLowerCase();
   let bandwidthNm = null;
   const m = /(\d+(?:\.\d+)?)\s*nm\s*\)?\s*$/.exec( key );
   if ( m !== null )
   {
      bandwidthNm = Number( m[1] );
      key = key.slice( 0, m.index );
   }
   key = key.replace( /[\s\-_.()]/g, "" );
   return { key, bandwidthNm };
}

/*
 * Looks a filter name up. trainFilters is the optical-train profile's
 * filters object ({ name: { distanceMm, lambdaNm, bandwidthNm } }) or null;
 * an entry there, matched by normalised name, overrides the table.
 *
 * Returns { name, id, kind: "narrowband"|"broadband"|"none"|"unknown",
 * lambdaNm, bandwidthNm, bandSeed, distanceMm, source: "train"|"table"|
 * "none" }. bandSeed is bandwidth/lambda when both are known, else 1 % for
 * narrowband, 10 % for broadband and no filter (OSC), null when unknown.
 */
function MLRLookupFilter( name, trainFilters )
{
   const result = { name: (name === undefined) ? null : name, id: null, kind: "unknown", lambdaNm: null,
                    bandwidthNm: null, bandSeed: null, distanceMm: null, source: "none" };
   if ( name === undefined || name === null || String( name ).trim().length === 0 )
      return result;
   const norm = MLRNormalizeFilterName( name );
   result.bandwidthNm = norm.bandwidthNm;

   for ( let i = 0; i < MLR_FILTER_TABLE.length; ++i )
   {
      const f = MLR_FILTER_TABLE[i];
      if ( f.names.indexOf( norm.key ) >= 0 )
      {
         result.id = f.id;
         result.kind = f.kind;
         result.lambdaNm = f.lambdaNm;
         result.source = "table";
         break;
      }
   }

   if ( trainFilters !== undefined && trainFilters !== null )
      for ( const trainName in trainFilters )
      {
         const tn = MLRNormalizeFilterName( trainName );
         if ( tn.key !== norm.key || (tn.bandwidthNm !== null && norm.bandwidthNm !== null && tn.bandwidthNm !== norm.bandwidthNm) )
            continue;
         const t = trainFilters[trainName];
         if ( t.lambdaNm > 0 )
         {
            result.lambdaNm = t.lambdaNm;
            if ( result.kind === "unknown" )
               result.kind = "narrowband";
         }
         if ( t.bandwidthNm > 0 )
            result.bandwidthNm = t.bandwidthNm;
         if ( t.distanceMm > 0 )
            result.distanceMm = t.distanceMm;
         if ( result.id === null )
            result.id = trainName;
         result.source = "train";
         break;
      }

   if ( result.kind === "narrowband" )
      result.bandSeed = (result.bandwidthNm > 0 && result.lambdaNm > 0) ? result.bandwidthNm/result.lambdaNm : MLR_BAND_SEED_NARROW;
   else if ( result.kind === "broadband" || result.kind === "none" )
      result.bandSeed = MLR_BAND_SEED_BROAD;
   return result;
}

// ----------------------------------------------------------------------------
// Reading the metadata
// ----------------------------------------------------------------------------

/*
 * Parses a WBPPCROP value "(x0,y0)x(x1,y1)": { x0, y0, x1, y1 } with
 * (x1, y1) exclusive, or null.
 */
function MLRParseCrop( value )
{
   const t = MLRKeywordText( value );
   if ( t === null )
      return null;
   const m = /^\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)\s*[xX]\s*\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)$/.exec( t );
   if ( m === null )
      return null;
   return { x0: Number( m[1] ), y0: Number( m[2] ), x1: Number( m[3] ), y1: Number( m[4] ) };
}

/*
 * Reads the model inputs from FITS keywords and XISF properties (design
 * section 3.2). XISF properties win; keywords are the fallback.
 *
 * keywords:   [ { name, value } ]  (FITS)
 * properties: [ { name or id, value } ]  (XISF; may be null)
 * options:    pixelSizeIncludesBinning (true), resampleScale (1),
 *             imageWidth, imageHeight (for the crop check).
 *
 * Returns {
 *    pixelSizeUm: { x, y } | null     header pixel size (includes binning)
 *    binning: { x, y }                1 when absent (sources say so)
 *    pitchUm                          native grating pitch, or NaN
 *    sImgUm                           image sampling, or NaN
 *    focalLengthMm, apertureMm, focalRatio   NaN when absent
 *    telescopeName, filterName, instrumentName      strings or null
 *    cfa: null | { pattern, xOffset, yOffset }
 *    crop: null | { x0, y0, x1, y1 }
 *    sources: { name: "property:..."|"keyword:..."|"derived:..."|"default"|"missing" }
 *    warnings: [ strings ]
 * }
 */
function MLRReadMetadata( keywords, properties, options )
{
   const includesBinning = MLROption( options, "pixelSizeIncludesBinning", true );
   const resampleScale = MLROption( options, "resampleScale", 1 );
   const kw = MLRIndexEntries( keywords );
   const prop = MLRIndexEntries( properties );
   // property-style names in the keyword list
   for ( const key in kw )
      if ( key.indexOf( ":" ) >= 0 && prop[key] === undefined )
         prop[key] = kw[key];

   const sources = {};
   const warnings = [];

   function NumberFrom( label, propNames, kwNames, factor )
   {
      for ( let i = 0; i < propNames.length; ++i )
      {
         const v = MLRKeywordNumber( prop[propNames[i].toUpperCase()] );
         if ( v === v )
         {
            sources[label] = "property:" + propNames[i];
            return v*factor;
         }
      }
      for ( let i = 0; i < kwNames.length; ++i )
      {
         const v = MLRKeywordNumber( kw[kwNames[i]] );
         if ( v === v )
         {
            sources[label] = "keyword:" + kwNames[i];
            return v;
         }
      }
      sources[label] = "missing";
      return NaN;
   }

   function TextFrom( label, propNames, kwNames )
   {
      for ( let i = 0; i < propNames.length; ++i )
      {
         const t = MLRKeywordText( prop[propNames[i].toUpperCase()] );
         if ( t !== null && t.length > 0 )
         {
            sources[label] = "property:" + propNames[i];
            return t;
         }
      }
      for ( let i = 0; i < kwNames.length; ++i )
      {
         const t = MLRKeywordText( kw[kwNames[i]] );
         if ( t !== null && t.length > 0 )
         {
            sources[label] = "keyword:" + kwNames[i];
            return t;
         }
      }
      sources[label] = "missing";
      return null;
   }

   // pixel size and binning
   const px = NumberFrom( "pixelSizeX", [ "Instrument:Sensor:XPixelSize" ], [ "XPIXSZ", "PIXSIZE1", "PIXSIZE" ], 1 );
   let py = NumberFrom( "pixelSizeY", [ "Instrument:Sensor:YPixelSize" ], [ "YPIXSZ", "PIXSIZE2", "PIXSIZE" ], 1 );
   if ( !(py > 0) && px > 0 )
   {
      py = px;
      sources.pixelSizeY = "derived:pixelSizeX";
   }
   let bx = NumberFrom( "binningX", [ "Instrument:Camera:XBinning" ], [ "XBINNING" ], 1 );
   let by = NumberFrom( "binningY", [ "Instrument:Camera:YBinning" ], [ "YBINNING" ], 1 );
   if ( !(bx > 0) )
   {
      bx = 1;
      sources.binningX = "default";
   }
   if ( !(by > 0) )
   {
      by = bx;
      sources.binningY = (sources.binningX === "default") ? "default" : "derived:binningX";
   }
   if ( bx !== by )
      warnings.push( "unequal binning " + bx + "x" + by + ": the x binning is used" );
   const pixelSizeUm = (px > 0) ? { x: px, y: py } : null;
   if ( pixelSizeUm !== null && Math.abs( px - py ) > 1e-6*px )
      warnings.push( "non-square pixels " + px + " x " + py + " um: the x size is used" );

   let pitchUm = NaN;
   let sImgUm = NaN;
   if ( pixelSizeUm !== null )
   {
      pitchUm = MLRNativePitch( px, bx, includesBinning );
      sImgUm = MLRImageSampling( pitchUm, bx, resampleScale );
      sources.pitch = includesBinning ? "derived:pixelSize/binning" : "derived:pixelSize";
   }
   else
      sources.pitch = "missing";

   // telescope
   const focalLengthMm = NumberFrom( "focalLength", [ "Instrument:Telescope:FocalLength" ], [ "FOCALLEN" ], 1000 );
   const apertureMm = NumberFrom( "aperture", [ "Instrument:Telescope:Aperture" ], [ "APTDIA" ], 1000 );
   let focalRatio = NumberFrom( "focalRatio", [], [ "FOCRATIO" ], 1 );
   if ( !(focalRatio > 0) )
   {
      focalRatio = NaN;
      if ( focalLengthMm > 0 && apertureMm > 0 )
      {
         focalRatio = focalLengthMm/apertureMm;
         sources.focalRatio = "derived:focalLength/aperture";
      }
      else
         sources.focalRatio = "missing";
   }
   else if ( focalLengthMm > 0 && apertureMm > 0 && Math.abs( focalLengthMm/apertureMm - focalRatio ) > 0.02*focalRatio )
      warnings.push( "FOCRATIO " + focalRatio + " disagrees with FOCALLEN/APTDIA " + (focalLengthMm/apertureMm).toFixed( 3 ) );

   // filter, camera, colour filter array, crop
   const telescopeName = TextFrom( "telescope", [ "Instrument:Telescope:Name" ], [ "TELESCOP" ] );
   const filterName = TextFrom( "filter", [ "Instrument:Filter:Name" ], [ "FILTER" ] );
   const instrumentName = TextFrom( "instrument", [ "Instrument:Camera:Name" ], [ "INSTRUME" ] );

   let cfa = null;
   let pattern = TextFrom( "cfa", [], [ "BAYERPAT" ] );
   if ( pattern === null )
   {
      const colorType = TextFrom( "cfa", [], [ "COLORTYP" ] );
      if ( colorType !== null && /^[RGB]{4}$/i.test( colorType ) )
         pattern = colorType;
   }
   if ( pattern !== null )
   {
      if ( /^[RGB]{4}$/i.test( pattern ) )
      {
         const xo = MLRKeywordNumber( kw["XBAYROFF"] );
         const yo = MLRKeywordNumber( kw["YBAYROFF"] );
         cfa = { pattern: pattern.toUpperCase(), xOffset: (xo === xo) ? xo : 0, yOffset: (yo === yo) ? yo : 0 };
      }
      else
         warnings.push( "unrecognised CFA pattern '" + pattern + "'" );
   }

   const crop = MLRParseCrop( kw["WBPPCROP"] );
   sources.crop = (crop !== null) ? "keyword:WBPPCROP" : "missing";
   if ( crop !== null )
   {
      const w = MLROption( options, "imageWidth", 0 );
      const h = MLROption( options, "imageHeight", 0 );
      if ( (w > 0 && crop.x1 - crop.x0 !== w) || (h > 0 && crop.y1 - crop.y0 !== h) )
         warnings.push( "WBPPCROP " + (crop.x1 - crop.x0) + "x" + (crop.y1 - crop.y0) +
                        " does not match the image size " + w + "x" + h );
   }
   else if ( kw["WBPPCROP"] !== undefined )
      warnings.push( "unrecognised WBPPCROP value" );

   return {
      pixelSizeUm,
      binning: { x: bx, y: by },
      pitchUm,
      sImgUm,
      focalLengthMm,
      apertureMm,
      focalRatio,
      telescopeName,
      filterName,
      instrumentName,
      cfa,
      crop,
      sources,
      warnings
   };
}

// ----------------------------------------------------------------------------
// Telescopes known by name (D370, design section 7.77)
// ----------------------------------------------------------------------------

/*
 * Many headers give the telescope's name and focal length but no aperture, and
 * the size of the reflections follows from the focal ratio. The telescopes
 * whose name alone gives the aperture: [ a pattern on the name in lower case
 * with everything but letters and digits removed, aperture in mm, native focal
 * length in mm, the name to show, 0 for a refractor (no obstruction; left out
 * for the others, whose obstruction is not kept here) ]. Only names that stand
 * for one aperture; the patterns are tried in order.
 */
const MLR_KNOWN_TELESCOPES = [
   [ /edgehd(1400|14)(?!\d)|(1400|14|14in|14inch)edgehd/, 355.6, 3910, "Celestron EdgeHD 14" ],
   [ /edgehd(1100|11)(?!\d)|(1100|11|11in|11inch)edgehd/, 279.4, 2800, "Celestron EdgeHD 11" ],
   [ /edgehd(925|9)(?!\d)|(925|925in|925inch)edgehd/, 235, 2350, "Celestron EdgeHD 9.25" ],
   [ /edgehd(800|8)(?!\d)|(^|[^\d])(800|8|8in|8inch)edgehd/, 203.2, 2032, "Celestron EdgeHD 8" ],
   [ /rasa(36|14)(?!\d)/, 355.6, 790, "Celestron RASA 36 cm" ],
   [ /rasa11(?!\d)/, 279.4, 620, "Celestron RASA 11" ],
   [ /rasa8(?!\d)/, 203.2, 400, "Celestron RASA 8" ],
   [ /cdk24(?!\d)|cdk600(?!\d)/, 610, 3962, "PlaneWave CDK24" ],
   [ /cdk700(?!\d)/, 700, 4540, "PlaneWave CDK700" ],
   [ /cdk20(?!\d)/, 508, 3454, "PlaneWave CDK20" ],
   [ /cdk17(?!\d)/, 431.8, 2939, "PlaneWave CDK17" ],
   [ /cdk14(?!\d)/, 355.6, 2563, "PlaneWave CDK14" ],
   [ /cdk125(?!\d)/, 317.5, 2541, "PlaneWave CDK12.5" ],
   [ /fsq106/, 106, 530, "Takahashi FSQ-106", 0 ],
   [ /fsq85/, 85, 450, "Takahashi FSQ-85", 0 ],
   [ /fsq130/, 130, 650, "Takahashi FSQ-130", 0 ],
   [ /toa150/, 150, 1100, "Takahashi TOA-150", 0 ],
   [ /toa130/, 130, 1000, "Takahashi TOA-130", 0 ],
   [ /tsa120/, 120, 900, "Takahashi TSA-120", 0 ],
   [ /tsa102/, 102, 816, "Takahashi TSA-102", 0 ],
   [ /(epsilon|e)180(ed)?$/, 180, 500, "Takahashi Epsilon-180" ],
   [ /(epsilon|e)160(ed)?$/, 160, 530, "Takahashi Epsilon-160" ],
   [ /(epsilon|e)130d?$/, 130, 430, "Takahashi Epsilon-130" ],
   [ /esprit150/, 150, 1050, "Sky-Watcher Esprit 150", 0 ],
   [ /esprit120/, 120, 840, "Sky-Watcher Esprit 120", 0 ],
   [ /esprit100/, 100, 550, "Sky-Watcher Esprit 100", 0 ],
   [ /esprit80/, 80, 400, "Sky-Watcher Esprit 80", 0 ],
   [ /redcat51|redcat$/, 51, 250, "William Optics RedCat 51", 0 ],
   [ /redcat61/, 61, 300, "William Optics RedCat 61", 0 ],
   [ /redcat71/, 71, 350, "William Optics RedCat 71", 0 ],
   [ /svx80t/, 80, 480, "Stellarvue SVX80T", 0 ],
   [ /svx102t/, 102, 714, "Stellarvue SVX102T", 0 ],
   [ /svx130t/, 130, 910, "Stellarvue SVX130T", 0 ],
   [ /svx152t/, 152, 1200, "Stellarvue SVX152T", 0 ]
];

/*
 * The focal lengths, in units of the native one, that a known telescope can
 * have: a reducer or its focuser's range down to 0.55, an extender up to 2.6.
 */
const MLR_KNOWN_FOCAL_LEAST = 0.55;
const MLR_KNOWN_FOCAL_MOST = 2.6;

/*
 * D370: how the source of such a focal ratio starts (the telescope's name
 * follows).
 */
const MLR_FOCAL_FROM_NAME = "telescope name:";

/*
 * D370: the telescope of a name: { name, apertureMm, focalLengthMm, obstruction
 * (D464: 0 for a refractor, else null: not known) } or null.
 */
function MLRKnownTelescope( text )
{
   if ( typeof text !== "string" )
      return null;
   const t = text.toLowerCase().replace( /[^a-z0-9]/g, "" );
   if ( t.length === 0 )
      return null;
   for ( const k of MLR_KNOWN_TELESCOPES )
      if ( k[0].test( t ) )
         return { name: k[3], apertureMm: k[1], focalLengthMm: k[2], obstruction: (k[4] === 0) ? 0 : null };
   return null;
}

/*
 * D370: the focal ratio of metadata whose telescope is known by its name:
 * { focalRatio, telescope } from the header's focal length, or null. Without
 * a focal length, or with one this telescope cannot have, nothing is said.
 */
function MLRNamedFocalRatio( metadata )
{
   const known = MLRKnownTelescope( metadata.telescopeName );
   if ( known === null || !(metadata.focalLengthMm > 0) )
      return null;
   const part = metadata.focalLengthMm/known.focalLengthMm;
   if ( !(part >= MLR_KNOWN_FOCAL_LEAST && part <= MLR_KNOWN_FOCAL_MOST) )
      return null;
   return { focalRatio: metadata.focalLengthMm/known.apertureMm, telescope: known };
}

// ----------------------------------------------------------------------------
// Profiles (design section 3.3)
// ----------------------------------------------------------------------------

var MLR_WINDOW_COATINGS = [ "AR", "IR-cut", "UV-IR", "unknown" ];

/*
 * true when x is null or a positive number.
 */
function MLRIsNullOrPositive( x )
{
   return x === null || (typeof x === "number" && x > 0);
}

/*
 * Returns the problems of a camera profile as strings (empty: valid).
 *
 *    MLRCameraProfile { version, id, name, match: [ INSTRUME glob patterns ],
 *                       sensor: { name, widthPx, heightPx }, pitchUm,
 *                       cfa: null (mono) | "RGGB" | "BGGR" | "GRBG" | "GBRG" | "unknown",
 *                       coverGlass: { hMm: [] },
 *                       window: null | { distanceMm, thicknessMm, index, coating },
 *                       provenance }
 */
function MLRValidateCameraProfile( p )
{
   const errors = [];
   if ( p === null || typeof p !== "object" )
      return [ "camera profile: not an object" ];
   const who = "camera profile " + p.id;
   if ( typeof p.id !== "string" || p.id.length === 0 )
      errors.push( "camera profile: id must be a non-empty string" );
   if ( p.version !== MLR_PROFILE_VERSION )
      errors.push( who + ": unsupported version " + p.version );
   if ( !Array.isArray( p.match ) || p.match.some( m => typeof m !== "string" || m.length === 0 ) )
      errors.push( who + ": match must be an array of non-empty strings" );
   if ( p.sensor === null || typeof p.sensor !== "object" )
      errors.push( who + ": sensor must be an object" );
   else if ( !MLRIsNullOrPositive( p.sensor.widthPx ) || !MLRIsNullOrPositive( p.sensor.heightPx ) )
      errors.push( who + ": sensor widthPx and heightPx must be positive or null" );
   if ( !(p.pitchUm > 0) )
      errors.push( who + ": pitchUm must be positive" );
   if ( !(p.cfa === null || [ "RGGB", "BGGR", "GRBG", "GBRG", "unknown" ].indexOf( p.cfa ) >= 0) )
      errors.push( who + ": cfa must be null, a 2x2 pattern or \"unknown\"" );
   if ( p.coverGlass === null || typeof p.coverGlass !== "object" || !Array.isArray( p.coverGlass.hMm ) )
      errors.push( who + ": coverGlass must be { hMm: [] }" );
   else if ( p.coverGlass.hMm.some( h => !(h >= MLR_H_MIN_MM && h <= MLR_H_MAX_MM) ) )
      errors.push( who + ": cover-glass heights must be within " + MLR_H_MIN_MM + " to " + MLR_H_MAX_MM + " mm" );
   if ( p.window !== null )
   {
      const w = p.window;
      if ( typeof w !== "object" )
         errors.push( who + ": window must be an object or null" );
      else
      {
         if ( !(w.distanceMm >= MLR_H_MIN_MM && w.distanceMm <= MLR_H_MAX_MM) )
            errors.push( who + ": window distanceMm must be within " + MLR_H_MIN_MM + " to " + MLR_H_MAX_MM + " mm" );
         if ( !(w.thicknessMm >= 0) )
            errors.push( who + ": window thicknessMm must be non-negative" );
         if ( !(w.index >= 1) )
            errors.push( who + ": window index must be at least 1" );
         if ( MLR_WINDOW_COATINGS.indexOf( w.coating ) < 0 )
            errors.push( who + ": window coating must be one of " + MLR_WINDOW_COATINGS.join( ", " ) );
      }
   }
   if ( typeof p.provenance !== "string" )
      errors.push( who + ": provenance must be a string" );
   return errors;
}

/*
 * Creates a camera profile from fields, filling defaults, and validates it
 * (throws on a problem). Defaults: match [], sensor { name: null, widthPx:
 * null, heightPx: null }, cfa null, coverGlass { hMm: [] }, window null,
 * provenance "user", name = id. Nested objects are copied.
 *
 * The key "window" is quoted in object literals here: a bare window
 * identifier would trip the seam test's browser-global check.
 */
function MLRNewCameraProfile( fields )
{
   const f = fields || {};
   const sensor = f.sensor || {};
   const p = {
      version: MLR_PROFILE_VERSION,
      id: f.id,
      name: (f.name !== undefined) ? f.name : f.id,
      match: (f.match !== undefined) ? f.match.slice() : [],
      sensor: {
         name: (sensor.name !== undefined) ? sensor.name : null,
         widthPx: (sensor.widthPx !== undefined) ? sensor.widthPx : null,
         heightPx: (sensor.heightPx !== undefined) ? sensor.heightPx : null
      },
      pitchUm: f.pitchUm,
      cfa: (f.cfa !== undefined) ? f.cfa : null,
      coverGlass: { hMm: (f.coverGlass && f.coverGlass.hMm) ? f.coverGlass.hMm.slice() : [] },
      "window": (f.window !== undefined && f.window !== null) ? {
         distanceMm: f.window.distanceMm,
         thicknessMm: (f.window.thicknessMm !== undefined) ? f.window.thicknessMm : 0,
         index: (f.window.index !== undefined) ? f.window.index : 1.52,
         coating: (f.window.coating !== undefined) ? f.window.coating : "unknown"
      } : null,
      provenance: (f.provenance !== undefined) ? f.provenance : "user"
   };
   const errors = MLRValidateCameraProfile( p );
   if ( errors.length > 0 )
      throw new Error( "MLRNewCameraProfile(): " + errors.join( "; " ) );
   return p;
}

/*
 * M11b (design 7.23, "What a saved result is"): the problems of the fitted
 * part of a saved result (all optional, for records saved before M11b):
 * lattices (at most 2; K, s, discRadius positive, epsilon in [0,1), kappa,
 * edgeWidth, vanesDeg null or numbers, sumZ), patternOffset (null or x, y,
 * K), ghosts (at most 3; radius, epsilon, edgeWidth, offset [ x, y ]),
 * saved (count, sImgUm, pitchUm).
 */
function MLRValidateSavedResult( r )
{
   const errors = [];
   const Finite = v => typeof v === "number" && isFinite( v );
   if ( r.lattices !== undefined )
   {
      if ( !Array.isArray( r.lattices ) || r.lattices.length > 2 )
         errors.push( "lattices must be a list of at most 2" );
      else
         r.lattices.forEach( ( L, k ) =>
         {
            if ( L === null || typeof L !== "object" || !(L.K > 0) || !(L.s > 0) || !(L.discRadius > 0) ||
                 !(L.epsilon >= 0 && L.epsilon < 1) || !Finite( L.kappa ) || !(L.edgeWidth >= 0) )
               errors.push( "lattice " + k + " needs K, s and discRadius positive, epsilon in [0,1), kappa and edgeWidth" );
            else if ( !(L.vanesDeg === null || (Array.isArray( L.vanesDeg ) && L.vanesDeg.every( Finite ))) )
               errors.push( "lattice " + k + ": vanesDeg must be null or a list of numbers" );
         } );
   }
   if ( r.patternOffset !== undefined && r.patternOffset !== null )
   {
      const o = r.patternOffset;
      if ( typeof o !== "object" || !Finite( o.x ) || !Finite( o.y ) || !(o.K > 0) )
         errors.push( "patternOffset needs x, y and K positive" );
      else if ( !(o.pierSide === undefined || o.pierSide === null || o.pierSide === "east" || o.pierSide === "west") )
         errors.push( "patternOffset: pierSide must be east, west or null" );
   }
   if ( r.ghosts !== undefined )
   {
      if ( !Array.isArray( r.ghosts ) || r.ghosts.length > 3 )
         errors.push( "ghosts must be a list of at most 3" );
      else
         r.ghosts.forEach( ( g, k ) =>
         {
            if ( g === null || typeof g !== "object" || !(g.radius > 0) || !(g.epsilon >= 0 && g.epsilon < 1) ||
                 !(g.edgeWidth >= 0) || !Array.isArray( g.offset ) || g.offset.length !== 2 || !g.offset.every( Finite ) )
               errors.push( "ghost " + k + " needs radius positive, epsilon in [0,1), edgeWidth and offset [ x, y ]" );
         } );
   }
   if ( r.saved !== undefined && r.saved !== null )
   {
      const s = r.saved;
      if ( typeof s !== "object" || !(s.count >= 0) || !(s.sImgUm > 0) || !(s.pitchUm > 0) )
         errors.push( "saved needs count, sImgUm and pitchUm" );
   }
   return errors;
}

/*
 * Returns the problems of an optical-train profile as strings (empty: valid).
 *
 *    MLROpticalTrain { version, id, name, cameraId, apertureMm, focalLengthMm,
 *                      obstruction, spiderAnglesDeg: [],
 *                      filters: { name: { distanceMm, lambdaNm, bandwidthNm } },
 *                      results: { key: { reflectors: [] } },
 *                      fieldMap: { c0, k1, k3, measurements: [] },
 *                      provenance, vanes (optional) }
 *
 * results keys come from MLRTrainResultKey(); their reflectors are
 * validated with MLRValidateReflector(). M11r (design 7.35, D237): vanes,
 * whether the telescope has spider vanes, is true, false or absent ("by the
 * optic", MLRPlanRun() decides).
 */
function MLRValidateOpticalTrain( t )
{
   const errors = [];
   if ( t === null || typeof t !== "object" )
      return [ "optical train: not an object" ];
   const who = "optical train " + t.id;
   if ( typeof t.id !== "string" || t.id.length === 0 )
      errors.push( "optical train: id must be a non-empty string" );
   if ( t.version !== MLR_PROFILE_VERSION )
      errors.push( who + ": unsupported version " + t.version );
   if ( t.cameraId !== null && typeof t.cameraId !== "string" )
      errors.push( who + ": cameraId must be a string or null" );
   if ( !MLRIsNullOrPositive( t.apertureMm ) || !MLRIsNullOrPositive( t.focalLengthMm ) )
      errors.push( who + ": apertureMm and focalLengthMm must be positive or null" );
   if ( !(t.obstruction >= 0 && t.obstruction < 1) )
      errors.push( who + ": obstruction must be in [0,1)" );
   if ( !Array.isArray( t.spiderAnglesDeg ) || t.spiderAnglesDeg.some( a => typeof a !== "number" || !isFinite( a ) ) )
      errors.push( who + ": spiderAnglesDeg must be an array of numbers" );
   if ( t.vanes !== undefined && t.vanes !== true && t.vanes !== false )
      errors.push( who + ": vanes must be true, false or absent" );
   if ( t.filters === null || typeof t.filters !== "object" )
      errors.push( who + ": filters must be an object" );
   else
      for ( const name in t.filters )
      {
         const f = t.filters[name];
         if ( f === null || typeof f !== "object" ||
              !MLRIsNullOrPositive( f.distanceMm ) || !MLRIsNullOrPositive( f.lambdaNm ) || !MLRIsNullOrPositive( f.bandwidthNm ) )
            errors.push( who + ": filter " + name + " needs distanceMm, lambdaNm, bandwidthNm positive or null" );
      }
   if ( t.results === null || typeof t.results !== "object" )
      errors.push( who + ": results must be an object" );
   else
      for ( const key in t.results )
      {
         const r = t.results[key];
         if ( r === null || typeof r !== "object" || !Array.isArray( r.reflectors ) )
            errors.push( who + ": results " + key + " needs a reflectors array" );
         else
         {
            for ( let i = 0; i < r.reflectors.length; ++i )
               for ( const e of MLRValidateReflector( r.reflectors[i] ) )
                  errors.push( who + ": results " + key + ": " + e );
            for ( const e of MLRValidateSavedResult( r ) )
               errors.push( who + ": results " + key + ": " + e );
         }
      }
   const fm = t.fieldMap;
   if ( fm === null || typeof fm !== "object" || !Array.isArray( fm.measurements ) )
      errors.push( who + ": fieldMap must be { c0, k1, k3, measurements: [] }" );
   if ( typeof t.provenance !== "string" )
      errors.push( who + ": provenance must be a string" );
   return errors;
}

/*
 * Creates an optical-train profile from fields, filling defaults, and
 * validates it (throws on a problem). Defaults: cameraId null, apertureMm
 * and focalLengthMm null, obstruction 0, spiderAnglesDeg [], filters {},
 * results {}, fieldMap { c0: null, k1: null, k3: null, measurements: [] },
 * provenance "user", name = id. Filter entries get null for missing fields.
 * vanes (D237) is copied when given (null counts as not given) and left
 * absent otherwise, so an old profile is written back as it was.
 */
function MLRNewOpticalTrain( fields )
{
   const f = fields || {};
   const filters = {};
   if ( f.filters )
      for ( const name in f.filters )
      {
         const e = f.filters[name] || {};
         filters[name] = {
            distanceMm: (e.distanceMm !== undefined) ? e.distanceMm : null,
            lambdaNm: (e.lambdaNm !== undefined) ? e.lambdaNm : null,
            bandwidthNm: (e.bandwidthNm !== undefined) ? e.bandwidthNm : null
         };
      }
   const fm = f.fieldMap || {};
   const t = {
      version: MLR_PROFILE_VERSION,
      id: f.id,
      name: (f.name !== undefined) ? f.name : f.id,
      cameraId: (f.cameraId !== undefined) ? f.cameraId : null,
      apertureMm: (f.apertureMm !== undefined) ? f.apertureMm : null,
      focalLengthMm: (f.focalLengthMm !== undefined) ? f.focalLengthMm : null,
      obstruction: (f.obstruction !== undefined) ? f.obstruction : 0,
      spiderAnglesDeg: (f.spiderAnglesDeg !== undefined) ? f.spiderAnglesDeg.slice() : [],
      filters,
      results: (f.results !== undefined) ? JSON.parse( JSON.stringify( f.results ) ) : {},
      fieldMap: {
         c0: (fm.c0 !== undefined) ? fm.c0 : null,
         k1: (fm.k1 !== undefined) ? fm.k1 : null,
         k3: (fm.k3 !== undefined) ? fm.k3 : null,
         measurements: (fm.measurements !== undefined) ? JSON.parse( JSON.stringify( fm.measurements ) ) : []
      },
      provenance: (f.provenance !== undefined) ? f.provenance : "user"
   };
   if ( f.vanes !== undefined && f.vanes !== null )
      t.vanes = f.vanes;
   const errors = MLRValidateOpticalTrain( t );
   if ( errors.length > 0 )
      throw new Error( "MLRNewOpticalTrain(): " + errors.join( "; " ) );
   return t;
}

/*
 * Key of an optical train's fitted results for a filter and a binning
 * (design section 3.3: key(filter, binning)): the filter table id (or the
 * normalised name) and the binning, as "Ha|bin2".
 */
function MLRTrainResultKey( filterName, binning )
{
   const f = MLRLookupFilter( filterName, null );
   const id = (f.id !== null) ? f.id : ((filterName === null || filterName === undefined) ? "none" :
                                        MLRNormalizeFilterName( filterName ).key);
   return id + "|bin" + ((binning > 0) ? binning : 1);
}

/*
 * The camera profiles shipped with the tool, each marked with provenance
 * (design section 3.3). A new copy on every call.
 *
 * The shipped seeds are the user's own equipment only (design revision 4,
 * cleanup in M5): the cover-glass class (MN34230, IMX178, Canon DSLRs) is
 * out of v1. The coverGlass field, the coverGlass reflector kind and their
 * math stay in the core, so a profile the user creates can still carry
 * cover-glass heights.
 */
function MLRSeedCameraProfiles()
{
   return [
      MLRNewCameraProfile( {
         id: "zwo-asi6200mc-pro", name: "ZWO ASI6200MC Pro",
         match: [ "*ASI6200MC*", "*ASI 6200MC*" ],
         sensor: { name: "IMX455", widthPx: 9576, heightPx: 6388 },
         pitchUm: 3.76, cfa: "RGGB",
         "window": { distanceMm: 7.73, thicknessMm: 2.0, index: 1.52, coating: "IR-cut" },
         provenance: "R5 (docs/research/05) section 4: ghost discs at 338 and 400 px on Sirius, " +
                     "SVX80T f/6.08, one star, one train; window 2 mm IR-cut per the ZWO manual"
      } ),
      MLRNewCameraProfile( {
         id: "moravian-c5a-100m", name: "Moravian C5A-100M",
         match: [ "*C5A-100M*", "*C5A 100M*" ],
         sensor: { name: "IMX461", widthPx: 11664, heightPx: 8750 },
         pitchUm: 3.76, cfa: null,
         provenance: "R5 (docs/research/05) section 1: the IC2220 master, 5832 x 4375 at 2x2 binning; " +
                     "chamber window and cover glass present, distances and thicknesses unknown (design 3.3), " +
                     "so no window reflector is seeded; filter-wheel entrance 28.5 mm from the sensor"
      } )
   ];
}

/*
 * The optical trains shipped with the tool (design section 3.3): the user's
 * two, each with provenance. A new copy on every call.
 *
 * The CDK20's FLI 8 nm H-alpha filter (3 mm thick) is listed with its
 * wavelength and bandwidth but no distance, which is unknown (design 3.3),
 * so it seeds no filter reflector until the user enters one.
 */
function MLRSeedOpticalTrains()
{
   return [
      MLRNewOpticalTrain( {
         id: "svx80t-flattener", name: "Stellarvue SVX80T + flattener", cameraId: "zwo-asi6200mc-pro",
         apertureMm: 80, focalLengthMm: 486.16, obstruction: 0,
         provenance: "R5 (docs/research/05) section 1: Sirius master FOCALLEN 486.16, 80 mm aperture (user), f/6.08"
      } ),
      MLRNewOpticalTrain( {
         id: "cdk20", name: "PlaneWave CDK20", cameraId: "moravian-c5a-100m",
         apertureMm: 508, focalLengthMm: 3456.5, obstruction: 0.39, vanes: true, spiderAnglesDeg: [ 40.0, 129.5 ],
         filters: { Ha: { distanceMm: null, lambdaNm: 656.28, bandwidthNm: 8 } },
         provenance: "R5 (docs/research/05) section 1: IC2220 master FOCALLEN 3456.5, 508 mm, f/6.80, " +
                     "obstruction 39 % of the diameter; spider spikes at 40.0 and 129.5 degrees (R5); " +
                     "FLI 8 nm H-alpha, 3 mm, distance unknown"
      } )
   ];
}

// ----------------------------------------------------------------------------
// Profile matching
// ----------------------------------------------------------------------------

/*
 * Case-insensitive glob match of the whole text: '*' matches any run of
 * characters, '?' one character. Blanks are collapsed on both sides.
 */
function MLRGlobMatch( pattern, text )
{
   const p = String( pattern ).toLowerCase().replace( /\s+/g, " " ).trim();
   const t = String( text ).toLowerCase().replace( /\s+/g, " " ).trim();
   let pi = 0;
   let ti = 0;
   let star = -1;
   let mark = 0;
   while ( ti < t.length )
   {
      if ( pi < p.length && (p[pi] === "?" || p[pi] === t[ti]) )
      {
         ++pi;
         ++ti;
      }
      else if ( pi < p.length && p[pi] === "*" )
      {
         star = pi++;
         mark = ti;
      }
      else if ( star >= 0 )
      {
         pi = star + 1;
         ti = ++mark;
      }
      else
         return false;
   }
   while ( pi < p.length && p[pi] === "*" )
      ++pi;
   return pi === p.length;
}

/*
 * Chooses a camera profile for the metadata of MLRReadMetadata().
 *
 * Only an instrument-name match chooses a profile; among several, the one
 * with the longest matching pattern wins, then the first. Profiles whose
 * pitch agrees within 0.5 % and whose CFA agrees (mono with mono, colour
 * with colour; "unknown" with either) are listed as candidates.
 *
 * Returns { profile: profile | null, method: "instrument"|"none",
 * candidates: [ profile ids ] }.
 */
function MLRMatchCameraProfile( profiles, metadata )
{
   let best = null;
   let bestLength = -1;
   const name = metadata.instrumentName;
   if ( name !== null && name !== undefined )
      for ( let i = 0; i < profiles.length; ++i )
         for ( let k = 0; k < profiles[i].match.length; ++k )
         {
            const pattern = profiles[i].match[k];
            if ( MLRGlobMatch( pattern, name ) && pattern.length > bestLength )
            {
               best = profiles[i];
               bestLength = pattern.length;
            }
         }

   const candidates = [];
   if ( metadata.pitchUm > 0 )
   {
      const isColour = metadata.cfa !== null && metadata.cfa !== undefined;
      for ( let i = 0; i < profiles.length; ++i )
      {
         const p = profiles[i];
         if ( Math.abs( p.pitchUm - metadata.pitchUm ) > MLR_PITCH_MATCH_TOLERANCE*p.pitchUm )
            continue;
         if ( p.cfa !== "unknown" && (p.cfa !== null) !== isColour )
            continue;
         candidates.push( p.id );
      }
   }
   return { profile: best, method: (best !== null) ? "instrument" : "none", candidates };
}

/*
 * Chooses an optical train for a camera profile id (null: any) and the
 * metadata. A train qualifies when its cameraId is null or equal; with a
 * header focal length, it must also agree within 2 % and the closest wins;
 * without one, a qualifying train is chosen only if it is the only one.
 *
 * Returns { train: train | null, method: "focalLength"|"only"|"none",
 * candidates: [ train ids ] }.
 */
function MLRMatchOpticalTrain( trains, cameraId, metadata )
{
   const qualifying = [];
   for ( let i = 0; i < trains.length; ++i )
      if ( trains[i].cameraId === null || cameraId === null || cameraId === undefined || trains[i].cameraId === cameraId )
         qualifying.push( trains[i] );
   const fl = metadata.focalLengthMm;
   if ( fl > 0 )
   {
      let best = null;
      let bestError = Infinity;
      const candidates = [];
      for ( let i = 0; i < qualifying.length; ++i )
      {
         const t = qualifying[i];
         if ( !(t.focalLengthMm > 0) )
            continue;
         const e = Math.abs( fl - t.focalLengthMm )/t.focalLengthMm;
         if ( e > MLR_FOCAL_MATCH_TOLERANCE )
            continue;
         candidates.push( t.id );
         if ( e < bestError )
         {
            best = t;
            bestError = e;
         }
      }
      return { train: best, method: (best !== null) ? "focalLength" : "none", candidates };
   }
   const ids = qualifying.map( t => t.id );
   if ( qualifying.length === 1 )
      return { train: qualifying[0], method: "only", candidates: ids };
   return { train: null, method: "none", candidates: ids };
}

// ----------------------------------------------------------------------------
// Instrument record and seeded reflectors
// ----------------------------------------------------------------------------

/*
 * Builds the instrument record (design section 6.3) from the metadata, the
 * chosen camera profile and optical train (either may be null), and options
 * (resampleScale (1), pitchUm, focalRatio and obstruction from the user,
 * imageWidth and imageHeight for an assumed sensor centre).
 *
 *    MLRInstrument { pitchUm, binning, resampleScale, focalRatio, obstruction,
 *                    sensorCentre: null | { x, y }, cfa }
 *
 * Header values come first, then the profiles, then the user options; user
 * options given explicitly override everything. Returns { instrument,
 * sources, missing: [ names ], warnings: [ strings ] }.
 */
function MLRMakeInstrument( metadata, camera, train, options )
{
   const sources = {};
   const missing = [];
   const warnings = metadata.warnings.slice();
   const userPitch = MLROption( options, "pitchUm", null );
   const userRatio = MLROption( options, "focalRatio", null );
   const userObstruction = MLROption( options, "obstruction", null );

   // pitch
   let pitchUm = NaN;
   if ( userPitch > 0 )
   {
      pitchUm = userPitch;
      sources.pitchUm = "user";
   }
   else if ( metadata.pitchUm > 0 )
   {
      pitchUm = metadata.pitchUm;
      sources.pitchUm = "header";
      if ( camera !== null && Math.abs( camera.pitchUm - pitchUm ) > MLR_PITCH_MATCH_TOLERANCE*camera.pitchUm )
      {
         // the pitch under the other reading of the header pixel size
         const other = (metadata.sources.pitch === "derived:pixelSize/binning") ?
                       metadata.pixelSizeUm.x : metadata.pixelSizeUm.x/metadata.binning.x;
         let w = "header pitch " + pitchUm + " um disagrees with camera profile " + camera.id + " (" + camera.pitchUm + " um)";
         if ( Math.abs( camera.pitchUm - other ) <= MLR_PITCH_MATCH_TOLERANCE*camera.pitchUm )
            w += "; the header pixel size may not include binning";
         warnings.push( w );
      }
   }
   else if ( camera !== null )
   {
      pitchUm = camera.pitchUm;
      sources.pitchUm = "camera:" + camera.id;
   }
   else
      missing.push( "pitchUm" );

   // focal ratio
   let focalRatio = NaN;
   if ( userRatio > 0 )
   {
      focalRatio = userRatio;
      sources.focalRatio = "user";
   }
   else if ( metadata.focalRatio > 0 )
   {
      focalRatio = metadata.focalRatio;
      sources.focalRatio = "header";
   }
   else if ( train !== null && train.apertureMm > 0 && (metadata.focalLengthMm > 0 || train.focalLengthMm > 0) )
   {
      const fl = (metadata.focalLengthMm > 0) ? metadata.focalLengthMm : train.focalLengthMm;
      focalRatio = fl/train.apertureMm;
      sources.focalRatio = ((metadata.focalLengthMm > 0) ? "header focal length" : "train focal length") +
                           "/train aperture:" + train.id;
   }
   else
   {
      // D370 (design 7.77): a telescope known by its name
      const named = MLRNamedFocalRatio( metadata );
      if ( named !== null )
      {
         focalRatio = named.focalRatio;
         sources.focalRatio = MLR_FOCAL_FROM_NAME + named.telescope.name;
      }
      else
         missing.push( "focalRatio" );
   }

   // obstruction
   let obstruction = 0;
   if ( userObstruction !== null && userObstruction >= 0 )
   {
      obstruction = userObstruction;
      sources.obstruction = "user";
   }
   else if ( train !== null )
   {
      obstruction = train.obstruction;
      sources.obstruction = "train:" + train.id;
   }
   else
   {
      sources.obstruction = "default";
      missing.push( "obstruction" );
   }

   // colour filter array
   let cfa = null;
   if ( metadata.cfa !== null )
   {
      cfa = metadata.cfa.pattern;
      sources.cfa = "header";
   }
   else if ( camera !== null && camera.cfa !== null && camera.cfa !== "unknown" )
   {
      cfa = camera.cfa;
      sources.cfa = "camera:" + camera.id;
   }
   else
      sources.cfa = "none";

   // sensor centre in image coordinates (pixel centres at integers)
   const binning = metadata.binning.x;
   let sensorCentre = null;
   if ( metadata.crop !== null && camera !== null && camera.sensor.widthPx > 0 && camera.sensor.heightPx > 0 )
   {
      sensorCentre = {
         x: (camera.sensor.widthPx/binning - 1)/2 - metadata.crop.x0,
         y: (camera.sensor.heightPx/binning - 1)/2 - metadata.crop.y0
      };
      sources.sensorCentre = "crop+camera:" + camera.id;
   }
   else if ( MLROption( options, "imageWidth", 0 ) > 0 && MLROption( options, "imageHeight", 0 ) > 0 )
   {
      sensorCentre = { x: (options.imageWidth - 1)/2, y: (options.imageHeight - 1)/2 };
      sources.sensorCentre = "assumed:image centre";
      if ( metadata.crop !== null )
         warnings.push( "the image is cropped but the camera profile has no sensor size: the sensor centre is assumed" );
   }
   else
      missing.push( "sensorCentre" );

   return {
      instrument: {
         pitchUm,
         binning,
         resampleScale: MLROption( options, "resampleScale", 1 ),
         focalRatio,
         obstruction,
         sensorCentre,
         cfa
      },
      sources,
      missing,
      warnings
   };
}

/*
 * The reflector list seeded from the profiles (design sections 3.3 and
 * 4.3), for an instrument record and a filter (from MLRLookupFilter()):
 *
 * - each cover-glass height: kind "coverGlass", zero order and lattice
 *   (maxOrder 3);
 * - a window: "windowInner" at distanceMm with the lattice, and
 *   "windowOuter" at distanceMm + thicknessMm/index, zero order only (the
 *   fit may retie the lattice to it, design section 4.2);
 * - the optical train's entry for the filter with a distanceMm: "filter",
 *   zero order and lattice.
 *
 * The lattice spacing is predicted only for a filter with a wavelength
 * (narrowband); otherwise S is null and the spacing scan finds it. band is
 * the filter's seed. R0 is null when the instrument has no focal ratio.
 */
function MLRSeedReflectors( instrument, camera, train, filter )
{
   const reflectors = [];
   const lambdaUm = (filter !== null && filter !== undefined && filter.lambdaNm > 0) ? filter.lambdaNm/1000 : undefined;
   const band = (filter !== null && filter !== undefined && filter.bandSeed > 0) ? filter.bandSeed : 0;
   if ( !(instrument.pitchUm > 0) )
      throw new Error( "MLRSeedReflectors(): the instrument has no pitch" );

   if ( camera !== null )
   {
      const hs = camera.coverGlass.hMm;
      for ( let i = 0; i < hs.length; ++i )
         reflectors.push( MLRReflectorFromHeight( {
            id: "coverGlass" + (i + 1), kind: "coverGlass", hMm: hs[i], lambdaUm,
            lattice: { band, maxOrder: MLR_MAX_ORDER_COVER_GLASS }
         }, instrument ) );
      if ( camera.window !== null )
      {
         const w = camera.window;
         const faces = MLRWindowFaceHeights( w.distanceMm, w.thicknessMm, w.index );
         reflectors.push( MLRReflectorFromHeight( {
            id: "windowInner", kind: "windowInner", hMm: faces.innerMm, lambdaUm,
            lattice: { band, maxOrder: MLR_MAX_ORDER_DEFAULT }
         }, instrument ) );
         if ( w.thicknessMm > 0 )
            reflectors.push( MLRReflectorFromHeight( {
               id: "windowOuter", kind: "windowOuter", hMm: faces.outerMm, lattice: false
            }, instrument ) );
      }
   }

   if ( train !== null && filter !== null && filter !== undefined && filter.distanceMm > 0 )
      reflectors.push( MLRReflectorFromHeight( {
         id: "filter", kind: "filter", hMm: filter.distanceMm, lambdaUm,
         lattice: { band, maxOrder: MLR_MAX_ORDER_DEFAULT }
      }, instrument ) );

   return reflectors;
}

#endif   // __MLRMetadata_js

// ----------------------------------------------------------------------------
// EOF MLRMetadata.js - Released 2027-01-01
