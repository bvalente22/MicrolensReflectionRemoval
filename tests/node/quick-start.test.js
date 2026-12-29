// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - test tooling (not shipped)
// ----------------------------------------------------------------------------
// quick-start.test.js - Released 2026-12-28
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
 * The quick start, its page in the dialog and the dialog itself say the same
 * (D358, D385, D386): the page is made from docs/quick-start.md, the steps
 * have the same names, and what the quick start calls by name is in the
 * window under that name.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const QS = require( "../../tools/build-quick-start.js" );

const MARKDOWN = fs.readFileSync( QS.SOURCE, "utf8" ).replace( /\r\n/g, "\n" );

/*
 * What is emphasised in the quick start and names nothing in the window: its
 * sentences, the keys and the menu.
 */
const QUICK_START_WORDS = [
   "Use the master straight from integration.", "Have ready, if you have them:", "With several filters, start with the one whose reflections show best.",
   "Select the image and start the script:", "Start from the original, not from an image this tool has corrected before.", "Telescope and Profile:", "Check the two numbers beside Telescope,", "Other filters > Choose images...:",
   "Press Detect again", "Look at the list of sources.", "Only if the reflections were not found:", "Now make the reflections easy to see.",
   "Is every reflection gone in After?", "Find stacked reflections: only if you need it.", "Press Analyse.", "Decide about the reflections around the star.",
   "Go through the list,", "A reflection is in the image but not in the list?", "Look once more at the real image.", "Save the pattern for next time (optional).",
   "Choose Create a new image and press Apply,", "Script > MLR > MLR FixStarGlow", "Check that the right star is marked.", "Compare Before and After.",
   "Look at the edge.", "Press Apply.", "The two sections under Seldom needed", "Not every ring or shadow is a reflection.",
   "Be careful with the Shape sliders.", "Your own values stay.", "Ctrl", "Shift", "Alt", "%"
];

const DIALOG = fs.readFileSync( path.join( ROOT, "src", "ui", "MLRDialog.js" ), "utf8" );

/*
 * The texts of the interface: every string of src/ui/, without the colon, the (%) or the ", at" at its
 * end.
 */
function Labels()
{
   const labels = new Set();
   for ( const f of fs.readdirSync( path.join( ROOT, "src", "ui" ) ).filter( f => f !== path.basename( QS.TARGET ) ) )
      for ( const s of fs.readFileSync( path.join( ROOT, "src", "ui", f ), "utf8" ).match( /"(?:[^"\\\n]|\\.)*"/g ) || [] )
         labels.add( s.slice( 1, -1 ).replace( /:$/, "" ).replace( /( \(%\)|, at)$/, "" ).trim() );
   return labels;
}

Test( "quickStart (D385): the page in the dialog is made from docs/quick-start.md as it is (else run node tools/build-quick-start.js)", () =>
{
   const now = fs.readFileSync( QS.TARGET, "utf8" ).replace( /\r\n/g, "\n" );
   assert.ok( QS.WithPage( now, MARKDOWN ) === now, "src/ui/MLRQuickStartPage.js is of another quick start" );
} );

