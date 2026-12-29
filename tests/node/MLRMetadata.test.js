// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRMetadata.test.js - Released 2026-11-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 0.0.1
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Tests of src/core/MLRMetadata.js (milestone M2): keyword and property
 * reading, the filter table, the profile types, profile matching, the
 * instrument record and the seeded reflectors.
 *
 * The keyword sets are typed literals modelled on the two real masters as
 * R5 describes them (docs/research/05 section 1), plus MaxIm- and
 * N.I.N.A.-style variants. Nothing is read from samples\.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const M = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRMetadata.js" ) ).context;

// ----------------------------------------------------------------------------
// Keyword sets
// ----------------------------------------------------------------------------

function Keywords( object )
{
   return Object.entries( object ).map( ( [ name, value ] ) => ( { name, value } ) );
}

/*
 * Modelled on the Sirius master: WBPP, ASI6200MC Pro (driver name only),
 * SVX80T, OSC, no aperture keyword. Values as FITS strings.
 */
const SIRIUS_KEYWORDS = Keywords( {
   IMAGETYP: "'Master Light'",
   XPIXSZ: "3.76",
   YPIXSZ: "3.76",
   XBINNING: "1",
   YBINNING: "1",
   FOCALLEN: "486.16291",
   BAYERPAT: "'RGGB    '",
   FILTER: "'NoFilter'",
   INSTRUME: "'ASI Camera (1)'",
   WBPPCROP: "'(28,7)x(9572,6368)'"
} );

/*
 * Modelled on the IC2220 master: WBPP, C5A-100M binned 2x2, CDK20, Halpha,
 * no INSTRUME.
 */
const IC2220_KEYWORDS = Keywords( {
   XPIXSZ: "7.52",
   YPIXSZ: "7.52",
   XBINNING: "2",
   YBINNING: "2",
   FOCALLEN: "3456.5415",
   FILTER: "'HA'"
} );

/*
 * MaxIm DL style: pixel size after binning, APTDIA in mm, exponent
 * notation, a Fortran 'D' exponent, padded strings, a bandwidth in the
 * filter name.
 */
const MAXIM_KEYWORDS = Keywords( {
   XPIXSZ: "1.80000000000000E+001",
   YPIXSZ: "1.80000000000000E+001",
   XBINNING: 2,
   YBINNING: 2,
   FOCALLEN: "2.0D3",
   APTDIA: 254,
   INSTRUME: "'SBIG STL-11000 3 CCD Camera'",
   FILTER: "'Ha 3nm  '",
   "CCD-TEMP": "-20.0"
} );

/*
 * N.I.N.A. style: FOCRATIO, the full camera name, CFA offsets.
 */
const NINA_KEYWORDS = Keywords( {
   XPIXSZ: "3.76",
   YPIXSZ: "3.76",
   XBINNING: "1",
   YBINNING: "1",
   FOCALLEN: "486",
   FOCRATIO: "6.08",
   INSTRUME: "'ZWO ASI6200MC Pro'",
   BAYERPAT: "'RGGB'",
   XBAYROFF: "0",
   YBAYROFF: "0",
   FILTER: "'L'"
} );

const SVX80T = () => M.MLRNewOpticalTrain( {
   id: "svx80t-flattener", cameraId: "zwo-asi6200mc-pro", apertureMm: 80, focalLengthMm: 486, obstruction: 0
} );

const CDK20 = () => M.MLRNewOpticalTrain( {
   id: "cdk20", cameraId: "moravian-c5a-100m", apertureMm: 508, focalLengthMm: 3454, obstruction: 0.39,
   spiderAnglesDeg: [ 40.0, 129.5 ],
   filters: { HA: { distanceMm: 17.9 } }
} );

const C5A = () => M.MLRNewCameraProfile( {
   id: "moravian-c5a-100m", match: [ "*C5A-100M*" ], sensor: { name: "IMX461", widthPx: 11664, heightPx: 8750 },
   pitchUm: 3.76, cfa: null
} );

// ----------------------------------------------------------------------------
// Values
// ----------------------------------------------------------------------------

