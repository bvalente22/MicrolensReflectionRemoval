// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRProfileVanes.test.js - Released 2026-12-04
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
 * A telescope profile's vanes (milestone M11r; design 7.35, D237; 9.1's
 * revision 8.24 table, profileVanes, its plan and profile halves): the
 * train's field (true, false or absent), its validation, the shared file,
 * and the plan's rule (pipeline.findVanes, plan.vanesRule and
 * summary.vanesRule). Quick: plans of headers only, no pixels. The
 * pipeline half (obstructedVanes run with vanes false) is elsewhere.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPlan.js" ) ).context;
const R = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRProfiles.js" ) ).context;

/*
 * The header of a binned H-alpha mono master at 3456.5 mm (no pixels).
 */
function Input()
{
   return {
      width: 5832, height: 4375, channelCount: 1, history: [ "ImageIntegration" ],
      keywords: [ { name: "XPIXSZ", value: "7.52" }, { name: "XBINNING", value: "2" }, { name: "FILTER", value: "'HA'" },
                  { name: "FOCALLEN", value: "3456.5415" } ],
      properties: []
   };
}

/*
 * A train matched by the input's focal length, with the obstruction and
 * vanes given (vanes undefined: the field absent).
 */
function Train( obstruction, vanes )
{
   const f = { id: "test-scope", name: "Test scope", apertureMm: 508, focalLengthMm: 3456.5, obstruction };
   if ( vanes !== undefined )
      f.vanes = vanes;
   return P.MLRNewOpticalTrain( f );
}

function Plan( train, options )
{
   const p = P.MLRPlanRun( Input(), Object.assign( { trains: (train !== null) ? [ train ] : [] }, options || {} ) );
   assert.ok( p.ready, p.problems.join( "; " ) );
   return p;
}

/*
 * The plan's answer: [ findVanes (undefined when absent), vanesRule,
 * summary.vanesRule ].
 */
function Answer( p )
{
   return [ p.pipeline.findVanes, JSON.parse( JSON.stringify( p.vanesRule ) ), p.summary.vanesRule ];
}

// ----------------------------------------------------------------------------

Test( "profileVanes (M11r, D237): a train with vanes false, true and absent, with obstruction 0 and 0.39: the plan's findVanes, vanesRule and summary line", () =>
{
   const cases = [
      [ 0.39, false, [ false, { answer: false, from: "profile" }, "no (profile)" ] ],
      [ 0.39, true, [ undefined, { answer: true, from: "profile" }, "yes (profile)" ] ],
      [ 0.39, undefined, [ undefined, { answer: true, from: "optic" }, "yes (reflector)" ] ],
      [ 0, false, [ false, { answer: false, from: "profile" }, "no (profile)" ] ],
      [ 0, true, [ undefined, { answer: true, from: "profile" }, "yes (profile)" ] ],
      [ 0, undefined, [ false, { answer: false, from: "optic" }, "no (refractor)" ] ] ];
   for ( const [ obstruction, vanes, want ] of cases )
   {
      const p = Plan( Train( obstruction, vanes ) );
      assert.equal( p.summary.train, "test-scope" );
      assert.deepEqual( Answer( p ), want, "obstruction " + obstruction + ", vanes " + vanes );
      assert.equal( "findVanes" in p.pipeline, want[0] === false, "findVanes only when no" );
   }
} );

