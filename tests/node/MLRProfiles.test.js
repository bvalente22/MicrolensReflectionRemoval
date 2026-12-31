// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRProfiles.test.js - Released 2026-12-01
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
 * Telescope profiles (milestone M11b; design 7.23, D75 to D78): the store,
 * the merge, the shared form and its privacy, a fit saved and seeding the
 * next run (profileStore, profileSeed, profileSeedNull, profilePitch of
 * design 9.1).
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const R = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRProfiles.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const SPEC = JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" ) );

const s_cache = {};

/*
 * A scene of tests/pi detected with a plan made with extra plan options:
 * { scene, plan, result }. keywords: extra [ name, value ] pairs.
 */
function Detect( entryName, planExtra, sceneName, keywords, run )
{
   const key = entryName + "|" + (sceneName || "") + "|" + JSON.stringify( planExtra || {} ) + "|" + JSON.stringify( keywords || [] ) +
               "|" + (run === false);
   if ( s_cache[key] === undefined )
   {
      const entry = SPEC.scenes.find( e => e.name === entryName );
      const scene = S.MLRStandardScene( sceneName || entry.name, entry.options );
      const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                      keywords: T.MLRTestKeywords( entry ).filter( k => !(keywords || []).some( x => x[0] === k.name ) )
                                 .concat( (keywords || []).map( k => ( { name: k[0], value: k[1] } ) ) ),
                      properties: [], history: [] };
      const options = Object.assign( T.MLRTestPlanOptions( entry, scene ), { outputs: { corrected: false, mask: null, grid: false } },
                                     planExtra || {} );
      for ( const k of Object.keys( planExtra || {} ) )
         if ( planExtra[k] === undefined )
            delete options[k];
      const plan = T.MLRPlanRun( input, options );
      let result = null;
      if ( run !== false )
      {
         const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, plan.pipeline.factor );
         result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, Object.assign( {}, plan.pipeline, { maps } ) );
      }
      s_cache[key] = { scene, plan, result };
   }
   return s_cache[key];
}

/*
 * The obstructedVanes fit saved into a new train "Test scope" (no camera,
 * no focal length: it is then the only train and is matched).
 */
function SavedTrain()
{
   const d = Detect( "obstructedVanes" );
   const made = R.MLRProfileResultFromFit( d.result, d.result.sources[0].id, {}, d.plan );
   assert.ok( made.record !== null, made.refused );
   const nt = R.MLRNewTrainFromPlan( d.plan, { name: "Test scope", taken: [] } );
   return { d, made, train: R.MLRTrainSaveResult( nt.train, made.key, made.record, made.measurement ) };
}

// ----------------------------------------------------------------------------

Test( "profile ids, the saved record's validation, a save counted and its field measurement replaced", () =>
{
   assert.equal( R.MLRProfileId( "PlaneWave CDK20 (east)!", [] ), "planewave-cdk20-east" );
   assert.equal( R.MLRProfileId( "cdk20", [ "cdk20", "cdk20-2" ] ), "cdk20-3" );
   assert.ok( R.MLRProfileId( "x".repeat( 80 ), [] ).length <= 40 );
   const t0 = R.MLRNewOpticalTrain( { id: "scope", name: "Scope" } );
   const record = { lattices: [ { surface: "lattice", K: 5000, s: 0.17, sFixed: true, discRadius: 300, epsilon: 0.4, kappa: 0,
                                  edgeWidth: 2, vanesDeg: [ 40, 130 ], sumZ: 50 } ],
                    patternOffset: { x: 10, y: -5, K: 5000, sigma: 1, pierSide: "east", tiltShare: null },
                    ghosts: [ { radius: 290, epsilon: 0.4, edgeWidth: 3, offset: [ 0.01, -0.02 ] } ],
                    saved: { count: 1, sImgUm: 7.52, pitchUm: 3.76 } };
   const m = { x: 100, y: 200, q: { x: 1, y: 2 }, delta: { x: 10, y: -5 }, sigma: 1, K: 5000, filter: "Ha", pierSide: "east" };
   const t1 = R.MLRTrainSaveResult( t0, "Ha|bin2", record, m );
   const t2 = R.MLRTrainSaveResult( t1, "Ha|bin2", record, Object.assign( {}, m, { x: 101 } ) );
   assert.equal( t2.results["Ha|bin2"].saved.count, 2, "the count rises" );
   assert.equal( t2.fieldMap.measurements.length, 1, "a measurement at the same place replaces the earlier one" );
   assert.throws( () => R.MLRNewOpticalTrain( Object.assign( JSON.parse( JSON.stringify( t2 ) ),
                                                             { results: { "Ha|bin2": { reflectors: [], lattices: [ { K: -1 } ] } } } ) ),
                  /lattice 0/ );
   assert.throws( () => R.MLRNewOpticalTrain( Object.assign( JSON.parse( JSON.stringify( t2 ) ),
                                                             { results: { "Ha|bin2": { reflectors: [], ghosts: [ {}, {}, {}, {} ] } } } ) ),
                  /at most 3/ );
} );

