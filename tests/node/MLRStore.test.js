// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRStore.test.js - Released 2026-12-06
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
 * What the tool keeps (milestone M12, design 7.38 and 9.1's revision 8.27
 * table): paramRoundTrip, paramOld, asciiJSON, stateRead, lastSession. All
 * quick. The non-ASCII test strings are written as escapes (the source stays
 * ASCII).
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const LIB = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRStore.js" ) );
const S = LIB.context;

/*
 * A plain copy (objects made in the vm context compared with this realm's).
 */
function Plain( v )
{
   return JSON.parse( JSON.stringify( v ) );
}

/*
 * The rules every encoded text keeps (D259): no double quote, nothing
 * outside printable ASCII, a backslash only before "u" and four hex digits.
 */
function AssertSafe( encoded, what )
{
   assert.ok( encoded.indexOf( "\"" ) < 0, what + ": a double quote" );
   for ( let i = 0; i < encoded.length; ++i )
   {
      const c = encoded.charCodeAt( i );
      assert.ok( c >= 0x20 && c <= 0x7e, what + ": character " + c + " at " + i );
   }
   const bad = encoded.match( /\\(?!u[0-9a-f]{4})/g );
   assert.equal( bad, null, what + ": a backslash not before a u-escape" );
}

const ODD = [
   "a space", "two \"double\" quotes", "one \" quote", "it's", "back\\slash", "ends in a backslash\\", "\\", "tab\there",
   "line one\nline two\r\n", "$PXI_SRCDIR and $NAME", "http://host//path", "/* c */ #define x 1 % & ; < >",
   "H\u03b1 7 nm \u00b5m \u00e9 \u65e5\u672c", "\u2028\u2029", "\ud83d\ude00", "'", "''", "\\u0041 typed", "", " "
];

Test( "paramRoundTrip: objects with odd strings and an adjust of 12,000 reflections decode to the same object; the encoded text is safe", () =>
{
   const objects = [
      { name: ODD[0], list: ODD, nested: { "key with space": ODD[3], "k\"q": [ ODD[6], 1.5e-7, -0, true, null ] } },
      { trainId: "odd id \"q\" H\u03b1", focalRatio: 6.8, obstruction: 0.39 },
      ODD,
      { "": "", "\u00e9": "\u00e9" }
   ];
   const adjust = { latticeAmount: 0.85, softenEdges: 0.02, nudges: {}, ghostEdges: {}, reflections: { S1: {} } };
   for ( let i = 0; i < 12000; ++i )
      adjust.reflections.S1[(i % 7 - 3) + "," + (Math.floor( i/7 ) - 3)] =
         { amount: 0.9 + 0.001*i, slope: -0.15, nudge: [ i % 4, -1 ], by: { amount: "hand", edges: "suggested" } };
   objects.push( adjust );
   for ( const o of objects )
   {
      const text = JSON.stringify( o );
      const encoded = S.MLRParamEncode( text );
      AssertSafe( encoded, text.slice( 0, 40 ) );
      assert.deepEqual( JSON.parse( S.MLRParamDecode( encoded ) ), Plain( o ) );
      // and a second encoding of the decoded text is the same text
      assert.equal( S.MLRParamEncode( S.MLRParamDecode( encoded ) ), encoded );
   }
   // the realistic adjust through the tool's own JSON
   const real = S.MLRAdjustToJSON( S.MLRNewAdjust( { latticeAmount: 0.7, reflections: { S1: { "1,0": { amount: 0.9 } } } } ) );
   assert.equal( S.MLRAdjustToJSON( S.MLRAdjustFromJSON( S.MLRParamDecode( S.MLRParamEncode( real ) ) ) ), real );
   // whitespace outside strings is dropped, inside kept
   assert.deepEqual( JSON.parse( S.MLRParamDecode( S.MLRParamEncode( "{ \"a b\" :\n [ 1 , \"c d\" ]\t}" ) ) ), { "a b": [ 1, "c d" ] } );
   // not a string: as it is
   assert.equal( S.MLRParamEncode( null ), null );
   assert.equal( S.MLRParamDecode( undefined ), undefined );
} );