Test( "profileVanes (M11r, D237): the Telescope line: Refractor (0) says no, Reflector says yes, no train and no value says yes (optic unknown); a train's vanes win over the line", () =>
{
   // no profile chosen
   assert.deepEqual( Answer( Plan( null, { trainId: "none", obstruction: 0 } ) ),
                     [ false, { answer: false, from: "optic" }, "no (refractor)" ] );
   assert.deepEqual( Answer( Plan( null, { trainId: "none", obstruction: 0.45 } ) ),
                     [ undefined, { answer: true, from: "optic" }, "yes (reflector)" ] );
   const unknown = Plan( null, { trainId: "none" } );
   assert.equal( unknown.pipeline.obstructionUnknown, true );
   assert.deepEqual( Answer( unknown ), [ undefined, { answer: true, from: "unknown" }, "yes (optic unknown)" ] );
   // the line over a train that does not say
   assert.deepEqual( Answer( Plan( Train( 0.39 ), { obstruction: 0 } ) ),
                     [ false, { answer: false, from: "optic" }, "no (refractor)" ] );
   assert.deepEqual( Answer( Plan( Train( 0 ), { obstruction: 0.45 } ) ),
                     [ undefined, { answer: true, from: "optic" }, "yes (reflector)" ] );
   // a train that says wins
   assert.deepEqual( Answer( Plan( Train( 0.39, true ), { obstruction: 0 } ) ),
                     [ undefined, { answer: true, from: "profile" }, "yes (profile)" ] );
   assert.deepEqual( Answer( Plan( Train( 0, false ), { obstruction: 0.45 } ) ),
                     [ false, { answer: false, from: "profile" }, "no (profile)" ] );
   // the shipped trains: the CDK20 says yes (D287), the refractor does not
   // say (no, by the optic)
   const seeds = P.MLRSeedOpticalTrains();
   assert.equal( seeds.filter( t => "vanes" in t ).map( t => t.id ).join( "," ), "cdk20" );
   assert.deepEqual( Answer( Plan( seeds.find( t => t.id === "cdk20" ) ) ).slice( 1 ),
                     [ { answer: true, from: "profile" }, "yes (profile)" ] );
   assert.deepEqual( Answer( Plan( null, { trains: seeds, trainId: "svx80t-flattener" } ) ).slice( 1 ),
                     [ { answer: false, from: "optic" }, "no (refractor)" ] );
} );

Test( "profileVanes (M11r, D237): with the answer yes the plan's pipeline is as without the field, to the last character; the vane angles stay with no", () =>
{
   const absent = Plan( Train( 0.39 ) );
   const yes = Plan( Train( 0.39, true ) );
   assert.equal( JSON.stringify( yes.pipeline ), JSON.stringify( absent.pipeline ) );
   const angles = P.MLRNewOpticalTrain( Object.assign( JSON.parse( JSON.stringify( Train( 0.39, false ) ) ),
                                                       { spiderAnglesDeg: [ 40.0, 129.5 ] } ) );
   const no = Plan( angles );
   assert.equal( no.pipeline.findVanes, false );
   assert.deepEqual( Array.from( no.pipeline.vanes.anglesDeg ), [ 40.0, 129.5 ], "pipeline.vanes left for the pipeline's switch" );
   // only findVanes differs from the same train saying yes
   const withYes = Plan( P.MLRNewOpticalTrain( Object.assign( JSON.parse( JSON.stringify( angles ) ), { vanes: true } ) ) );
   const a = JSON.parse( JSON.stringify( no.pipeline ) );
   delete a.findVanes;
   assert.equal( JSON.stringify( a ), JSON.stringify( withYes.pipeline ) );
} );

Test( "profileVanes (M11r, D237): validation takes true, false and absent; refuses \"yes\", 1 and null; MLRNewOpticalTrain() leaves the field absent when not given", () =>
{
   const base = JSON.parse( JSON.stringify( Train( 0.39 ) ) );
   assert.ok( !("vanes" in base), "absent when not given" );
   assert.ok( !("vanes" in P.MLRNewOpticalTrain( Object.assign( {}, base, { vanes: null } ) ) ), "null: not given" );
   assert.ok( !("vanes" in P.MLRNewOpticalTrain( Object.assign( {}, base, { vanes: undefined } ) ) ), "undefined: not given" );
   for ( const v of [ true, false ] )
   {
      assert.deepEqual( Array.from( P.MLRValidateOpticalTrain( Object.assign( {}, base, { vanes: v } ) ) ), [] );
      assert.equal( P.MLRNewOpticalTrain( Object.assign( {}, base, { vanes: v } ) ).vanes, v );
   }
   assert.deepEqual( Array.from( P.MLRValidateOpticalTrain( base ) ), [] );
   for ( const v of [ "yes", 1, null, "true" ] )
   {
      const e = Array.from( P.MLRValidateOpticalTrain( Object.assign( {}, base, { vanes: v } ) ) );
      assert.deepEqual( e, [ "optical train test-scope: vanes must be true, false or absent" ], JSON.stringify( v ) );
   }
   assert.throws( () => P.MLRNewOpticalTrain( Object.assign( {}, base, { vanes: "yes" } ) ), /vanes must be true, false or absent/ );
   assert.ok( Array.from( R.MLR_PROFILE_TRAIN_FIELDS ).indexOf( "vanes" ) >= 0, "a shared field" );
} );

