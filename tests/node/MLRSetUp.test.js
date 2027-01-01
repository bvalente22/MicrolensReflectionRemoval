// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRSetUp.test.js - Released 2026-12-27
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.8
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * D365 (design 7.74): the set-up kept between sessions, and the review of
 * the remembered images of other filters. Files and names are made up.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const U = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSetUp.js" ) ).context;
const Same = v => JSON.parse( JSON.stringify( v ) );
const E = ( file, filter, o ) => Object.assign( { file, id: file.replace( /\W/g, "" ), filter, elsewhere: false, off: false }, o || {} );

Test( "setUpRecord: a round trip; what is damaged or of another version is none; bad entries fall out", () =>
{
   const r = { v: 1, image: { file: "Z:/QXPLANTEDQX/a/Ha.xisf", width: 300, height: 200, channels: 1 }, name: "Scope_1000mm", telescope: "t", exclude: null, log: "Z:/QXPLANTEDQX/logs/1.log",
               others: [ E( "Z:/QXPLANTEDQX/a/O.xisf", "O" ), E( "Z:/QXPLANTEDQX/s/survey_1.fits", "", { elsewhere: true, off: true } ) ],
               hand: true, pictures: [ "halpha", "red" ], adjusted: true };
   assert.deepEqual( Same( U.MLRSetUpRead( U.MLRSetUpText( r ) ) ), r );
   for ( const t of [ null, "", "{", "[]", "null", JSON.stringify( Object.assign( {}, r, { v: 2 } ) ) ] )
      assert.equal( U.MLRSetUpRead( t ), null, String( t ) );
   const odd = U.MLRSetUpRead( JSON.stringify( { v: 1, image: null, others: [ null, 3, { file: 1, id: "x" }, { file: "", id: "" }, { file: "", id: "x" } ], pictures: [ 1, "../x", "red" ], log: 5 } ) );
   assert.deepEqual( Same( odd ), { v: 1, image: { file: "", width: 0, height: 0, channels: 0 }, name: null, telescope: null, exclude: null, log: null,
                                    others: [ { file: "", id: "x", filter: "", elsewhere: false, off: false } ], hand: false, pictures: [ "red" ], adjusted: false } );
} );