Test( "profileStore: a stored train stands in for the shipped one; the shared form round-trips exactly, drops unknown fields with their names, and holds none of five planted private strings", () =>
{
   const shipped = { cameras: R.MLRSeedCameraProfiles(), trains: R.MLRSeedOpticalTrains() };
   const mine = R.MLRNewOpticalTrain( Object.assign( JSON.parse( JSON.stringify( shipped.trains[1] ) ), { name: "My CDK20" } ) );
   const store = R.MLRProfileStorePut( R.MLRNewProfileStore( {} ), mine, null );
   const merged = R.MLRProfilesMerge( shipped, store );
   assert.equal( merged.trains.length, 2 );
   assert.equal( merged.trains.find( t => t.id === "cdk20" ).name, "My CDK20", "the stored one wins" );
   // a fit saved into it, with private strings planted where a careless copy would take them
   const { d, made } = SavedTrain();
   const planted = [ "C:\\Users\\someone\\private\\IC1234_master.xisf", "view_secret_id", "NGC 9999 private", "2026-11-31T23:59:59",
                     "secret header comment" ];
   const src = d.result.sources[0];
   const result = Object.assign( {}, d.result, { sources: d.result.sources.map( s => Object.assign( {}, s, { note: planted[1],
      lattices: s.lattices.map( L => Object.assign( {}, L, { note: planted[2], fileName: planted[0] } ) ) } ) ) } );
   const plan = Object.assign( {}, d.plan, { summary: Object.assign( {}, d.plan.summary, { date: planted[3] } ),
                                             metadata: Object.assign( {}, d.plan.metadata, { objectName: planted[2], comment: planted[4] } ),
                                             pipeline: Object.assign( {}, d.plan.pipeline, { fileName: planted[0] } ) } );
   const made2 = R.MLRProfileResultFromFit( result, src.id, {}, plan );
   const saved = R.MLRTrainSaveResult( mine, made2.key, made2.record, made2.measurement );
   const store2 = R.MLRProfileStorePut( store, saved, null );
   const text = R.MLRProfileStoreToShared( store2, shipped );
   for ( const s of planted )
      assert.ok( text.indexOf( s ) < 0, "planted string in the file: " + s );
   // the round trip
   const back = R.MLRProfileStoreFromShared( text );
   assert.equal( back.problems.length, 0, JSON.stringify( back.problems ) );
   // (a stored copy of a shipped train is written with a plain provenance, R25)
   const expected = store2.trains.map( t => shipped.trains.some( q => q.id === t.id ) ?
                                       Object.assign( {}, t, { provenance: "a copy of a shipped profile" } ) : t );
   assert.equal( JSON.stringify( back.store ), JSON.stringify( R.MLRNewProfileStore( { trains: expected, cameras: [] } ) ) );
   // an unknown field is dropped and named
   const o = JSON.parse( text );
   o.trains[0].colour = "blue";
   o.trains[0].results[made2.key].when = planted[3];
   const back2 = R.MLRProfileStoreFromShared( JSON.stringify( o ) );
   assert.ok( back2.dropped.some( n => /colour/.test( n ) ) && back2.dropped.some( n => /when/.test( n ) ), JSON.stringify( back2.dropped ) );
   assert.ok( JSON.stringify( back2.store ).indexOf( planted[3] ) < 0 );
   // an unchanged shipped profile is not exported
   const onlyShipped = R.MLRProfileStoreToShared( R.MLRNewProfileStore( { trains: [ shipped.trains[0] ] } ), shipped );
   assert.equal( JSON.parse( onlyShipped ).trains.length, 0 );
   assert.ok( R.MLRProfileStoreFromShared( "{ not json" ).store === null );
}, { slow: true } );