Test( "keyword values: quotes, padding, numbers and Fortran exponents", () =>
{
   assert.equal( M.MLRKeywordText( "'ASI Camera (1)'" ), "ASI Camera (1)" );
   assert.equal( M.MLRKeywordText( "'RGGB    '" ), "RGGB" );
   assert.equal( M.MLRKeywordText( "'O''Neil'" ), "O'Neil" );
   assert.equal( M.MLRKeywordText( "  HA " ), "HA" );
   assert.equal( M.MLRKeywordText( 3.76 ), "3.76" );
   assert.equal( M.MLRKeywordText( null ), null );
   assert.equal( M.MLRKeywordNumber( "486.16291" ), 486.16291 );
   assert.equal( M.MLRKeywordNumber( "1.80000000000000E+001" ), 18 );
   assert.equal( M.MLRKeywordNumber( "2.0D3" ), 2000 );
   assert.equal( M.MLRKeywordNumber( "'7.52'" ), 7.52 );
   assert.equal( M.MLRKeywordNumber( 2 ), 2 );
   assert.ok( Number.isNaN( M.MLRKeywordNumber( "'NoFilter'" ) ) );
   assert.ok( Number.isNaN( M.MLRKeywordNumber( "" ) ) );
   assert.ok( Number.isNaN( M.MLRKeywordNumber( undefined ) ) );
} );

// ----------------------------------------------------------------------------
// Reading the two masters and the variants
// ----------------------------------------------------------------------------

Test( "Sirius-style header: pitch 3.76 at bin 1, focal length, OSC, NoFilter, driver name, crop; no focal ratio", () =>
{
   const md = M.MLRReadMetadata( SIRIUS_KEYWORDS, null, { imageWidth: 9544, imageHeight: 6361 } );
   assert.equal( md.pixelSizeUm.x, 3.76 );
   assert.equal( md.binning.x, 1 );
   Near( md.pitchUm, 3.76, 1e-12, "pitch" );
   Near( md.sImgUm, 3.76, 1e-12, "sImg" );
   assert.equal( md.focalLengthMm, 486.16291 );
   assert.ok( Number.isNaN( md.apertureMm ) );
   assert.ok( Number.isNaN( md.focalRatio ), "no APTDIA, no FOCRATIO: the focal ratio waits for the train" );
   assert.equal( md.sources.focalRatio, "missing" );
   assert.deepEqual( JSON.parse( JSON.stringify( md.cfa ) ), { pattern: "RGGB", xOffset: 0, yOffset: 0 } );
   assert.equal( md.filterName, "NoFilter" );
   assert.equal( md.instrumentName, "ASI Camera (1)" );
   assert.deepEqual( JSON.parse( JSON.stringify( md.crop ) ), { x0: 28, y0: 7, x1: 9572, y1: 6368 } );
   assert.equal( md.sources.pitch, "derived:pixelSize/binning" );
   assert.equal( md.sources.pixelSizeX, "keyword:XPIXSZ" );
   assert.equal( md.warnings.length, 0, Array.from( md.warnings ).join( "; " ) );
   const f = M.MLRLookupFilter( md.filterName, null );
   assert.equal( f.kind, "none" );
   assert.equal( f.lambdaNm, null, "no filter: lambdaEff is fitted" );
   assert.equal( f.bandSeed, 0.10 );
} );

Test( "IC2220-style header: XPIXSZ 7.52 at XBINNING 2 gives pitch 3.76 and sImg 7.52; HA is Halpha; no INSTRUME", () =>
{
   const md = M.MLRReadMetadata( IC2220_KEYWORDS, null );
   Near( md.pitchUm, 3.76, 1e-12, "native pitch" );
   Near( md.sImgUm, 7.52, 1e-12, "image sampling" );
   assert.equal( md.binning.x, 2 );
   assert.equal( md.focalLengthMm, 3456.5415 );
   assert.equal( md.instrumentName, null );
   assert.equal( md.sources.instrument, "missing" );
   assert.equal( md.cfa, null, "mono" );
   assert.equal( md.crop, null );
   const f = M.MLRLookupFilter( md.filterName, null );
   assert.equal( f.id, "Ha" );
   assert.equal( f.kind, "narrowband" );
   assert.equal( f.lambdaNm, 656.28 );
   assert.equal( f.bandSeed, 0.01 );
} );

