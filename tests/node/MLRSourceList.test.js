// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRSourceList.test.js - Released 2026-12-27
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.5
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------


/*
 * The list of sources (D357, design 7.69): every source that was found, with
 * the patterns that are not removed and the bright stars without one; their
 * names, which stay whatever the user adds, enables or disables; adjust.off.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRefit.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const SPEC = JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" ) );

const Rows = r => P.MLRPipelineListedSources( r ).map( q => q.id + " " + q.kind + (q.used ? " used" : "") ).join( ", " );

/*
 * A made-up detection: one source, two patterns that were not accepted, and
 * bright stars: one of them the source's, one in its glare.
 */
function MadeUp()
{
   const Lattice = ( x, y, K, z, accepted ) => ( { K, z, s: 0.1, discRadius: 60, star: { x, y, rCore: 3 }, patternCentre: { x, y }, accepted, forced: false,
                                                   perChannel: [ { channel: 0, accepted, amplitudes: [ 1 ] } ], score: z, nullScore: 1, sumZ: 9, ladder: [], classes: [], interior: null } );
   const own = Lattice( 500, 500, 800, 12, true );
   const source = { id: "S1", x: 500, y: 500, sigma: 0.3, method: "star", patternCentre: { x: 500, y: 500, sigma: 1 }, offset: { x: 0, y: 0 },
                    lattices: [ own ], ghosts: [], ghost: null };
   own.sourceId = "S1";
   const Star = ( x, y, atBorder ) => ( { x, y, atBorder: atBorder === true } );
   return { sources: [ source ], lattices: [ own ],
            allLattices: [ own, Lattice( 1500, 300, 900, 3.1, false ), Lattice( 200, 900, 700, 4.2, false ), Lattice( 500, 500, 600, 5, false ) ],
            located: { maps: { factor: 2 }, detection: { candidates: [ Star( 501, 499 ), Star( 540, 520 ), Star( 1000, 800 ), Star( 2, 50, true ),
                                                                       Star( 1499, 302 ), Star( 700, 100 ) ] } } };
}

Test( "source list (made up): sources, patterns not removed (by z), then bright stars; no second fit of a source's star, none in its glare or at the border", () =>
{
   const r = MadeUp();
   P.MLRPipelineApplyForced( r, P.MLRNewAdjust( {} ), 2000, 1000 );
   assert.equal( Rows( r ), "S1 source used, S2 candidate, S3 candidate, S4 star, S5 star" );
   const q = P.MLRPipelineListedSources( r );
   assert.deepEqual( [ q[1].x, q[2].x, q[3].x, q[4].x ], [ 200, 1500, 1000, 700 ] );
   assert.equal( q[1].lattice, r.allLattices[2] );
   assert.equal( q[3].lattice, null );
} );

Test( "source list (made up): a pattern enabled keeps its name, and so do the others; disabled again, all is as before", () =>
{
   const r = MadeUp();
   P.MLRPipelineApplyForced( r, P.MLRNewAdjust( {} ), 2000, 1000 );
   const before = Rows( r );
   P.MLRPipelineApplyForced( r, P.MLRNewAdjust( { forced: [ [ 1500, 300 ] ] } ), 2000, 1000 );
   assert.equal( Rows( r ), "S1 source used, S2 candidate, S3 source used, S4 star, S5 star" );
   assert.ok( r.sources[1].id === "S3" && r.sources[1].forcedByUser === true && r.sources[1].lattices[0].sourceId === "S3" );
   P.MLRPipelineApplyForced( r, P.MLRNewAdjust( { forced: [ [ 1500, 300 ], [ 200, 900 ] ] } ), 2000, 1000 );
   assert.equal( Rows( r ), "S1 source used, S2 source used, S3 source used, S4 star, S5 star" );
   P.MLRPipelineApplyForced( r, P.MLRNewAdjust( {} ), 2000, 1000 );
   assert.equal( Rows( r ), before );
} );