Test( "profileSeed (obstructedVanes): the saved fit seeds the next run under its train: K scaled by the sampling, the train named; the result meets the scene's targets; with no focal ratio the plan takes the saved K/( 2 discRadius )", () =>
{
   const { d, made, train } = SavedTrain();
   const L0 = d.result.lattices[0];
   const again = Detect( "obstructedVanes", { trains: [ train ] } );
   const seeds = again.plan.pipeline.latticeSeeds.filter( q => /^saved test-scope/.test( q.source ) );
   assert.ok( seeds.length === 1 && Math.abs( seeds[0].K/made.record.lattices[0].K - 1 ) < 1e-12, JSON.stringify( again.plan.pipeline.latticeSeeds ) );
   assert.equal( again.plan.summary.savedResult, made.key );
   assert.ok( again.result.lattices.length >= 1 && again.result.lattices[0].accepted, "accepted" );
   const truth = again.scene.truth.components.find( c => c.part === "lattice" );
   assert.ok( Math.abs( again.result.lattices[0].K/truth.K - 1 ) < 0.01, "K " + again.result.lattices[0].K + " against " + truth.K );
   assert.ok( Math.abs( again.result.lattices[0].K/L0.K - 1 ) < 0.005, "as before" );
   // another sampling (the image resampled; same filter and binning): K scales with it
   const half = Detect( "obstructedVanes", { trains: [ train ], resampleScale: 2 }, null, [], false );
   const hs = half.plan.pipeline.latticeSeeds.filter( q => /^saved test-scope/.test( q.source ) );
   assert.ok( Math.abs( half.plan.sImgUm/again.plan.sImgUm - 1 ) > 0.4, "the sampling changed: " + half.plan.sImgUm );
   assert.ok( hs.length === 1 && Math.abs( hs[0].K/(made.record.lattices[0].K*made.record.saved.sImgUm/half.plan.sImgUm) - 1 ) < 1e-9,
              "scaled: " + JSON.stringify( hs ) );
   // no focal ratio from the header or the user: the saved one
   const noN = Detect( "obstructedVanes", { trains: [ train ], focalRatio: undefined }, null, [], false );
   const want = made.record.lattices[0].K/(2*made.record.lattices[0].discRadius);
   assert.ok( Math.abs( noN.plan.instrument.focalRatio - want ) < 1e-9 && noN.plan.summary.focalRatioFrom === "profile",
              noN.plan.instrument.focalRatio + " against " + want );
   // savedResults false: nothing of it
   const off = Detect( "obstructedVanes", { trains: [ train ], savedResults: false }, null, [], false );
   assert.ok( !off.plan.pipeline.latticeSeeds.some( q => /^saved test-scope/.test( q.source ) ) && off.plan.summary.savedResult === null );
}, { slow: true } );

Test( "profileSeedNull: the null scene with obstructedVanes's saved fit as its train's accepts no lattice and no ghost (three seeds)", () =>
{
   const { made, train } = SavedTrain();
   const probe = Detect( "window", { trains: [ train ] }, "null", [], false );
   // the record under the null scene's own key and pitch, so that it seeds
   const t = JSON.parse( JSON.stringify( train ) );
   t.results[probe.plan.summary.filter.id === null ? "none|bin" + probe.plan.instrument.binning :
             R.MLRTrainResultKey( probe.plan.metadata.filterName, probe.plan.instrument.binning )] =
      Object.assign( JSON.parse( JSON.stringify( t.results[made.key] ) ),
                     { saved: { count: 1, sImgUm: probe.plan.sImgUm, pitchUm: probe.plan.instrument.pitchUm } } );
   const tn = R.MLRNewOpticalTrain( t );
   for ( const seed of [ 1, 2, 3 ] )
   {
      const entry = SPEC.scenes.find( e => e.name === "window" );
      const scene = S.MLRStandardScene( "null", Object.assign( {}, entry.options, { seed } ) );
      const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                      keywords: T.MLRTestKeywords( entry ), properties: [], history: [] };
      const plan = T.MLRPlanRun( input, Object.assign( T.MLRTestPlanOptions( entry, scene ),
                                                       { outputs: { corrected: false, mask: null, grid: false }, trains: [ tn ],
                                                         trainId: tn.id } ) );
      assert.ok( plan.pipeline.latticeSeeds.some( q => /^saved/.test( q.source ) ), "seeded: " + JSON.stringify( plan.summary.seeds ) );
      const result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, plan.pipeline );
      assert.ok( !result.lattices.some( L => L.accepted ), "seed " + seed + ": a lattice accepted" );
      assert.ok( !result.sources.some( s => (s.ghosts || []).some( g => g.accepted ) ), "seed " + seed + ": a ghost accepted" );
   }
}, { slow: true } );