Test( "MaxIm-style header: binned pixel size, APTDIA gives the focal ratio, bandwidth in the filter name", () =>
{
   const md = M.MLRReadMetadata( MAXIM_KEYWORDS, null );
   Near( md.pitchUm, 9, 1e-12, "18 um at bin 2" );
   Near( md.sImgUm, 18, 1e-12, "sImg" );
   assert.equal( md.focalLengthMm, 2000 );
   assert.equal( md.apertureMm, 254 );
   Near( md.focalRatio, 2000/254, 1e-12, "N" );
   assert.equal( md.sources.focalRatio, "derived:focalLength/aperture" );
   assert.equal( md.instrumentName, "SBIG STL-11000 3 CCD Camera" );
   const f = M.MLRLookupFilter( md.filterName, null );
   assert.equal( f.id, "Ha" );
   assert.equal( f.bandwidthNm, 3 );
   Near( f.bandSeed, 3/656.28, 1e-12, "band from the name" );
} );

Test( "N.I.N.A.-style header: FOCRATIO, the full camera name matches the ASI6200MC Pro seed", () =>
{
   const md = M.MLRReadMetadata( NINA_KEYWORDS, null );
   assert.equal( md.focalRatio, 6.08 );
   assert.equal( md.sources.focalRatio, "keyword:FOCRATIO" );
   assert.equal( md.cfa.pattern, "RGGB" );
   const match = M.MLRMatchCameraProfile( M.MLRSeedCameraProfiles(), md );
   assert.equal( match.method, "instrument" );
   assert.equal( match.profile.id, "zwo-asi6200mc-pro" );
   const f = M.MLRLookupFilter( md.filterName, null );
   assert.equal( f.id, "L" );
   assert.equal( f.kind, "broadband" );
   // FOCRATIO that disagrees with FOCALLEN/APTDIA is reported
   const odd = M.MLRReadMetadata( NINA_KEYWORDS.concat( [ { name: "APTDIA", value: "60" } ] ), null );
   assert.equal( odd.focalRatio, 6.08, "FOCRATIO still wins" );
   assert.ok( odd.warnings.some( w => /FOCRATIO/.test( w ) ) );
} );

Test( "XISF properties win over keywords; focal length and aperture are in metres", () =>
{
   const properties = [
      { id: "Instrument:Telescope:FocalLength", value: 0.48616291 },
      { id: "Instrument:Telescope:Aperture", value: 0.08 },
      { id: "Instrument:Sensor:XPixelSize", value: 7.52 },
      { id: "Instrument:Camera:XBinning", value: 2 },
      { id: "Instrument:Filter:Name", value: "Red" },
      { id: "Instrument:Camera:Name", value: "ZWO ASI6200MC Pro" }
   ];
   const keywords = Keywords( { FOCALLEN: "999", XPIXSZ: "1.0", FILTER: "'Blue'", INSTRUME: "'ASI Camera (1)'" } );
   const md = M.MLRReadMetadata( keywords, properties );
   Near( md.focalLengthMm, 486.16291, 1e-9, "focal length, m to mm" );
   Near( md.apertureMm, 80, 1e-9, "aperture, m to mm" );
   Near( md.focalRatio, 6.077, 0.0005, "N" );
   Near( md.pitchUm, 3.76, 1e-12, "pitch" );
   assert.equal( md.binning.y, 2, "y binning follows x" );
   assert.equal( md.filterName, "Red" );
   assert.equal( md.instrumentName, "ZWO ASI6200MC Pro" );
   assert.equal( md.sources.focalLength, "property:Instrument:Telescope:FocalLength" );
   // properties may also arrive inside the keyword list
   const mixed = M.MLRReadMetadata( keywords.concat( [ { name: "Instrument:Telescope:FocalLength", value: "0.5" } ] ), null );
   Near( mixed.focalLengthMm, 500, 1e-9, "property in the keyword list" );
} );

Test( "a missing pixel size and binning are reported, not invented", () =>
{
   const md = M.MLRReadMetadata( Keywords( { FILTER: "'OIII'" } ), null );
   assert.equal( md.pixelSizeUm, null );
   assert.ok( Number.isNaN( md.pitchUm ) );
   assert.equal( md.sources.pitch, "missing" );
   assert.equal( md.binning.x, 1 );
   assert.equal( md.sources.binningX, "default" );
   const r = M.MLRMakeInstrument( md, null, null, {} );
   assert.ok( Array.from( r.missing ).includes( "pitchUm" ) );
   assert.ok( Array.from( r.missing ).includes( "focalRatio" ) );
   assert.ok( Array.from( r.missing ).includes( "obstruction" ) );
   // a camera profile fills the pitch
   const c = M.MLRMakeInstrument( md, C5A(), null, {} );
   assert.equal( c.instrument.pitchUm, 3.76 );
   assert.equal( c.sources.pitchUm, "camera:moravian-c5a-100m" );
} );

