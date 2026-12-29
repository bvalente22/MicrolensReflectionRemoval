// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRPlan.test.js - Released 2026-11-29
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
 * Tests of the run plan (src/core/MLRPlan.js, milestone M8): the headers of
 * the user's two masters (as R5 lists them, no pixels) into the options of
 * MLRRunPipeline(), profile choice, sensor frame, seeds, refusals, user
 * values and the processing-history reader.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPlan.js" ) ).context;

function SiriusInput()
{
   return {
      width: 9544, height: 6361, channelCount: 3, history: [],
      keywords: [ { name: "XPIXSZ", value: "3.76" }, { name: "XBINNING", value: "1" }, { name: "FILTER", value: "'NoFilter'" },
                  { name: "INSTRUME", value: "'ASI Camera (1)'" }, { name: "BAYERPAT", value: "'RGGB'" },
                  { name: "FOCALLEN", value: "486.16291" }, { name: "WBPPCROP", value: "'(28,7)x(9572,6368)'" } ],
      properties: []
   };
}

function IC2220Input()
{
   return {
      width: 5832, height: 4375, channelCount: 1, history: [ "ImageIntegration" ],
      keywords: [ { name: "XPIXSZ", value: "7.52" }, { name: "XBINNING", value: "2" }, { name: "FILTER", value: "'HA'" },
                  { name: "FOCALLEN", value: "3456.5415" } ],
      properties: [ { id: "Instrument:Sensor:XPixelSize", value: 7.52 }, { id: "Instrument:Camera:XBinning", value: 2 },
                    { id: "Instrument:Filter:Name", value: "HA" }, { id: "Instrument:Telescope:FocalLength", value: 3.456542 } ]
   };
}

Test( "IC2220 header: CDK20 train by focal length, its camera, narrowband s, vanes, full-frame sensor", () =>
{
   const p = P.MLRPlanRun( IC2220Input(), {} );
   assert.ok( p.ready, p.problems.join( "; " ) );
   assert.equal( p.summary.train, "cdk20" );
   assert.equal( p.summary.trainMethod, "focalLength" );
   assert.equal( p.summary.camera, "moravian-c5a-100m" );
   assert.equal( p.summary.cameraMethod, "train" );
   Near( p.pipeline.pitchUm, 3.76, 1e-12, "pitch" );
   Near( p.pipeline.sImgUm, 7.52, 1e-12, "sampling" );
   Near( p.pipeline.s, 0.65628/3.76, 1e-12, "s" );
   Near( p.pipeline.focalRatio, 3456.542/508, 1e-9, "focal ratio from the header focal length and the train aperture" );
   Near( p.pipeline.obstruction, 0.39, 0, "obstruction" );
   assert.deepEqual( Array.from( p.pipeline.vanes.anglesDeg ), [ 40.0, 129.5 ] );
   assert.equal( p.pipeline.factor, 8 );
   assert.equal( p.pipeline.filter, "Ha" );
   assert.deepEqual( JSON.parse( JSON.stringify( p.pipeline.sensorFrame ) ), { x0: 0, y0: 0, x1: 5831, y1: 4374 } );
   assert.deepEqual( Array.from( p.pipeline.history ), [ "ImageIntegration" ] );
   assert.equal( p.pipeline.latticeSeeds.length, 0, "the Ha filter has no distance: no seed" );
} );

