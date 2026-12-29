// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLROriginal.test.js - Released 2026-12-28
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.14
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * D394 (design 7.86): which image a corrected one was made from. Names and
 * headers are made up.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const O = PJSRNode.Load( path.join( ROOT, "src", "core", "MLROriginal.js" ) ).context;

const KEYS = { TELESCOP: "'Test scope'", INSTRUME: "'Test camera'", FILTER: "'O'", EXPTIME: "600", GAIN: "100", XPIXSZ: "3.76",
               "DATE-OBS": "'2026-10-01T02:03:04'", OBJECT: "'Test field'", RA: "83.6", DEC: "-5.39", FOCALLEN: "2000", AIRMASS: "1.2" };
const Keys = o => Object.entries( Object.assign( {}, KEYS, o || {} ) ).filter( e => e[1] !== null ).map( e => ( { name: e[0], value: e[1] } ) );
const Q = ( id, o ) => Object.assign( { id, file: "", width: 300, height: 200, channels: 1, keywords: Keys(), corrected: false, steps: 0, time: 0 }, o || {} );

Test( "original: the header finds it whatever its name; another filter, another size, a corrected copy and an image with another header do not count", () =>
{
   const c = Q( "Master_O_mlr", { corrected: true, keywords: Keys( { DEC: "-5.390" } ).concat( [ { name: "HISTORY", value: "" }, { name: "COMMENT", value: "x" } ] ) } );
   const right = Q( "integration", { file: "Z:/QXPLANTEDQX/a/integration.xisf", keywords: Keys( { SOLVED: "T" } ) } );
   const others = [ Q( "Master_O_mlr1", { corrected: true } ),
                    Q( "Master_O", { keywords: Keys( { FILTER: "'H'", "DATE-OBS": "'2026-10-03T02:03:04'", GAIN: "0" } ) } ),
                    Q( "Master_O", { width: 301 } ), Q( "Master_O", { channels: 3 } ) ];
   assert.equal( O.MLROriginalOf( c, others.concat( right ) ), right );
   assert.equal( O.MLROriginalOf( c, others ), null );
   assert.equal( O.MLROriginalOf( c, [] ), null );
} );

Test( "original: of several with its header, the one of its name, then the shortest history, then the oldest file", () =>
{
   const c = Q( "Master_O_mlr2", { corrected: true } );
   const named = Q( "master_o", { steps: 4 } );
   assert.equal( O.MLROriginalOf( c, [ Q( "Master_O_starless" ), named ] ), named );
   assert.equal( O.MLROriginalOf( c, [ Q( "x", { file: "Z:\\QXPLANTEDQX\\b\\Master_O.xisf", time: 9 } ), Q( "y", { time: 1 } ) ] ).id, "x", "the name of its file" );
   assert.equal( O.MLROriginalOf( c, [ Q( "a", { steps: 3 } ), Q( "b", { steps: 1 } ) ] ).id, "b" );
   assert.equal( O.MLROriginalOf( c, [ Q( "a", { time: 30 } ), Q( "b", { time: 20 } ) ] ).id, "b" );
} );

Test( "original: with hardly a keyword to compare, only the name tells", () =>
{
   const few = Keys( {} ).slice( 0, 3 );
   const c = Q( "Master_O_mlr", { corrected: true, keywords: few } );
   assert.equal( O.MLROriginalOf( c, [ Q( "Other", { keywords: few } ) ] ), null );
   assert.equal( O.MLROriginalOf( c, [ Q( "Other", { keywords: few } ), Q( "Master_O", { keywords: [] } ) ] ).id, "Master_O" );
   assert.ok( isNaN( O.MLROriginalAgreement( few, Keys() ) ) );
} );

Test( "correctedSomething: a lattice taken off, on the user's word too, or a ghost; not what was only found or measured", () =>
{
   const S = ( lattice, ghost ) => [ { lattices: (lattice === null) ? [] : [ lattice ], ghost: ghost || [] } ];
   for ( const [ sources, want ] of [ [ S( { channelsAccepted: [ 0 ] } ), true ], [ S( { channelsAccepted: [], forced: true } ), true ],
                                      [ S( { channelsAccepted: [], channelsForced: [ 1 ] } ), true ], [ S( { marked: true } ), true ],
                                      [ S( null, [ { accepted: true } ] ), true ], [ S( { channelsAccepted: [], accepted: false } ), false ],
                                      [ S( null, [ { note: "measured, not removed" } ] ), false ], [ [], false ], [ null, false ], [ {}, false ] ] )
      assert.equal( O.MLRCorrectedSomething( sources ), want, JSON.stringify( sources ) );
} );

// ----------------------------------------------------------------------------
// EOF MLROriginal.test.js - Released 2026-12-28
// ----------------------------------------------------------------------------