// ----------------------------------------------------------------------------
// Filter table
// ----------------------------------------------------------------------------

Test( "filter table: spellings, bandwidths, unknown names, train overrides", () =>
{
   const id = name => M.MLRLookupFilter( name, null ).id;
   for ( const name of [ "Ha", "HA", "H-alpha", "Halpha", "H_Alpha", "Ha 7nm", "Ha (3 nm)" ] )
      assert.equal( id( name ), "Ha", name );
   for ( const name of [ "OIII", "O3", "O-III" ] )
      assert.equal( id( name ), "OIII", name );
   for ( const name of [ "SII", "S2", "S-II" ] )
      assert.equal( id( name ), "SII", name );
   for ( const name of [ "L", "Lum", "Luminance", "UV-IR Cut" ] )
      assert.equal( id( name ), "L", name );
   for ( const name of [ "NoFilter", "None", "Open" ] )
      assert.equal( id( name ), "none", name );
   assert.equal( id( "R" ), "R" );
   assert.equal( M.MLRLookupFilter( "OIII", null ).lambdaNm, 500.7 );
   assert.equal( M.MLRLookupFilter( "SII", null ).lambdaNm, 672.4 );
   assert.equal( M.MLRLookupFilter( "Ha (3 nm)", null ).bandwidthNm, 3 );
   const lx = M.MLRLookupFilter( "L-eXtreme", null );
   assert.equal( lx.kind, "unknown", "no prefix match" );
   assert.equal( lx.bandSeed, null );
   assert.equal( M.MLRLookupFilter( "", null ).kind, "unknown" );
   assert.equal( M.MLRLookupFilter( null, null ).source, "none" );
   // an optical-train entry overrides the table and can name a filter the table lacks
   const trainFilters = { "L-eXtreme": { lambdaNm: 656.3, bandwidthNm: 7, distanceMm: 15 }, HA: { distanceMm: 17.9 } };
   const o = M.MLRLookupFilter( "L-eXtreme", trainFilters );
   assert.equal( o.kind, "narrowband" );
   assert.equal( o.source, "train" );
   Near( o.bandSeed, 7/656.3, 1e-12, "band" );
   const ha = M.MLRLookupFilter( "Ha", trainFilters );
   assert.equal( ha.lambdaNm, 656.28, "train entry without a wavelength keeps the table's" );
   assert.equal( ha.distanceMm, 17.9 );
} );

Test( "train result keys: filter id and binning", () =>
{
   assert.equal( M.MLRTrainResultKey( "HA", 2 ), "Ha|bin2" );
   assert.equal( M.MLRTrainResultKey( "Ha 3nm", 2 ), "Ha|bin2" );
   assert.equal( M.MLRTrainResultKey( "NoFilter", 1 ), "none|bin1" );
   assert.equal( M.MLRTrainResultKey( "Foo-Bar", undefined ), "foobar|bin1" );
   assert.equal( M.MLRTrainResultKey( null, 1 ), "none|bin1" );
} );

// ----------------------------------------------------------------------------
// Profiles
// ----------------------------------------------------------------------------

