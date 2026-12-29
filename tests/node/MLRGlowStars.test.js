// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRGlowStars.test.js - Released 2026-12-28
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.11
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * MLR FixStarGlow, the stars (D375, design section 14): the images a colour
 * image was made from, the notes of the logs and of the open images, which
 * note belongs to which colour, and where the ghosts' light was.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const G = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRGlowStars.js" ) ).context;
const Plain = x => JSON.parse( JSON.stringify( x ) );

const CC = names => "<instance class=\"ChannelCombination\" version=\"256\" enabled=\"true\"><parameter id=\"colorSpace\" value=\"RGB\"/>" +
   "<table id=\"channels\" rows=\"3\">" + names.map( n => "<tr><td id=\"enabled\" value=\"" + (n !== null) + "\"/><td id=\"id\">" + (n || "") +
   "</td></tr>" ).join( "" ) + "</table></instance>";
const PM = ( e, single ) => "<instance class=\"PixelMath\" version=\"256\"><parameter id=\"expression\">" + e[0] + "</parameter><parameter id=\"expression1\">" +
   (e[1] || "") + "</parameter><parameter id=\"expression2\">" + (e[2] || "") + "</parameter><parameter id=\"useSingleExpression\" value=\"" + single + "\"/></instance>";
const Combined = xml => Plain( G.MLRGlowCombinations( G.MLRHistoryDetailFromXML( xml ) ) );

/*
 * A log's text: one session that applied once.
 */
function Log( o )
{
   const R = [ { t: 0, e: "start", at: o.at, image: { id: o.image, width: 4000, height: 3000 }, header: { OBJECT: o.object || "Field 1", FILTER: o.filter } },
               { t: 5, e: "action", name: "fitEdges" },
               { t: 60, e: "apply", ok: o.ok !== false, mode: "newWindow", windows: o.windows },
               { t: 60, e: "fitRecord", optics: { filter: o.filter }, frame: [ 4000, 3000, 1 ],
                 patterns: [ { source: "S1", star: [ 0.25, 0.8 ], R: 440 } ],
                 around: o.around || [ { source: "S1", R: 400, at: [ -0.1, 0.05 ], hole: 0.45, light: [ 2e-4 ], error: 0.1, drawn: true } ] } ];
   return R.map( r => JSON.stringify( r ) ).join( "\n" ) + "\n";
}

const Note = o => G.MLRGlowNotesFromLog( Log( o ) )[0];

Test( "glow stars: the images of a ChannelCombination and of PixelMath, the latest step first", () =>
{
   assert.deepEqual( Combined( CC( [ "Red_mlr", "Green_mlr_1", null ] ) ), [ { step: "ChannelCombination", channels: [ [ "Red_mlr" ], [ "Green_mlr_1" ], [] ] } ] );
   assert.deepEqual( Combined( PM( [ "0.9*R_mlr + 0.1*Ha", "G_mlr", "B_mlr" ], false ) )[0].channels, [ [ "R_mlr", "Ha" ], [ "G_mlr" ], [ "B_mlr" ] ] );
   assert.deepEqual( Combined( PM( [ "$T*k" ], true ) )[0].channels, [ [ "T", "k" ], [ "T", "k" ], [ "T", "k" ] ] );
   assert.deepEqual( Combined( CC( [ "a", "b", "c" ] ) + PM( [ "$T*2" ], true ) ).map( c => c.step ), [ "PixelMath", "ChannelCombination" ] );
   assert.deepEqual( Combined( "" ), [] );
} );

Test( "glow stars: a log's note has the star, its ghosts and when it was written; a failed Apply and a broken line give none", () =>
{
   const n = Plain( Note( { at: "2026-12-28T03:50:29Z", image: "Green", windows: [ "Green_mlr", "Green_mlr_mask" ], filter: "G" } ) );
   assert.deepEqual( n.ids, [ "Green_mlr" ] );
   assert.equal( n.at, Date.UTC( 2026, 11, 28, 3, 50, 29 ) + 60000 );
   assert.equal( n.object, "Field 1" );
   const s = n.stars[0];
   assert.deepEqual( [ s.x, s.y, s.exact, s.disc ], [ 1000, 2400, false, 440 ] );
   assert.ok( Math.abs( s.ghosts[0].x + 40 ) < 1e-9 && Math.abs( s.ghosts[0].y - 20 ) < 1e-9 && Math.abs( s.ghosts[0].sigma - 2e-5 ) < 1e-12 && s.ghosts[0].removed );
   assert.equal( G.MLRGlowNotesFromLog( Log( { at: "2026-12-28T03:50:29Z", image: "a", windows: [], filter: "G", ok: false } ) ).length, 0 );
   assert.equal( G.MLRGlowNotesFromLog( "{\"t\":0,\"e\":\"start\",\n{\"t\":1,\"e\":\"fitRecord\"}\nnot a line" ).length, 0 );
   // in place: the image keeps its own name; a month before March
   const p = Plain( Note( { at: "2028-02-29T00:00:00Z", image: "Green", windows: [], filter: "G" } ) );
   assert.deepEqual( p.ids, [ "Green" ] );
   assert.equal( p.at, Date.UTC( 2028, 1, 29 ) + 60000 );
} );