Test( "Sirius header: SVX80T by focal length, the ASI6200MC through the train, crop to the sensor frame, window seed", () =>
{
   const p = P.MLRPlanRun( SiriusInput(), { outputs: { corrected: true, mask: null, grid: true } } );
   assert.ok( p.ready, p.problems.join( "; " ) );
   assert.equal( p.summary.train, "svx80t-flattener" );
   assert.equal( p.summary.camera, "zwo-asi6200mc-pro" );
   assert.equal( p.summary.cameraMethod, "train" );
   assert.equal( p.pipeline.s, undefined, "broadband: s is fitted" );
   assert.equal( p.pipeline.vanes, undefined, "a refractor has no vanes" );
   Near( p.pipeline.focalRatio, 486.16291/80, 1e-9, "f/6.08" );
   assert.deepEqual( JSON.parse( JSON.stringify( p.pipeline.sensorFrame ) ), { x0: -28, y0: -7, x1: 9547, y1: 6380 } );
   assert.deepEqual( JSON.parse( JSON.stringify( p.pipeline.sensorOrigin ) ), { x: 28, y: 7 } );
   Near( p.pipeline.sensorCentre.x, 9575/2 - 28, 1e-12, "sensor centre x" );
   Near( p.pipeline.sensorCentre.y, 6387/2 - 7, 1e-12, "sensor centre y" );
   assert.deepEqual( JSON.parse( JSON.stringify( p.pipeline.sensorSize ) ), { width: 9576, height: 6388 } );
   assert.equal( p.pipeline.latticeSeeds.length, 1, "the window's inner face" );
   Near( p.pipeline.latticeSeeds[0].K, 2*7730/3.76, 1e-6, "seed K" );
   assert.equal( p.pipeline.outputs.grid, true );
   assert.equal( P.MLRPlanRun( SiriusInput(), { profileSeeds: false } ).pipeline.latticeSeeds.length, 0 );
} );

Test( "refusals: undebayered CFA data, two channels, no pixel size", () =>
{
   const cfa = Object.assign( SiriusInput(), { channelCount: 1 } );
   const p = P.MLRPlanRun( cfa, {} );
   assert.ok( !p.ready && /CFA/.test( p.problems.join( " " ) ) );
   assert.ok( !P.MLRPlanRun( Object.assign( IC2220Input(), { channelCount: 2 } ), {} ).ready );
   const bare = { width: 100, height: 80, channelCount: 1, keywords: [], properties: [], history: [] };
   const q = P.MLRPlanRun( bare, {} );
   assert.ok( !q.ready && /pitch/.test( q.problems.join( " " ) ) );
   assert.ok( q.warnings.some( w => /focal ratio/.test( w ) ) );
   const r = P.MLRPlanRun( bare, { pitchUm: 3.76, focalRatio: 7.94, obstruction: 0.45 } );
   assert.ok( r.ready );
   Near( r.pipeline.focalRatio, 7.94, 0, "user focal ratio" );
   Near( r.pipeline.obstruction, 0.45, 0, "user obstruction" );
   assert.equal( r.pipeline.obstructionUnknown, undefined, "a user value is known" );
} );

Test( "R17: no train and no user value: the obstruction is unknown (the fit decides), with a warning", () =>
{
   const bare = { width: 100, height: 80, channelCount: 1, keywords: [], properties: [], history: [] };
   const p = P.MLRPlanRun( bare, { pitchUm: 3.76, focalRatio: 7.94 } );
   assert.ok( p.ready );
   assert.equal( p.pipeline.obstruction, 0 );
   assert.equal( p.pipeline.obstructionUnknown, true );
   assert.ok( p.warnings.some( w => /obstruction is not known/.test( w ) ), p.warnings.join( "; " ) );
   assert.equal( P.MLRPlanRun( bare, { pitchUm: 3.76, focalRatio: 7.94, obstruction: 0 } ).pipeline.obstructionUnknown, undefined,
                 "a refractor stated by the user" );
   assert.equal( P.MLRPlanRun( IC2220Input(), {} ).pipeline.obstructionUnknown, undefined, "a train gives it" );
} );

Test( "user choices win: train by id, fit factor, pipeline overrides", () =>
{
   const p = P.MLRPlanRun( IC2220Input(), { trainId: "svx80t-flattener", factor: 4, pipeline: { maxSources: 1 } } );
   assert.equal( p.summary.train, "svx80t-flattener" );
   assert.equal( p.summary.trainMethod, "user" );
   assert.equal( p.pipeline.factor, 4 );
   assert.equal( p.pipeline.maxSources, 1 );
   assert.equal( p.pipeline.vanes, undefined, "the SVX80T has no vanes" );
} );

Test( "processing-history ids from the XISF property text", () =>
{
   const xml = "<?xml version=\"1.0\"?><ProcessingHistory version=\"1.0\"><instance class=\"DynamicAlignment\" version=\"256\">" +
               "<table/></instance><instance enabled=\"true\" class=\"PixelMath\"></instance></ProcessingHistory>";
   assert.deepEqual( Array.from( P.MLRHistoryIdsFromXML( xml ) ), [ "DynamicAlignment", "PixelMath" ] );
   assert.deepEqual( Array.from( P.MLRHistoryIdsFromXML( null ) ), [] );
} );