Test( "quickStart (D385): the page has its policy before anything else, no script, no address; lists, tables and headings are complete", () =>
{
   const page = QS.QuickStartPage( MARKDOWN );
   assert.ok( /<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'">/.test( page ), "the policy" );
   assert.ok( !/<(script|img|iframe|link|form|base|object|a)\b|javascript:|https?:|url\(|@import|\son\w+=/i.test( page ), "more than text" );
   for ( const tag of [ "ul", "ol", "li", "table", "tr", "td", "th", "b", "i", "p", "h2" ] )
      assert.equal( page.split( "<" + tag + ">" ).length - 1, page.split( "</" + tag + ">" ).length - 1, "<" + tag + ">" );
   assert.equal( page.split( "<h2>" ).length - 1, MARKDOWN.split( "\n" ).filter( l => l.startsWith( "## " ) ).length, "headings" );
   // no Markdown is left over
   const text = page.replace( /<style>.*<\/style>/, "" ).replace( /<[^>]+>/g, " " );
   assert.ok( !/\*\*|\]\(|^#|\|/.test( text ), "left over: " + (/.{20}(\*\*|\]\(|\|).{20}/.exec( text ) || [])[0] );
   assert.throws( () => QS.QuickStartPage( "# T\n\n> quoted\n" ), /not taken/ );
   assert.throws( () => QS.QuickStartPage( "# T\n\n![x](figures/x.png)\n" ), /not taken/ );
} );

Test( "quickStart (D358): the numbered steps have the names of the window's sections", () =>
{
   const steps = [ ...MARKDOWN.matchAll( /^## (\d)\. (.+)$/gm ) ].map( m => [ +m[1], m[2] ] );
   assert.deepEqual( steps.map( s => s[0] ), [ 1, 2, 3, 4, 5, 6, 7 ] );
   const panel = fs.readFileSync( path.join( ROOT, "src", "ui", "MLRReflectionsPanel.js" ), "utf8" );
   for ( const [ n, name ] of steps.slice( 0, 6 ) )
      assert.ok( (DIALOG + panel).includes( "\"" + n + "  " + name + ((n === 6) ? ":" : "") + "\"" ), n + " " + name );
} );

Test( "quickStart (D386): the lines to try when nothing was found have the same numbers in the window, and the steps' first lines the same words", () =>
{
   const list = /the section \*\*If the reflections were not found\*\*[^\n]*\n((?: {3}[^\n]*\n)+)/.exec( MARKDOWN );
   const numbers = list[1].split( "\n" ).filter( l => l.length > 0 ).map( l => /^ {3}(\d)\./.exec( l )[1] );
   const rows = [ ...DIALOG.matchAll( /^ {6}Try\( "(\d)", (null|leave|this\.\w+), "((?:[^"\\]|\\.)*)" \);$/gm ) ];
   assert.deepEqual( rows.map( r => r[1] ), numbers );
   const at = { 3: "Use suggested area", 4: "Search harder", 6: "Add star", 7: "Manual lattice" };
   const own = { leave: "Use suggested area", "this.searchHarderButton": "Search harder", "this.addStarButton": "Add star", "this.markButton": "Manual lattice" };
   for ( const r of rows )
      if ( r[2] !== "null" )
         assert.ok( own[r[2]] === at[r[1]] && new RegExp( "^ {3}" + r[1] + "\\. .*" + at[r[1]], "m" ).test( list[1] ), "row " + r[1] );
   for ( const hint of [ "a dark cross in the reflections", "faint dark rings are left everywhere" ] )
      assert.ok( MARKDOWN.includes( hint ) && DIALOG.includes( hint ), hint );
} );

Test( "quickStart (D386): what the quick start calls by name is in the window under that name", () =>
{
   const labels = Labels();
   // emphasis that names nothing in the window
   const words = new Set( QUICK_START_WORDS );
   const missing = [];
   for ( const m of MARKDOWN.matchAll( /\*\*([^*]+)\*\*/g ) )
   {
      const t = m[1].replace( /[.,:?]+$/, "" ).trim();
      if ( !labels.has( t ) && !labels.has( t + "..." ) && !words.has( m[1] ) )
         missing.push( m[1] );
   }
   assert.deepEqual( missing, [] );
} );

Test( "quickStart (D388): it is the first chapter of the tool's page in PixInsight's documentation, whole, its steps as sections", () =>
{
   const G = require( "../../tools/guide-to-pidoc.js" );
   const page = G.PagePidoc();
   assert.deepEqual( page.chapters.slice( 0, 2 ), [ "Quick start", "What the tool is for" ] );
   const chapter = page.pidoc.slice( page.pidoc.indexOf( "Quick start\n" ), page.pidoc.indexOf( "What the tool is for\n" ) );
   for ( const m of MARKDOWN.matchAll( /^## (.+)$/gm ) )
      assert.ok( chapter.includes( m[1].replace( /^(\d)\. /, "Step $1: " ) + "\n" ), m[1] );
   // every numbered point stays in its list: the two long lists of steps 2 and 4 are one each
   assert.equal( chapter.split( "\\list[ordered]" ).length - 1, 6 );
   assert.ok( !/\\list\[ordered:/.test( chapter ), "a list was cut" );
   assert.ok( /What you see in After/.test( chapter ) && /Double-clicking a slider resets it/.test( chapter ), "what follows an item" );
   assert.ok( /\\lref mlr_the_dialog_control_by_control \{user guide\}/.test( chapter ), "the link to the guide" );
} );

// ----------------------------------------------------------------------------
// EOF quick-start.test.js - Released 2026-12-28
// ----------------------------------------------------------------------------