Test( "paramOld: plain JSON as M11 wrote it, {} and [] decode as they are; an icon written before M12 imports the same adjust", () =>
{
   const old = S.MLRAdjustToJSON( S.MLRNewAdjust( { latticeAmount: 1.25, ghostAmount: 0.8, forced: [ [ 120.5, 300 ] ],
                                                   reflections: { S1: { "1,0": { amount: 0.9, slope: -0.15 } } } } ) );
   assert.ok( old.indexOf( "\"" ) >= 0 );
   assert.equal( S.MLRParamDecode( old ), old );
   assert.equal( S.MLRAdjustToJSON( S.MLRAdjustFromJSON( S.MLRParamDecode( old ) ) ), old );
   for ( const t of [ "{}", "[]", "[1,2,-3.5e-2]", "true", "null", "{\"a\":\"it's\"}" ] )
   {
      assert.equal( S.MLRParamDecode( t ), t );
      assert.deepEqual( JSON.parse( S.MLRParamDecode( t ) ), JSON.parse( t ) );
   }
   // today's telescope, stacking and exclude texts as plain JSON decode as they are too
   const telescope = JSON.stringify( { focalRatio: 6.08, obstruction: 0, trainId: "test-train-1" } );
   assert.deepEqual( JSON.parse( S.MLRParamDecode( telescope ) ), JSON.parse( telescope ) );
   // the encoded form of an old text reads the same
   assert.equal( S.MLRAdjustToJSON( S.MLRAdjustFromJSON( S.MLRParamDecode( S.MLRParamEncode( old ) ) ) ), old );
} );

Test( "asciiJSON: JSON with H-alpha, micro, a CJK character and an emoji is ASCII and parses to the same object", () =>
{
   const o = { name: "H\u03b1 7 nm", unit: "\u00b5m", cjk: "\u65e5", face: "\ud83d\ude00", del: "\u007f", plain: "a \"b\" \\ c",
               "k\u00e9y": [ 1, "\u00e9" ] };
   const text = JSON.stringify( o );
   const ascii = S.MLRAsciiJSON( text );
   for ( let i = 0; i < ascii.length; ++i )
      assert.ok( ascii.charCodeAt( i ) < 0x7f, "character " + ascii.charCodeAt( i ) + " at " + i );
   assert.deepEqual( JSON.parse( ascii ), o );
   // pure ASCII is unchanged, also whitespace outside strings
   const pretty = JSON.stringify( { a: [ 1, 2 ], b: "c" }, null, 3 );
   assert.equal( S.MLRAsciiJSON( pretty ), pretty );
   assert.equal( S.MLRAsciiJSON( null ), null );
} );