Test( "glow stars: each colour gets the note of the image it was made from, the newest one written before the colour image", () =>
{
   const notes = [ Note( { at: "2026-12-20T10:00:00Z", image: "Red", windows: [ "Red_mlr" ], filter: "R" } ),
                   Note( { at: "2026-12-21T10:00:00Z", image: "Red", windows: [ "Red_mlr_1" ], filter: "R" } ),
                   Note( { at: "2026-12-20T11:00:00Z", image: "Green", windows: [ "Green_mlr" ], filter: "G" } ),
                   Note( { at: "2026-12-22T11:00:00Z", image: "Green", windows: [ "Green_mlr" ], filter: "G" } ),
                   Note( { at: "2026-12-20T12:00:00Z", image: "Blue", windows: [ "Blue_mlr" ], filter: "B" } ) ];
   const frame = { width: 4000, height: 3000, object: "Field 1" };
   const Pick = ( names, before ) => G.MLRGlowMatch( G.MLRGlowCombinations( G.MLRHistoryDetailFromXML( CC( names ) ) ), notes, frame, before );
   const Index = m => [ ...m.notes ].map( n => notes.indexOf( n ) );
   let m = Pick( [ "Red_mlr_1", "Green_mlr", "Blue_mlr" ], null );
   assert.deepEqual( [ Index( m ), m.how ], [ [ 1, 3, 4 ], "names" ] );
   // Red_mlr is not Red_mlr_1; an earlier colour image has the earlier Green
   m = Pick( [ "Red_mlr", "Green_mlr", "Blue_mlr" ], Date.UTC( 2026, 11, 21 ) );
   assert.deepEqual( Index( m ), [ 0, 2, 4 ] );
   // registered after the correction: the name goes on
   m = Pick( [ "Red_mlr_1_registered", "Green_mlr_registered", "Other" ], null );
   assert.deepEqual( Index( m ), [ 1, 3, -1 ] );
   // renamed images: the newest of the same object, size and filters; of another object, none
   m = Pick( [ "a", "b", "c" ], null );
   assert.deepEqual( [ Index( m ), m.how ], [ [ 1, 3, 4 ], "filters" ] );
   m = G.MLRGlowMatch( [], notes, { width: 4000, height: 3000, object: "Field 2" }, null );
   assert.deepEqual( [ Index( m ), m.how ], [ [ -1, -1, -1 ], "" ] );
   m = G.MLRGlowMatch( [], notes, { width: 4000, height: 3000, object: "" }, null );
   assert.equal( m.how, "" );
} );

Test( "glow stars: an open corrected image's own notes give the star exactly, and win over a log", () =>
{
   const image = { id: "Green_mlr", width: 4000, height: 3000, filter: "G" };
   const properties = {
      sources: [ { id: "S1", x: 1010.5, y: 2391.25, lattices: [ { accepted: true, discRadius: 441 } ] }, { id: "S2", x: 5, y: 5, lattices: [ { accepted: false, discRadius: 90 } ] } ],
      ghosts: [ { id: "S1G418", R0: 418, cx: 970.5, cy: 2401.25, epsilon: 0.43, selected: true, accepted: true, perChannel: [ { amplitude: 1.6e-4 } ] },
                { id: "S1G90", R0: 90, cx: 970.5, cy: 2401.25, epsilon: 0.3, selected: false, accepted: false, perChannel: [] } ],
      adjust: { stacks: { S1: { edges: { ghosts: { G418: { sigma: 7e-6, amounts: [ 1.7e-4 ] } } } } } } };
   const own = G.MLRGlowNoteFromProperties( image, properties );
   const s = Plain( own ).stars;
   assert.equal( s.length, 1 );
   assert.deepEqual( s[0].ghosts, [ { x: -40, y: 10, R: 418, hole: 0.43, light: 1.7e-4, sigma: 7e-6, removed: true } ] );
   assert.equal( G.MLRGlowNoteFromProperties( image, { sources: [], ghosts: [] } ), null );
   const log = Note( { at: "2026-12-22T11:00:00Z", image: "Green", windows: [ "Green_mlr" ], filter: "G" } );
   const m = G.MLRGlowMatch( G.MLRGlowCombinations( G.MLRHistoryDetailFromXML( CC( [ "x", "Green_mlr", "y" ] ) ) ), [ log, own ], { width: 4000, height: 3000 }, null );
   assert.ok( m.notes[1] === own );
} );

Test( "glow stars: the colours' stars are joined, scaled to the image's size, and the ghosts' light has its bounds", () =>
{
   const Of = ( id, around ) => Note( { at: "2026-12-22T11:00:00Z", image: id, windows: [ id ], filter: id, around } );
   const notes = [ Of( "R", [ { source: "S1", R: 440, at: [ -0.1, 0 ], hole: 0.45, light: [ 2e-4 ], error: 0.1, drawn: true } ] ), Of( "G" ), null ];
   const stars = G.MLRGlowStarsOf( notes, 4000, 3000 );
   assert.equal( stars.length, 1 );
   assert.ok( stars[0].channels[2] === null && stars[0].channels[0].removed );
   const r = G.MLRGlowRegion( stars[0] );
   assert.ok( Math.abs( r.outer - 484 ) < 1e-6 && Math.abs( r.clear - (180 - Math.hypot( 40, 20 )) ) < 1e-6 && r.ghosts === 2, JSON.stringify( r ) );
   // drizzled x2: everything twice as large; another shape: not used
   const big = G.MLRGlowStarsOf( notes, 8000, 6000 );
   assert.ok( Math.abs( big[0].x - 2000.5 ) < 1e-6 && Math.abs( G.MLRGlowRegion( big[0] ).outer - 968 ) < 1e-6 );
   assert.equal( G.MLRGlowStarsOf( notes, 4000, 4000 ).length, 0 );
   // no ghost known: the size of the pattern's reflections
   const none = G.MLRGlowStarsOf( [ Of( "R", [] ), null, null ], 4000, 3000 );
   assert.deepEqual( Plain( G.MLRGlowRegion( none[0] ) ), { clear: 0, outer: 440, ghosts: 0 } );
} );

// ----------------------------------------------------------------------------
// EOF MLRGlowStars.test.js - Released 2026-12-28
// ----------------------------------------------------------------------------