Test( "profilePitch: a result saved under another pixel size is ignored with the warning; an offset saved east on an image taken west is left out, the lattice seeds kept", () =>
{
   const { made, train } = SavedTrain();
   const t = JSON.parse( JSON.stringify( train ) );
   t.results[made.key].saved.pitchUm = 4.63;
   const other = Detect( "obstructedVanes", { trains: [ R.MLRNewOpticalTrain( t ) ] }, null, [], false );
   assert.ok( !other.plan.pipeline.latticeSeeds.some( q => /^saved/.test( q.source ) ) &&
              other.plan.warnings.some( w => /another pixel size/.test( w ) ), JSON.stringify( other.plan.warnings ) );
   assert.ok( made.record.patternOffset !== null, "the star fit saved an offset" );
   const e = JSON.parse( JSON.stringify( train ) );
   e.results[made.key].patternOffset.pierSide = "east";
   const west = Detect( "obstructedVanes", { trains: [ R.MLRNewOpticalTrain( e ) ] }, null, [ [ "PIERSIDE", "'West'" ] ], false );
   assert.ok( west.plan.pipeline.patternOffset === null && west.plan.warnings.some( w => /other side of the meridian/.test( w ) ),
              JSON.stringify( west.plan.warnings ) );
   assert.ok( west.plan.pipeline.latticeSeeds.some( q => /^saved/.test( q.source ) ), "the lattice seeds kept" );
   const east = Detect( "obstructedVanes", { trains: [ R.MLRNewOpticalTrain( e ) ] }, null, [ [ "PIERSIDE", "'East'" ] ], false );
   assert.ok( east.plan.pipeline.patternOffset !== null, "the same side: used" );
}, { slow: true } );

Test( "R25's fixes: another pitch drops the offset too; savedResults false uses nothing; saved ghosts seed only on request; saved vane angles only with an obstruction; a lattice that removes nothing is not saved; a shipped copy is exported with a plain provenance", () =>
{
   const { d, made, train } = SavedTrain();
   // another pixel size: no seeds, no offset
   const t = JSON.parse( JSON.stringify( train ) );
   t.results[made.key].saved.pitchUm = 4.63;
   const other = Detect( "obstructedVanes", { trains: [ R.MLRNewOpticalTrain( t ) ] }, null, [], false );
   assert.ok( other.plan.pipeline.patternOffset === null && other.plan.pipeline.fieldMeasurements.length === 0, "the offset dropped too" );
   // savedResults false: nothing of the record
   const off = Detect( "obstructedVanes", { trains: [ train ], savedResults: false }, null, [], false );
   assert.ok( off.plan.pipeline.patternOffset === null, "no offset with savedResults false" );
   // saved ghosts: a record with one seeds only with savedGhostSeeds
   const g = JSON.parse( JSON.stringify( train ) );
   g.results[made.key].ghosts = [ { radius: 50, epsilon: 0.4, edgeWidth: 2, offset: [ 0.01, 0.02 ] } ];
   const gt = R.MLRNewOpticalTrain( g );
   const plain = Detect( "obstructedVanes", { trains: [ gt ] }, null, [], false );
   assert.ok( plain.plan.pipeline.ghostSeeds === undefined, "no ghost seeds by default" );
   const asked = Detect( "obstructedVanes", { trains: [ gt ], savedGhostSeeds: true }, null, [], false );
   assert.ok( asked.plan.pipeline.ghostSeeds !== undefined && asked.plan.pipeline.ghostSeeds.length === 1, "on request" );
   // saved vane angles: not for a train without an obstruction
   const r = JSON.parse( JSON.stringify( train ) );
   r.obstruction = 0;
   const refr = Detect( "obstructedVanes", { trains: [ R.MLRNewOpticalTrain( r ) ], pipeline: {} }, null, [], false );
   assert.ok( refr.plan.pipeline.vanes === undefined || JSON.stringify( refr.plan.pipeline.vanes ) ===
              JSON.stringify( d.plan.pipeline.vanes ), "no saved vanes for a refractor" );
   // a lattice that removes nothing (accepted, no accepted channel) is not saved
   const src = d.result.sources[0];
   const dead = Object.assign( {}, d.result, { sources: [ Object.assign( {}, src, { lattices: src.lattices.map( L =>
      Object.assign( {}, L, { perChannel: L.perChannel.map( pc => Object.assign( {}, pc, { accepted: false } ) ), forced: false } ) ) } ) ] } );
   const none = R.MLRProfileResultFromFit( dead, src.id, {}, d.plan );
   assert.ok( none.record === null || none.record.lattices.length === 0, "nothing saved of a pattern that removes nothing" );
   // a stored copy of a shipped train: a plain provenance in the file
   const shipped = { cameras: R.MLRSeedCameraProfiles(), trains: R.MLRSeedOpticalTrains() };
   const copy = R.MLRTrainSaveResult( shipped.trains[1], made.key, made.record, null );
   const text = R.MLRProfileStoreToShared( R.MLRProfileStorePut( R.MLRNewProfileStore( {} ), copy, null ), shipped );
   assert.ok( text.indexOf( shipped.trains[1].provenance ) < 0 && /a copy of a shipped profile/.test( text ), "plain provenance" );
}, { slow: true } );

