// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test (not shipped)
// ----------------------------------------------------------------------------
// tips.test.js - Released 2026-12-30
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
 * The width of the tooltips (design section 7.100, D445): the helper that breaks
 * their lines, and that every tooltip goes through it.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const { MLRTip, MLRWrapText, MLRShortName, MLRFitName } = PJSRNode.Load( path.join( ROOT, "src", "ui", "MLRControls.js" ) ).context;
const MOST = 75;

Test( "tooltips: lines of at most 75 characters, broken between words; nothing is lost; twice gives the same", () =>
{
   const text = "Tick to show the frames without their stars, which a star removal tool that is installed in PixInsight takes out of a copy. ".repeat( 3 ).trim();
   const tip = MLRTip( text );
   const lines = tip.split( "\n" );
   assert.ok( lines.length > 4 && lines.every( t => t.length <= MOST && t === t.trim() ), tip );
   assert.ok( lines.slice( 0, -1 ).every( ( t, k ) => t.length + 1 + lines[k + 1].split( " " )[0].length > MOST ), "a line is not full" );
   assert.equal( lines.join( " " ), text );
   assert.equal( MLRTip( tip ), tip );
} );

Test( "tooltips: a short one, its own line breaks and an empty line stay; none is an empty text", () =>
{
   const own = "Basic STF: an automatic stretch.\n\n  Boosted STF: the same, much brighter.";
   assert.equal( MLRTip( own ), own );
   assert.equal( MLRTip( "x".repeat( MOST ) ), "x".repeat( MOST ) );
   assert.equal( MLRTip( "" ), "" );
   assert.equal( MLRTip( undefined ), "" );
} );

Test( "tooltips: an address or a path longer than a line is cut after one of its marks, and nowhere else is anything lost", () =>
{
   const address = "https:" + "/".repeat( 2 ) + "example.org/a-service/that/gives/pictures?width=1200&height=900&projection=TAN&object=" + "7".repeat( 90 );
   const lines = MLRTip( address ).split( "\n" );
   assert.ok( lines.length >= 3 && lines.every( t => t.length <= MOST ), lines.join( " | " ) );
   assert.equal( lines.join( "" ), address );
   assert.match( lines[0], /[^A-Za-z0-9]$/ );
   assert.ok( MLRTip( "See " + address ).split( "\n" ).every( t => t.length <= MOST ) );
} );

Test( "wrapText (D454): lines that fit a width in a font, broken between words; own line breaks stay, a number keeps its %; a longer word stays whole", () =>
{
   // (a font whose letters differ in width)
   const font = { width: t => [ ...t ].reduce( ( s, c ) => s + ((c === "i") ? 3 : ((c === "M") ? 12 : 7)), 0 ) };
   const text = "Edges: measured on 18 of 36 reflections, none suggested. The finer measurement would take about 460 s: Analyse finely.\nVane shadows: Mill iiii";
   const lines = MLRWrapText( font, text, 200 );
   assert.ok( lines.length > 3 && lines.every( t => font.width( t ) <= 200 ), lines.join( " | " ) );
   assert.equal( lines.join( " " ), text.replace( "\n", " " ) );
   assert.ok( lines.includes( "Vane shadows: Mill iiii" ) );
   assert.deepEqual( [ ...MLRWrapText( font, "a value of 50 % here", font.width( "a value of 50" ) ) ], [ "a value of 50 %", "here" ] );
   assert.deepEqual( [ ...MLRWrapText( font, "M".repeat( 40 ) + " i", 100 ) ], [ "M".repeat( 40 ), "i" ] );
   assert.deepEqual( [ ...MLRWrapText( font, "", 100 ) ], [ "" ] );
} );

Test( "shortName (D454): a name as WBPP gives it loses its middle, a short one stays", () =>
{
   const name = "masterLight_BIN_1_6248x4176_EXPOSURE_300_00s_FILTER_Ha_mono_autocrop";
   const s = MLRShortName( name );
   assert.equal( s.length, 22 );
   const [ a, b ] = s.split( "..." );
   assert.ok( name.startsWith( a ) && name.endsWith( b ) && a.length >= 9 && b.length >= 9, s );
   assert.equal( MLRShortName( "Orion_RGB_linear" ), "Orion_RGB_linear" );
   assert.equal( MLRShortName( "x".repeat( 22 ) ), "x".repeat( 22 ) );
} );

Test( "fitName (D454): as much of a name as a control has room for, its two ends", () =>
{
   const font = { width: t => 10*t.length };
   const name = "masterLight_BIN_1_FILTER_Ha_mono_autocrop";
   assert.equal( MLRFitName( font, name, 10*name.length ), name );
   const s = MLRFitName( font, name + "_mlr", 200 );
   assert.equal( s.length, 20 );
   const [ a, b ] = s.split( "..." );
   assert.ok( name.startsWith( a ) && b.endsWith( "_mlr" ) && Math.abs( a.length - b.length ) <= 1, s );
   assert.equal( MLRFitName( font, name, -50 ), "m...p" );
   assert.equal( MLRFitName( font, "", 0 ), "" );
} );

Test( "tooltips: every one in the sources goes through MLRTip()", () =>
{
   const bare = [];
   let n = 0;
   const Look = folder =>
   {
      for ( const e of fs.readdirSync( folder, { withFileTypes: true } ) )
      {
         const file = path.join( folder, e.name );
         if ( e.isDirectory() )
            Look( file );
         else if ( e.name.endsWith( ".js" ) )
            fs.readFileSync( file, "utf8" ).split( /\r?\n/ ).forEach( ( line, k ) =>
            {
               if ( !/\.toolTip = |\.setToolTip\(/.test( line ) || /\.toolTip = "";/.test( line ) )
                  return;
               ++n;
               if ( !/\.toolTip = MLRTip\( |\.setToolTip\( [^,]+, MLRTip\( /.test( line ) )
                  bare.push( e.name + ":" + (k + 1) );
            } );
      }
   };
   Look( path.join( ROOT, "src" ) );
   assert.deepEqual( bare, [] );
   assert.ok( n > 200, n + " tooltips" );
} );

// ----------------------------------------------------------------------------
// EOF tips.test.js - Released 2026-12-30
// ----------------------------------------------------------------------------