Test( "stateRead: a full state, {}, damaged text, an unknown v, an opacity of 7, a preset that does not exist, a size of [ -1, 99999 ]: each a full state, every bad field its default, nothing throws", () =>
{
   const d = Plain( S.MLRDialogStateDefaults() );
   assert.deepEqual( d, { v: 1, stretch: { preset: "Auto", linked: false }, aids: { contrast: false, strength: 50, starTool: "" },
                          overlay: { outlines: true, opacity: 0.5, markers: true },
                          output: { inPlace: false, solution: true, mask: false, maskMode: "normalised", grid: false }, ghosts: false, detectAtStart: true, folds: {}, keepOpen: false,
                          size: null } );
   const full = { v: 1, stretch: { preset: "Extreme", linked: true }, aids: { contrast: true, strength: 80, starTool: "StarNet2" }, overlay: { outlines: false, opacity: 0.8, markers: false },
                  output: { inPlace: true, solution: false, mask: true, maskMode: "absolute", grid: true },
                  ghosts: true, detectAtStart: false, folds: { reflections: true, fine: true }, keepOpen: true, size: [ 1400, 900 ] };
   assert.deepEqual( Plain( S.MLRDialogStateRead( JSON.stringify( full ) ) ), full );
   assert.deepEqual( Plain( S.MLRDialogStateRead( S.MLRDialogStateText( full ) ) ), full );
   for ( const t of [ "{}", "", "{\"v\":1,", "not json", "null", "[]", "42", "{\"v\":2,\"keepOpen\":true}", undefined, null ] )
      assert.deepEqual( Plain( S.MLRDialogStateRead( t ) ), d, String( t ) );
   const bad = Object.assign( Plain( full ), { stretch: { preset: "Nuke", linked: "yes" }, size: [ -1, 99999 ],
                                                aids: { contrast: "yes", strength: 300, starTool: 7 } } );
   bad.overlay.opacity = 7;
   bad.output.maskMode = "fancy";
   bad.output.solution = 0;
   bad.detectAtStart = 0;
   bad.folds = { adjust: true, other: true, geometry: 1 };
   const r = Plain( S.MLRDialogStateRead( JSON.stringify( bad ) ) );
   assert.deepEqual( r.stretch, { preset: "Auto", linked: false } );
   assert.deepEqual( r.aids, { contrast: false, strength: 50, starTool: "" } );
   assert.equal( r.overlay.opacity, 0.5 );
   assert.equal( r.overlay.outlines, false );
   assert.equal( r.output.maskMode, "normalised" );
   assert.equal( r.output.inPlace, true );
   assert.equal( r.output.solution, true );
   assert.equal( r.detectAtStart, true );
   assert.deepEqual( r.folds, { adjust: true } );
   assert.equal( r.size, null );
   assert.equal( r.keepOpen, true );
   for ( const size of [ [ 1400.5, 900 ], [ 1400 ], [ "1400", 900 ], [ 199, 900 ], [ 900, 16385 ] ] )
      assert.equal( S.MLRDialogStateRead( JSON.stringify( Object.assign( {}, full, { size } ) ) ).size, null, JSON.stringify( size ) );
   // the text of a state with odd fields is a clean state
   assert.deepEqual( JSON.parse( S.MLRDialogStateText( { v: 1, keepOpen: true, extra: 1 } ) ), Object.assign( d, { keepOpen: true } ) );
} );

Test( "lastSession: a record with its texts round-trips; one without sources, or from before the other filters (D313) or the fit after a detection (D348), too; a damaged one reads as none", () =>
{
   const E = o => S.MLRParamEncode( JSON.stringify( o ) );
   const record = {
      v: 1, version: "0.0.1+1a6ca42", time: "2026-12-06 14:02", applied: true,
      image: { id: "Ha_master", width: 5832, height: 4375, channels: 1 },
      adjust: E( { latticeAmount: 0.8, reflections: { S1: { "1,0": { amount: 0.9 } } } } ),
      sources: E( { S1: { x: 100.5, y: 200, K: 5509.7, cx: 101, cy: 199, R: 320 } } ),
      telescope: E( { focalRatio: 6.8, trainId: "odd id \"q\" H\u03b1" } ),
      stacking: E( { key: "abc", subs: 179 } ),
      exclude: E( { areas: [ [ 0, 0, 10, 10 ] ], width: 5832, height: 4375 } ),
      others: E( { views: [ "Ha", "SII" ], tool: "" } ),
      edges: E( { auto: true, not: [ "S2" ] } )
   };
   const text = S.MLRLastSessionText( record );
   assert.equal( typeof text, "string" );
   assert.deepEqual( Plain( S.MLRLastSessionRead( text ) ), record );
   // through the Settings text too
   assert.deepEqual( Plain( S.MLRLastSessionRead( S.MLRAsciiJSON( text ) ) ), record );
   const without = Plain( record );
   delete without.sources;
   delete without.others;
   delete without.edges;
   without.stacking = null;
   const back = Plain( S.MLRLastSessionRead( S.MLRLastSessionText( without ) ) );
   assert.equal( back.sources, null );
   assert.equal( back.others, null );
   assert.equal( back.edges, null );
   assert.equal( back.stacking, null );
   assert.equal( back.adjust, record.adjust );
   // damaged: each reads as none, and nothing throws
   const damaged = [ "", "{", "null", "[]", "{\"v\":1}", JSON.stringify( Object.assign( Plain( record ), { v: 2 } ) ),
                     JSON.stringify( Object.assign( Plain( record ), { adjust: null } ) ),
                     JSON.stringify( Object.assign( Plain( record ), { adjust: "{'latticeAmount':" } ) ),
                     JSON.stringify( Object.assign( Plain( record ), { telescope: 5 } ) ),
                     JSON.stringify( Object.assign( Plain( record ), { image: { id: "", width: 1, height: 1, channels: 1 } } ) ),
                     JSON.stringify( Object.assign( Plain( record ), { image: { id: "x", width: 0, height: 1, channels: 1 } } ) ),
                     JSON.stringify( Object.assign( Plain( record ), { applied: "yes" } ) ),
                     text.slice( 0, text.length - 3 ) ];
   for ( const t of damaged )
      assert.equal( S.MLRLastSessionRead( t ), null, t.slice( 0, 60 ) );
   assert.equal( S.MLRLastSessionRead( undefined ), null );
   assert.equal( S.MLRLastSessionText( { v: 1 } ), null );
} );