Test( "seed camera profiles are the user's equipment only, valid, with provenance, and survive a JSON round trip", () =>
{
   const seeds = M.MLRSeedCameraProfiles();
   // design 3.3 (cleanup in M5): no cover-glass class in v1
   assert.deepEqual( Array.from( seeds, p => p.id ), [ "zwo-asi6200mc-pro", "moravian-c5a-100m" ] );
   for ( const p of seeds )
   {
      assert.deepEqual( Array.from( M.MLRValidateCameraProfile( p ) ), [], p.id );
      assert.ok( p.provenance.length > 10, p.id + " provenance" );
      const copy = JSON.parse( JSON.stringify( p ) );
      assert.deepEqual( Array.from( M.MLRValidateCameraProfile( copy ) ), [], p.id + " after JSON" );
      assert.deepEqual( copy, JSON.parse( JSON.stringify( M.MLRNewCameraProfile( copy ) ) ), p.id + " rebuilt" );
   }
   const asi = seeds[0];
   assert.equal( asi.window.distanceMm, 7.73 );
   assert.equal( asi.window.coating, "IR-cut" );
   for ( const p of seeds )
      assert.equal( p.coverGlass.hMm.length, 0, p.id + " seeds no cover-glass reflector" );
   const c5a = seeds[1];
   assert.equal( c5a.sensor.name, "IMX461" );
   assert.equal( c5a.pitchUm, 3.76 );
   assert.equal( c5a.cfa, null );
   assert.equal( c5a.window, null, "window distance unknown (design 3.3)" );
   // fresh copies
   seeds[0].pitchUm = 99;
   assert.equal( M.MLRSeedCameraProfiles()[0].pitchUm, 3.76 );
} );

Test( "seed optical trains are the user's two, valid, tied to the seed cameras, with provenance", () =>
{
   const trains = M.MLRSeedOpticalTrains();
   assert.deepEqual( Array.from( trains, t => t.id ), [ "svx80t-flattener", "cdk20" ] );
   const cameras = Array.from( M.MLRSeedCameraProfiles(), p => p.id );
   for ( const t of trains )
   {
      assert.deepEqual( Array.from( M.MLRValidateOpticalTrain( t ) ), [], t.id );
      assert.ok( cameras.indexOf( t.cameraId ) >= 0, t.id + " camera" );
      assert.ok( t.provenance.length > 10, t.id + " provenance" );
      const copy = JSON.parse( JSON.stringify( t ) );
      assert.deepEqual( copy, JSON.parse( JSON.stringify( M.MLRNewOpticalTrain( copy ) ) ), t.id + " rebuilt" );
   }
   Near( trains[0].focalLengthMm/trains[0].apertureMm, 6.08, 0.005, "SVX80T f/6.08" );
   Near( trains[1].focalLengthMm/trains[1].apertureMm, 6.80, 0.005, "CDK20 f/6.80" );
   assert.equal( trains[1].obstruction, 0.39 );
   // the H-alpha filter: wavelength and bandwidth, no distance (design 3.3)
   const ha = M.MLRLookupFilter( "Ha", trains[1].filters );
   assert.equal( ha.lambdaNm, 656.28 );
   assert.equal( ha.bandwidthNm, 8 );
   assert.equal( ha.distanceMm, null );
   // the seeds pair up through the matchers
   const md = M.MLRReadMetadata( SIRIUS_KEYWORDS, null );
   assert.equal( M.MLRMatchOpticalTrain( trains, "zwo-asi6200mc-pro", md ).train.id, "svx80t-flattener" );
   trains[0].apertureMm = 1;
   assert.equal( M.MLRSeedOpticalTrains()[0].apertureMm, 80, "fresh copies" );
} );

Test( "profile validators report each problem", () =>
{
   const bad = {
      version: 1, id: "x", match: [ "" ], sensor: { widthPx: -1, heightPx: null }, pitchUm: 0, cfa: "RGBG",
      coverGlass: { hMm: [ 0.1 ] }, "window": { distanceMm: 50, thicknessMm: -1, index: 0.5, coating: "gold" }, provenance: 3
   };
   const errors = Array.from( M.MLRValidateCameraProfile( bad ) );
   for ( const word of [ "match", "sensor", "pitchUm", "cfa", "cover-glass", "distanceMm", "thicknessMm", "index", "coating", "provenance" ] )
      assert.ok( errors.some( e => e.includes( word ) ), "reports " + word + ": " + errors.join( "; " ) );
   assert.throws( () => M.MLRNewCameraProfile( { id: "y" } ), /pitchUm/ );
   assert.ok( M.MLRValidateCameraProfile( Object.assign( {}, M.MLRSeedCameraProfiles()[0], { version: 2 } ) ).length > 0, "version" );

   const train = CDK20();
   assert.deepEqual( Array.from( M.MLRValidateOpticalTrain( train ) ), [] );
   assert.equal( train.filters.HA.lambdaNm, null, "missing filter fields become null" );
   assert.equal( train.fieldMap.measurements.length, 0 );
   const withResult = JSON.parse( JSON.stringify( train ) );
   withResult.results["Ha|bin2"] = { reflectors: [ { id: "filter", kind: "filter", R0: -3, zeroOrder: true, lattice: null, source: "fit", hMm: null } ] };
   assert.ok( M.MLRValidateOpticalTrain( withResult ).some( e => /R0/.test( e ) ), "result reflectors are validated" );
   assert.throws( () => M.MLRNewOpticalTrain( { id: "t", obstruction: 1.2 } ), /obstruction/ );
   assert.throws( () => M.MLRNewOpticalTrain( { id: "t", filters: { Ha: { distanceMm: -1 } } } ), /filter Ha/ );
} );