Test( "profileVanes (M11r, D237): an old profile's file (no vanes) loads and is written back without the field, to the last character; true and false go through; \"yes\" is not imported", () =>
{
   // a train as a file exported before M11r writes it
   const oldTrain = {
      version: 1, id: "old-scope", name: "Old scope", cameraId: null, apertureMm: 200, focalLengthMm: 1600, obstruction: 0.33,
      spiderAnglesDeg: [], filters: { Ha: { distanceMm: null, lambdaNm: 656.28, bandwidthNm: 7 } },
      results: { "Ha|bin1": { reflectors: [],
                              lattices: [ { surface: "lattice", K: 4200, s: 0.1745, sFixed: true, discRadius: 260, epsilon: 0.33,
                                            kappa: 0, edgeWidth: 2.5, vanesDeg: null, sumZ: 30 } ],
                              patternOffset: null, ghosts: [], saved: { count: 2, sImgUm: 3.76, pitchUm: 3.76 } } },
      fieldMap: { c0: null, k1: null, k3: null, measurements: [] }, provenance: "saved from a fit" };
   const oldText = JSON.stringify( { format: R.MLR_PROFILE_FORMAT, version: 1, cameras: [], trains: [ oldTrain ] }, null, 2 );
   const loaded = R.MLRProfileStoreFromShared( oldText );
   assert.deepEqual( Array.from( loaded.problems ), [] );
   assert.deepEqual( Array.from( loaded.dropped ), [] );
   assert.equal( loaded.store.trains.length, 1 );
   assert.ok( !("vanes" in loaded.store.trains[0]), "loaded without the field" );
   const back = R.MLRProfileStoreToShared( loaded.store, null );
   assert.equal( back, oldText, "written back as it was" );
   assert.ok( back.indexOf( "\"vanes\"" ) < 0, "no vanes field in the text" );
   // a saved fit keeps the field absent
   const saved = R.MLRTrainSaveResult( loaded.store.trains[0], "Ha|bin1",
                                       { lattices: oldTrain.results["Ha|bin1"].lattices, patternOffset: null, ghosts: [],
                                         saved: { sImgUm: 3.76, pitchUm: 3.76 } }, null );
   assert.ok( !("vanes" in saved), "a saved fit" );
   // true and false through the file, and through a saved fit
   for ( const v of [ true, false ] )
   {
      const t = R.MLRNewOpticalTrain( Object.assign( JSON.parse( JSON.stringify( oldTrain ) ), { vanes: v } ) );
      const text = R.MLRProfileStoreToShared( R.MLRNewProfileStore( { trains: [ t ] } ), null );
      const again = R.MLRProfileStoreFromShared( text );
      assert.deepEqual( Array.from( again.problems ), [] );
      assert.equal( again.store.trains[0].vanes, v );
      assert.equal( JSON.stringify( again.store ), JSON.stringify( R.MLRNewProfileStore( { trains: [ t ] } ) ) );
      assert.equal( R.MLRTrainSaveResult( t, "Ha|bin1", { lattices: [], patternOffset: null, ghosts: [],
                                                          saved: { sImgUm: 3.76, pitchUm: 3.76 } }, null ).vanes, v );
   }
   // a value the tool does not know: that train is not imported
   const bad = JSON.parse( oldText );
   bad.trains[0].vanes = "yes";
   const refused = R.MLRProfileStoreFromShared( JSON.stringify( bad ) );
   assert.equal( refused.store.trains.length, 0 );
   assert.ok( refused.problems.some( e => /vanes must be true, false or absent/.test( e ) ), refused.problems.join( "; " ) );
} );

// ----------------------------------------------------------------------------
// EOF MLRProfileVanes.test.js - Released 2026-12-04