Test( "source list (made up): the id of a star that is added: its row's, else the first free one that no enabled row has", () =>
{
   const r = MadeUp();
   P.MLRPipelineApplyForced( r, P.MLRNewAdjust( {} ), 2000, 1000 );
   const Id = ( x, y, a ) => P.MLRPipelineAddedId( r, P.MLRNewAdjust( a || {} ), x, y );
   assert.equal( Id( 1003, 798 ), "S4" );
   assert.equal( Id( 1700, 900 ), "S2" );
   assert.equal( Id( 1700, 900, { forced: [ [ 200, 900 ] ], added: [ [ 1000, 800 ] ] } ), "S3" );
   // it takes a name that a row had: the row gets another, no two the same
   r.sources.push( { id: "S2", x: 1700, y: 900, lattices: [], ghosts: [], added: true } );
   P.MLRPipelineNameCandidates( r );
   const ids = P.MLRPipelineListedSources( r ).map( q => q.id );
   assert.equal( new Set( ids ).size, ids.length, ids.join() );
   assert.equal( ids.length, 6 );
} );

Test( "MLRAdjust.off: in the JSON only when set, not default, DisableOwn and EnableOwn, at most eight", () =>
{
   const a0 = P.MLRNewAdjust( {} );
   assert.ok( a0.off.length === 0 && !/"off"/.test( P.MLRAdjustToJSON( a0 ) ) );
   const a1 = P.MLRAdjustDisableOwn( a0, 12.5, 40 );
   assert.equal( JSON.stringify( a1.off ), "[[12.5,40]]" );
   assert.ok( !P.MLRAdjustIsDefault( a1 ) );
   assert.equal( JSON.stringify( P.MLRNewAdjust( JSON.parse( P.MLRAdjustToJSON( a1 ) ) ).off ), "[[12.5,40]]" );
   assert.equal( P.MLRAdjustToJSON( P.MLRAdjustEnableOwn( a1, 0 ) ), P.MLRAdjustToJSON( a0 ) );
   assert.throws( () => P.MLRNewAdjust( { off: Array.from( { length: 9 }, ( v, k ) => [ k, k ] ) } ), /at most 8/ );
} );

Test( "source list (obstructedVanes): the star added by hand and disabled leaves the maps as they were, and comes back the same; a disabled source is offered nowhere", () =>
{
   const entry = SPEC.scenes.find( e => e.name === "obstructedVanes" );
   const scene = S.MLRStandardScene( entry.name, entry.options );
   const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount, keywords: T.MLRTestKeywords( entry ), properties: [], history: [] };
   const plan = T.MLRPlanRun( input, Object.assign( T.MLRTestPlanOptions( entry, scene ), { outputs: { corrected: false, mask: null, grid: false } } ) );
   const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, plan.pipeline.factor );
   const star = scene.truth.star;
   const Run = extra =>
   {
      const options = Object.assign( {}, plan.pipeline, extra, { maps } );
      const result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, options );
      return { result, Apply: a => P.MLRPipelineApplyMarked( scene.composite, scene.width, scene.height, result, P.MLRNewAdjust( a ), options ) };
   };
   // not searched for: every star is a row
   const d = Run( { maxSources: 0 } );
   d.Apply( {} );
   const row = P.MLRPipelineListedSources( d.result ).find( q => Math.hypot( q.x - star.x, q.y - star.y ) < 10 );
   assert.ok( row !== undefined && row.kind === "star" && !row.used, Rows( d.result ) );
   const added = [ [ row.x, row.y ] ];
   d.Apply( { added } );
   const s = d.result.sources.find( q => q.added === true );
   assert.ok( s !== undefined && s.id === row.id && s.lattices[0].sourceId === row.id, Rows( d.result ) );
   const report = JSON.stringify( d.result.report );
   d.Apply( { added, off: [ [ s.x, s.y ] ] } );
   const off = P.MLRPipelineListedSources( d.result ).find( q => q.id === row.id );
   assert.ok( d.result.sources.length === 0 && d.result.lattices.length === 0 && off.kind === "off" && off.source.offEntry === 0, Rows( d.result ) );
   d.Apply( { added } );
   assert.equal( JSON.stringify( d.result.report ), report );
   // found by itself, and disabled
   const e = Run( {} );
   e.Apply( {} );
   const id = e.result.sources[0].id;
   e.Apply( { deleted: [ [ e.result.sources[0].x, e.result.sources[0].y ] ] } );
   const q = P.MLRPipelineListedSources( e.result ).find( p => p.id === id );
   assert.ok( q.kind === "off" && !q.used );
   const offer = P.MLRPipelineOfferCandidate( e.result );
   assert.ok( offer === null || Math.hypot( offer.star.x - q.x, offer.star.y - q.y ) > 8, "its own pattern is offered" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRSourceList.test.js - Released 2026-12-27