// ----------------------------------------------------------------------------
// Matching
// ----------------------------------------------------------------------------

Test( "glob matching is case-insensitive, whole-text, with * and ?", () =>
{
   assert.ok( M.MLRGlobMatch( "*ASI6200MC*", "ZWO ASI6200MC Pro" ) );
   assert.ok( M.MLRGlobMatch( "*asi6200mc*", "ZWO  ASI6200MC  Pro" ) );
   assert.ok( !M.MLRGlobMatch( "*ASI6200MC*", "ZWO ASI6200MM Pro" ) );
   assert.ok( M.MLRGlobMatch( "*EOS 6D", "Canon EOS 6D" ) );
   assert.ok( !M.MLRGlobMatch( "*EOS 6D", "Canon EOS 6D Mark II" ) );
   assert.ok( M.MLRGlobMatch( "ASI Camera (?)", "ASI Camera (1)" ) );
   assert.ok( M.MLRGlobMatch( "*", "" ) );
   assert.ok( !M.MLRGlobMatch( "a*b", "ac" ) );
} );

Test( "the Sirius driver name matches no camera; pitch and CFA propose the ASI6200MC Pro", () =>
{
   const md = M.MLRReadMetadata( SIRIUS_KEYWORDS, null );
   const seeds = M.MLRSeedCameraProfiles();
   const match = M.MLRMatchCameraProfile( seeds, md );
   assert.equal( match.profile, null, "'ASI Camera (1)' names no model" );
   assert.equal( match.method, "none" );
   assert.deepEqual( Array.from( match.candidates ), [ "zwo-asi6200mc-pro" ] );
   // the user can add the driver name to the profile's patterns
   const mine = M.MLRNewCameraProfile( Object.assign( JSON.parse( JSON.stringify( seeds[0] ) ),
                                                      { match: [ "*ASI6200MC*", "ASI Camera (1)" ] } ) );
   assert.equal( M.MLRMatchCameraProfile( [ mine ], md ).profile.id, "zwo-asi6200mc-pro" );
   // a mono IMX455 at the same pitch is not matched, and the colour profile
   // is not proposed; the mono C5A-100M seed at 3.76 um is
   const mm = M.MLRReadMetadata( Keywords( { XPIXSZ: "7.52", XBINNING: "2", INSTRUME: "'ZWO ASI6200MM Pro'" } ), null );
   const mmMatch = M.MLRMatchCameraProfile( seeds, mm );
   assert.equal( mmMatch.profile, null );
   assert.deepEqual( Array.from( mmMatch.candidates ), [ "moravian-c5a-100m" ] );
   // the longest matching pattern wins
   const generic = M.MLRNewCameraProfile( { id: "generic-zwo", match: [ "*ASI*" ], pitchUm: 3.76 } );
   const n = M.MLRReadMetadata( NINA_KEYWORDS, null );
   assert.equal( M.MLRMatchCameraProfile( [ generic, seeds[0] ], n ).profile.id, "zwo-asi6200mc-pro" );
} );