Test( "setUpSameImage: one file of one size, however its path is written; images that were never saved are never the same", () =>
{
   const a = { file: "Z:/QXPLANTEDQX/A/Ha.xisf", width: 300, height: 200, channels: 1 };
   assert.ok( U.MLRSetUpSameImage( a, Object.assign( {}, a, { file: a.file.toLowerCase().replace( /\//g, "\\" ) } ) ) );
   assert.ok( !U.MLRSetUpSameImage( a, Object.assign( {}, a, { width: 299 } ) ) );
   assert.ok( !U.MLRSetUpSameImage( Object.assign( {}, a, { file: "" } ), Object.assign( {}, a, { file: "" } ) ) );
} );

Test( "othersReview: this image and those too near its colour are left out, a survey's picture is not, and what was ticked for this very image stays", () =>
{
   const Kinds = ( own, list ) => list.map( e => U.MLROthersReview( own, e ).kind || "ok" ).join( " " );
   const all = [ "H", "O", "S", "R", "G", "B" ].map( f => E( "Z:/QXPLANTEDQX/a/" + f + ".xisf", f ) );
   assert.equal( Kinds( { file: "Z:/QXPLANTEDQX/a/H.xisf", filter: "H" }, all ), "self ok close ok ok ok", "SII is too near H-alpha" );
   assert.equal( Kinds( { file: "Z:/QXPLANTEDQX/a/O.xisf", filter: "O" }, all ), "ok self ok ok ok ok" );
   assert.equal( Kinds( { file: "Z:/QXPLANTEDQX/a/B.xisf", filter: "B" }, all ), "ok ok ok ok ok self" );
   assert.equal( Kinds( { file: "Z:/QXPLANTEDQX/b/B60.xisf", filter: "Blue" }, all ), "ok ok ok ok ok close", "the same filter with another exposure" );
   assert.equal( Kinds( { file: "Z:/QXPLANTEDQX/a/H.xisf", filter: "H" }, [ E( "Z:/QXPLANTEDQX/s/survey_halpha.fits", "Ha", { elsewhere: true } ) ] ), "ok" );
   assert.equal( Kinds( { file: "Z:/QXPLANTEDQX/a/H.xisf", filter: "H", same: true }, all ), "self ok ok ok ok ok" );
   assert.equal( Kinds( { file: "Z:/QXPLANTEDQX/a/x.xisf", filter: "" }, all ), "ok ok ok ok ok ok", "a filter that is not known is near none" );
} );

Test( "othersFieldFault: the position decides, else the target's name, else the folder", () =>
{
   const P = ( ra, dec, object, folder ) => ( { ra, dec, object, folder } );
   assert.equal( U.MLROthersFieldFault( P( 359.95, 60, "A", "x" ), P( 0.05, 60, "B", "y" ) ), "", "across 0 h" );
   assert.ok( /another part/.test( U.MLROthersFieldFault( P( 10, 0, "A", "x" ), P( 10.5, 0, "A", "x" ) ) ) );
   assert.equal( U.MLROthersFieldFault( P( 10, 80, "", "x" ), P( 11, 80, "", "y" ) ), "", "a degree of right ascension is short near the pole" );
   assert.equal( U.MLROthersFieldFault( P( NaN, NaN, "M 42", "x" ), P( 83, -5, "m42", "y" ) ), "" );
   assert.ok( /another target/.test( U.MLROthersFieldFault( P( NaN, NaN, "M 42", "x" ), P( NaN, NaN, "M 43", "x" ) ) ) );
   assert.equal( U.MLROthersFieldFault( P( NaN, NaN, "", "Z:/QXPLANTEDQX/a" ), P( NaN, NaN, "M 42", "Z:/QXPLANTEDQX/a".toUpperCase() ) ), "" );
   assert.ok( /nothing in it/.test( U.MLROthersFieldFault( P( NaN, NaN, "", "" ), P( NaN, NaN, "", "" ) ) ) );
} );

Test( "setUpOthers: the image itself and those left out for this colour are kept for the next one; none in use changes nothing; forgotten is empty", () =>
{
   const [ H, O, S, B ] = [ "H", "O", "S", "B" ].map( f => E( "Z:/QXPLANTEDQX/a/" + f + ".xisf", f ) );
   // (those remembered, but not in use: small letters)
   const Files = l => Array.from( l, e => e.off ? e.filter.toLowerCase() : e.filter ).join( "" );
   assert.equal( Files( U.MLRSetUpOthers( [], [ O, B ], [], H, false ) ), "OBh" );
   // then O: H, S and B serve it; then H again: S is left out and still kept
   assert.equal( Files( U.MLRSetUpOthers( [ O, B, H, S ], [ B, H, S ], [ O ], O, false ) ), "BHSo" );
   assert.equal( Files( U.MLRSetUpOthers( [ B, H, S, O ], [ B, O ], [ H, S ], H, false ) ), "BOhs" );
   assert.equal( Files( U.MLRSetUpOthers( [ O, B ], [], [], H, false ) ), "ob" );
   assert.equal( U.MLRSetUpOthers( [ O, B ], [ O ], [], H, true ).length, 0 );
   assert.equal( U.MLRSetUpOthers( [], [ E( "", "", { id: "a" } ), E( "", "", { id: "b" } ), E( "", "", { id: "a" } ) ], [], null, false ).length, 2, "images without a file by their names" );
} );

// ----------------------------------------------------------------------------
// EOF MLRSetUp.test.js - Released 2026-12-27
// ----------------------------------------------------------------------------