// ----------------------------------------------------------------------------
// M11g (design 7.28, D133, D137): the left-out areas
// ----------------------------------------------------------------------------

Test( "the plan option exclusion: checked and clipped into the pipeline options, the share in the summary; nebulaRetry false passed on; a ninth throws", () =>
{
   const plain = P.MLRPlanRun( IC2220Input(), {} );
   assert.equal( plain.pipeline.exclusion, undefined );
   assert.equal( plain.pipeline.nebulaRetry, undefined );
   assert.equal( plain.summary.exclusion, null );
   const plan = P.MLRPlanRun( IC2220Input(), { exclusion: { areas: [ [ 0, 0, 1000.4, 500 ], [ 5800, 4300, 6000, 4400 ] ] },
                                               nebulaRetry: false } );
   assert.equal( JSON.stringify( plan.pipeline.exclusion ), '{"areas":[[0,0,1001,500],[5800,4300,5832,4375]],"cells":null}' );
   assert.equal( plan.pipeline.nebulaRetry, false );
   Near( plan.summary.exclusion.share, (1001*500 + 32*75)/(5832*4375), 1e-15, "share" );
   assert.equal( P.MLRPlanRun( IC2220Input(), { exclusion: { areas: [] } } ).pipeline.exclusion, undefined, "empty: none" );
   const nine = [];
   for ( let k = 0; k < 9; ++k )
      nine.push( [ k, k, k + 9, k + 9 ] );
   assert.throws( () => P.MLRPlanRun( IC2220Input(), { exclusion: { areas: nine } } ), /at most 8/ );
} );

Test( "excludeJSON: round trip; absent with no area and the box ticked; auto alone; a target of another size drops the areas and keeps auto", () =>
{
   const plan = { exclusion: { areas: [ [ 10, 20, 300, 400 ], [ 0, 0, 5, 5 ] ], cells: null } };
   const text = P.MLRExcludeToJSON( plan, 4000, 3000 );
   assert.equal( text, '{"areas":[[10,20,300,400],[0,0,5,5]],"size":[4000,3000]}' );
   const back = P.MLRExcludeFromJSON( text, 4000, 3000 );
   assert.equal( JSON.stringify( back.exclusion ), JSON.stringify( plan.exclusion ) );
   assert.equal( back.nebulaRetry, true );
   assert.equal( back.note, "" );
   assert.equal( P.MLRExcludeToJSON( {}, 100, 100 ), null, "nothing to write" );
   assert.equal( P.MLRExcludeToJSON( { exclusion: { areas: [] } }, 100, 100 ), null );
   const auto = P.MLRExcludeToJSON( { nebulaRetry: false }, 100, 80 );
   assert.equal( auto, '{"areas":[],"size":[100,80],"auto":false}' );
   const a = P.MLRExcludeFromJSON( auto, 100, 80 );
   assert.ok( a.exclusion === null && a.nebulaRetry === false && a.note === "" );
   const both = P.MLRExcludeToJSON( { exclusion: plan.exclusion, nebulaRetry: false }, 4000, 3000 );
   const other = P.MLRExcludeFromJSON( both, 3999, 3000 );
   assert.equal( other.exclusion, null, "another size: the areas dropped" );
   assert.equal( other.nebulaRetry, false, "auto kept" );
   assert.equal( other.note, "The left-out areas were drawn on an image of another size and are not used." );
   const bad = P.MLRExcludeFromJSON( "{not json", 10, 10 );
   assert.ok( bad.exclusion === null && bad.nebulaRetry === true && /not valid/.test( bad.note ) );
   const nan = P.MLRExcludeFromJSON( '{"areas":[[1,2,3]],"size":[10,10]}', 10, 10 );
   assert.ok( nan.exclusion === null && /not valid/.test( nan.note ) );
} );