Test( "optical trains match by camera and focal length within 2 %", () =>
{
   const trains = [ SVX80T(), CDK20() ];
   const sirius = M.MLRReadMetadata( SIRIUS_KEYWORDS, null );
   const a = M.MLRMatchOpticalTrain( trains, "zwo-asi6200mc-pro", sirius );
   assert.equal( a.train.id, "svx80t-flattener" );
   assert.equal( a.method, "focalLength" );
   const ic = M.MLRReadMetadata( IC2220_KEYWORDS, null );
   assert.equal( M.MLRMatchOpticalTrain( trains, null, ic ).train.id, "cdk20", "any camera" );
   assert.equal( M.MLRMatchOpticalTrain( trains, "zwo-asi6200mc-pro", ic ).train, null, "wrong camera" );
   const noFocal = M.MLRReadMetadata( Keywords( { XPIXSZ: "3.76" } ), null );
   assert.equal( M.MLRMatchOpticalTrain( trains, "zwo-asi6200mc-pro", noFocal ).method, "only" );
   assert.equal( M.MLRMatchOpticalTrain( trains, null, noFocal ).train, null, "two qualify: the user chooses" );
} );

// ----------------------------------------------------------------------------
// Instrument record and seeded reflectors
// ----------------------------------------------------------------------------

Test( "Sirius: instrument from header + profiles, sensor centre from WBPPCROP, window faces at 338 and 396 px", () =>
{
   const md = M.MLRReadMetadata( SIRIUS_KEYWORDS, null, { imageWidth: 9544, imageHeight: 6361 } );
   const camera = M.MLRSeedCameraProfiles()[0];   // chosen by the user from the candidates
   const train = SVX80T();
   const r = M.MLRMakeInstrument( md, camera, train, {} );
   const inst = r.instrument;
   Near( inst.focalRatio, 486.16291/80, 1e-12, "N from header focal length and train aperture" );
   Near( inst.focalRatio, 6.08, 0.005, "f/6.08" );
   assert.equal( inst.pitchUm, 3.76 );
   assert.equal( inst.binning, 1 );
   assert.equal( inst.obstruction, 0 );
   assert.equal( inst.cfa, "RGGB" );
   assert.equal( r.missing.length, 0, Array.from( r.missing ).join( ", " ) );
   // R5 section 1: Sirius at (5405.2, 3007.6) is (+645, -179) px from the sensor centre
   Near( inst.sensorCentre.x, 9575/2 - 28, 1e-12, "centre x" );
   Near( inst.sensorCentre.y, 6387/2 - 7, 1e-12, "centre y" );
   Near( 5405.2 - inst.sensorCentre.x, 645, 1, "Sirius off-axis x" );
   Near( 3007.6 - inst.sensorCentre.y, -179, 1, "Sirius off-axis y" );

   const filter = M.MLRLookupFilter( md.filterName, train.filters );
   const refl = M.MLRSeedReflectors( inst, camera, train, filter );
   assert.deepEqual( Array.from( refl, x => x.id ), [ "windowInner", "windowOuter" ] );
   Near( refl[0].R0, 338, 0.5, "inner face" );
   Near( refl[0].hMm, 7.73, 1e-12, "inner height" );
   Near( refl[1].R0, 396, 0.5, "outer face, predicted" );
   assert.equal( refl[1].lattice, null, "the outer face carries no seeded lattice" );
   assert.equal( refl[0].lattice.S, null, "NoFilter: the spacing scan finds S" );
   assert.equal( refl[0].lattice.band, 0.10, "OSC band seed" );
   for ( const x of refl )
      assert.deepEqual( Array.from( M.MLRValidateReflector( x ) ), [], x.id );
} );

Test( "IC2220: N 6.80 and 39 % obstruction from the CDK20 train; the 17.9 mm filter reflector gives R0 350 px and S 843 px", () =>
{
   const md = M.MLRReadMetadata( IC2220_KEYWORDS, null, { imageWidth: 5832, imageHeight: 4375 } );
   const camera = C5A();
   const train = M.MLRMatchOpticalTrain( [ SVX80T(), CDK20() ], camera.id, md ).train;
   assert.equal( train.id, "cdk20" );
   const r = M.MLRMakeInstrument( md, camera, train, { imageWidth: 5832, imageHeight: 4375 } );
   Near( r.instrument.focalRatio, 6.80, 0.005, "N" );
   assert.equal( r.instrument.obstruction, 0.39 );
   assert.equal( r.instrument.binning, 2 );
   assert.equal( r.instrument.cfa, null );
   assert.equal( r.sources.sensorCentre, "assumed:image centre", "uncropped, no crop keyword" );
   Near( r.instrument.sensorCentre.x, 5831/2, 1e-12, "centre" );

   const filter = M.MLRLookupFilter( md.filterName, train.filters );
   assert.equal( filter.distanceMm, 17.9 );
   const refl = M.MLRSeedReflectors( r.instrument, camera, train, filter );
   assert.deepEqual( Array.from( refl, x => x.id ), [ "filter" ] );
   // R5 section 3: reading A predicts the ghost edge at 350 px, and the spacing is 843 px
   Near( refl[0].R0, 350, 0.5, "filter R0" );
   Near( refl[0].lattice.S, 843, 1, "filter S, Halpha" );
   assert.equal( refl[0].lattice.band, 0.01 );
} );