Test( "imageTelescope (D464): the telescope of an image that no profile fits: by its name or its focal length, with what is not known; none when a profile fits, or for a name alone that may be the mount's", () =>
{
   const Of = ( keywords, trains, options ) =>
      R.MLRTelescopeOfPlan( { metadata: R.MLRReadMetadata( Object.keys( keywords ).map( k => ( { name: k, value: String( keywords[k] ) } ) ), [], {} ), camera: null,
                              instrument: { focalRatio: (options || {}).N || 0 }, summary: { focalRatioFrom: (options || {}).from } }, trains || [] );
   const toa = { TELESCOP: "'TOA_130'", FOCALLEN: 991.87 };
   const t = Of( toa, [], { N: 991.87/130 } );
   assert.deepEqual( [ t.name, t.known, t.obstruction, t.missing.length ], [ "Takahashi TOA-130", true, 0, 0 ] );
   assert.ok( Math.abs( t.apertureMm - 130 ) < 1e-9 );
   assert.equal( R.MLRTelescopeText( t ), "Takahashi TOA-130, 992 mm, f/7.6" );
   const Train = ( name, focalLengthMm ) => R.MLRNewOpticalTrain( { id: "x", name, focalLengthMm, cameraId: null } );
   assert.equal( Of( toa, [ Train( "My refractor", 1000 ) ] ), null, "a profile within 2 % of the focal length" );
   // the same telescope with its reducer
   assert.equal( Of( { TELESCOP: "'TOA_130'", FOCALLEN: 698 }, [ Train( "takahashi toa-130", 992 ) ] ).name, "Takahashi TOA-130, 698 mm" );
   assert.equal( Of( { TELESCOP: "'TOA_130'" }, [ Train( "Takahashi TOA-130", 992 ) ] ), null, "no focal length, but a profile of this name" );
   assert.deepEqual( Of( { TELESCOP: "'TOA_130'" } ).missing.join(), "focal length" );
   // a reflector known by its name: its obstruction is not kept here
   assert.equal( Of( { TELESCOP: "'EdgeHD 8'", FOCALLEN: 2032 }, [], { N: 10 } ).missing.join(), "obstruction" );
   const own = Of( { TELESCOP: "'My_big  scope'", FOCALLEN: 2400 } );
   assert.deepEqual( [ own.name, own.missing.join(), R.MLRTelescopeText( own ) ], [ "My big scope", "obstruction,aperture", "My big scope, 2400 mm" ] );
   assert.equal( Of( { FOCALLEN: 600 } ).name, "Telescope 600 mm" );
   assert.equal( R.MLRTelescopeText( Of( { FOCALLEN: 600 } ) ), "Telescope 600 mm" );
   assert.equal( Of( { TELESCOP: "'EQMOD Mount'" } ), null );
   assert.equal( Of( {} ), null );
   assert.equal( Of( { FOCALLEN: 600 }, [], { N: 6, from: "profile" } ).apertureMm, null, "R25: no aperture from a profile's focal ratio" );
} );

// ----------------------------------------------------------------------------
// EOF MLRProfiles.test.js - Released 2026-12-01
// ----------------------------------------------------------------------------