Test( "vaneFewSaved (M11j, D159): another filter's saved vane angles of the same profile; the own record and the profile's angles win; another pier side and a filled pupil give none", () =>
{
   const Record = ( vanesDeg, pierSide ) => ( {
      lattices: [ { surface: "lattice", K: 9400, s: 0.17, sFixed: true, discRadius: 590, epsilon: 0.45, kappa: 0, edgeWidth: 2,
                    vanesDeg, sumZ: 50 } ],
      patternOffset: { x: 10, y: -5, K: 9400, sigma: 1, pierSide, tiltShare: null },
      ghosts: [], reflectors: [], saved: { count: 1, sImgUm: 7.52, pitchUm: 3.76 } } );
   const cdk = P.MLRSeedOpticalTrains().find( t => t.id === "cdk20" );
   const Train = ( results, extra ) => P.MLRNewOpticalTrain( Object.assign( JSON.parse( JSON.stringify( cdk ) ),
                                                                            { spiderAnglesDeg: [], results }, extra || {} ) );
   const Plan = ( train, keywords, options ) =>
   {
      const input = IC2220Input();
      input.keywords = input.keywords.concat( keywords || [] );
      const p = P.MLRPlanRun( input, Object.assign( { trains: [ train ] }, options || {} ) );
      assert.ok( p.ready, p.problems.join( "; " ) );
      assert.equal( p.summary.train, "cdk20" );
      return p;
   };
   const Angles = p => (p.pipeline.vanes !== undefined) ? Array.from( p.pipeline.vanes.anglesDeg ) : null;
   const sii = { "SII|bin2": Record( [ 43.3, 133.1 ], "east" ) };
   // an H-alpha image: SII's angles, named
   const any = Plan( Train( sii ) );
   assert.deepEqual( Angles( any ), [ 43.3, 133.1 ] );
   assert.equal( any.summary.vanesFrom, "the saved SII result" );
   assert.ok( !any.pipeline.latticeSeeds.some( q => /^saved/.test( q.source ) ), "another filter's lattice does not seed" );
   // the image's own record wins
   const own = Plan( Train( Object.assign( { "Ha|bin2": Record( [ 41.0, 131.0 ], "east" ) }, sii ) ) );
   assert.deepEqual( Angles( own ), [ 41.0, 131.0 ] );
   assert.equal( own.summary.vanesFrom, undefined );
   // an own record without angles: SII's
   const bare = Plan( Train( Object.assign( { "Ha|bin2": Record( null, "east" ) }, sii ) ) );
   assert.deepEqual( Angles( bare ), [ 43.3, 133.1 ] );
   // the profile's angles win
   const profile = Plan( Train( sii, { spiderAnglesDeg: [ 40.0, 129.5 ] } ) );
   assert.deepEqual( Angles( profile ), [ 40.0, 129.5 ] );
   assert.equal( profile.summary.vanesFrom, undefined );
   // the other side of the meridian: none; the same side and no side: used
   assert.equal( Angles( Plan( Train( sii ), [ { name: "PIERSIDE", value: "'West'" } ] ) ), null );
   assert.deepEqual( Angles( Plan( Train( sii ), [ { name: "PIERSIDE", value: "'East'" } ] ) ), [ 43.3, 133.1 ] );
   // a filled pupil: none; vanesAny false: none; savedResults false: none
   assert.equal( Angles( Plan( Train( sii, { obstruction: 0 } ) ) ), null );
   assert.equal( Angles( Plan( Train( sii ), [], { vanesAny: false } ) ), null );
   assert.equal( Angles( Plan( Train( sii ), [], { savedResults: false } ) ), null );
   // another pixel size: none
   const pitch = { "SII|bin2": Object.assign( Record( [ 43.3, 133.1 ], "east" ), { saved: { count: 1, sImgUm: 9.26, pitchUm: 4.63 } } ) };
   assert.equal( Angles( Plan( Train( pitch ) ) ), null );
   // the first by sorted key
   const two = Plan( Train( Object.assign( { "OIII|bin2": Record( [ 44.0, 134.0 ], "east" ) }, sii ) ) );
   assert.deepEqual( Angles( two ), [ 44.0, 134.0 ] );
   assert.equal( two.summary.vanesFrom, "the saved OIII result" );
} );

// ----------------------------------------------------------------------------
// EOF MLRPlan.test.js - Released 2026-11-29