Test( "a header pixel size that excludes binning is flagged against the camera profile", () =>
{
   const md = M.MLRReadMetadata( Keywords( { XPIXSZ: "3.76", XBINNING: "2", FOCALLEN: "3456.5" } ), null );
   Near( md.pitchUm, 1.88, 1e-12, "read as including binning" );
   const r = M.MLRMakeInstrument( md, C5A(), null, {} );
   assert.ok( r.warnings.some( w => /may not include binning/.test( w ) ), Array.from( r.warnings ).join( "; " ) );
   // the option reads it the other way
   const md2 = M.MLRReadMetadata( Keywords( { XPIXSZ: "3.76", XBINNING: "2" } ), null, { pixelSizeIncludesBinning: false } );
   Near( md2.pitchUm, 3.76, 1e-12, "pitch" );
   Near( md2.sImgUm, 7.52, 1e-12, "sImg" );
   assert.equal( M.MLRMakeInstrument( md2, C5A(), null, {} ).warnings.length, 0 );
   // user values override the header
   const u = M.MLRMakeInstrument( md, C5A(), null, { pitchUm: 3.76, focalRatio: 6.8, obstruction: 0.39 } );
   assert.equal( u.instrument.pitchUm, 3.76 );
   assert.equal( u.sources.focalRatio, "user" );
   assert.equal( u.instrument.obstruction, 0.39 );
} );

/*
 * A user-made cover-glass profile with R3's MN34230 numbers. The cover-glass
 * class is out of v1 and no longer shipped as a seed (design 3.3), but its
 * math stays in the core.
 */
const MN34230 = () => M.MLRNewCameraProfile( {
   id: "mn34230", name: "Panasonic MN34230 (ASI1600MM, QHY163M)",
   match: [ "*ASI1600MM*", "*QHY163M*" ],
   sensor: { name: "MN34230" },
   pitchUm: 3.8, cfa: null,
   coverGlass: { hMm: [ 0.60, 1.025 ] },
   provenance: "R3 (docs/research/03) U1: forum fit 0.60 and 1.025 mm on a QHY163M"
} );

Test( "cover-glass profiles: two reflectors with lattices of maxOrder 3 and the R3 Halpha spacing", () =>
{
   const camera = MN34230();
   const md = M.MLRReadMetadata( Keywords( { XPIXSZ: "3.8", XBINNING: "1", FOCALLEN: "530", APTDIA: "106",
                                             INSTRUME: "'QHY163M'", FILTER: "'Ha 5nm'" } ), null );
   const match = M.MLRMatchCameraProfile( M.MLRSeedCameraProfiles().concat( [ camera ] ), md );
   assert.equal( match.profile.id, "mn34230" );
   assert.equal( M.MLRMatchCameraProfile( M.MLRSeedCameraProfiles(), md ).profile, null, "no shipped seed" );
   const r = M.MLRMakeInstrument( md, camera, null, {} );
   const refl = M.MLRSeedReflectors( r.instrument, camera, null, M.MLRLookupFilter( md.filterName, null ) );
   assert.deepEqual( Array.from( refl, x => x.kind ), [ "coverGlass", "coverGlass" ] );
   assert.equal( refl[0].lattice.maxOrder, 3 );
   Near( refl[0].lattice.S, 55, 0.5, "R3: 0.60 mm, Ha (1,0)" );
   Near( refl[1].lattice.S, 95, 0.5, "R3: 1.025 mm, Ha (1,0)" );
   Near( 2*refl[0].R0, 63, 0.5, "R3: disc diameter at f/5" );
   Near( refl[0].lattice.band, 5/656.28, 1e-12, "band from the 5 nm name" );
} );

// ----------------------------------------------------------------------------
// EOF MLRMetadata.test.js - Released 2026-11-29