Test( "Measured/<telescope> (D323): damaged records are left out; the best measured other image helps, never the image itself", () =>
{
   const T = ( sigma, more ) => Object.assign( { hole: 0.41, sigma, x: 0, y: 0, vanes: { angles: [ 43, 133 ], width: 0.02, depth: 0.5 }, ghosts: [ 405 ], star: { x: 10, y: 20 } }, more || {} );
   const list = [ { id: "A", filter: "Ha", telescope: T( 0.004 ) }, { id: "B", filter: "S", telescope: T( 0.002, { vanes: null } ) }, { id: "C", filter: "", telescope: T( 0.009 ) } ];
   const bad = [ null, 5, { id: 3, telescope: T( 0.001 ) }, { id: "D", telescope: null }, { id: "E", telescope: T( 0.001, { hole: 0 } ) }, { id: "F", telescope: T( 0.001, { ghosts: [ -1 ] } ) },
                 { id: "G", telescope: T( 0.001, { star: null } ) }, { id: "H", telescope: T( 0.001, { vanes: { angles: 43, width: 1, depth: 1 } } ) } ];
   const read = Plain( S.MLRMeasuredRead( JSON.stringify( bad.concat( list ) ) ) );
   assert.deepEqual( read, list );
   assert.equal( S.MLRMeasuredFor( read, "A" ).id, "B" );
   assert.equal( S.MLRMeasuredFor( read, "B" ).id, "A" );
   assert.equal( S.MLRMeasuredFor( read.slice( 0, 1 ), "A" ), null );
   // the sizes around the star of all of them
   read[2].telescope.ghosts = [ 408, 370 ];
   assert.deepEqual( Plain( S.MLRMeasuredFor( read, "A" ).telescope.ghosts ), [ 405, 370 ] );
   assert.deepEqual( Plain( read[1].telescope.ghosts ), [ 405 ], "the list is as it was" );
   for ( const t of [ "", "{", "null", "{}", null, undefined ] )
      assert.equal( S.MLRMeasuredRead( t ).length, 0, String( t ) );
   // no image name is kept
   const id = S.MLRMeasuredId( "my_nebula_Ha" );
   assert.match( id, /^[0-9a-f]{1,8}$/ );
   assert.equal( id, S.MLRMeasuredId( "my_nebula_Ha" ) );
   assert.notEqual( id, S.MLRMeasuredId( "my_nebula_OIII" ) );
} );

// ----------------------------------------------------------------------------
// EOF MLRStore.test.js - Released 2026-12-06
// ----------------------------------------------------------------------------
