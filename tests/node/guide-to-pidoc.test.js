// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// guide-to-pidoc.test.js - Released 2026-12-06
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
 * tools/guide-to-pidoc.js (milestone M13; design 11 (a) 3, D275; 9.1's
 * guideToPidoc and guideConverts): small pieces of Markdown, each construct
 * of the subset, the reserved characters, and what stops the conversion;
 * then the guide itself.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const G = require( "../../tools/guide-to-pidoc.js" );

const FRAME = [ "# The guide", "", "Opening line.", "", "## What the tool is for", "", "Why.", "", "## Installing and updating", "",
                "Install.", "", "## A first run", "", "Run.", "", "## The dialog, control by control", "", "Controls.", "" ];

/*
 * The PIDoc of a guide made of the frame and the given tail lines.
 */
function Convert( tail )
{
   return G.GuideToPidoc( FRAME.concat( tail ).join( "\n" ) );
}

/*
 * The line number a conversion stops at.
 */
function StopLine( tail, re )
{
   try
   {
      Convert( tail );
   }
   catch ( x )
   {
      assert.ok( x instanceof G.GuideError, String( x ) );
      if ( re !== undefined )
         assert.match( x.message, re );
      return x.line;
   }
   assert.fail( "the conversion did not stop: " + tail.join( " / " ) );
   return 0;
}

Test( "guideToPidoc: the frame, the brief, the description and usage chapters, and a section per further chapter", () =>
{
   const r = Convert( [ "## More", "", "Text.", "", "### Part", "", "Part text.", "", "#### Piece", "", "Piece text." ] );
   const p = r.pidoc;
   assert.ok( !/\\title/.test( p ), "a script document carries no \\title" );
   for ( const want of [ /\\documentclass PIScriptDoc/, /\\script MicrolensReflectionRemoval/, /\\keywords \{/, /\\author \{\s*Brian Valente\s*\}/,
                         /\\copyright \{\s*2026 Brian Valente\s*\}/, /\\brief \{\s*Opening line\.\s*\}/, /\\make\s*$/ ] )
      assert.match( p, want );
   // the order: description, usage, then the sections
   const at = s => p.indexOf( s );
   assert.ok( at( "\\description {" ) < at( "Why." ) && at( "Why." ) < at( "\\usage {" ), "Why. is in the description" );
   assert.ok( at( "\\usage {" ) < at( "\\subsection {\n      Installing and updating" ) &&
              at( "Controls." ) < at( "\\section {\n   More\n}" ), "the usage chapters are subsections" );
   assert.match( p, /\\section \{\n   More\n\} \{\n   Text\.\n\n   \\subsection \{\n      Part\n   \} \{\n      Part text\.\n\n      \\division \{\n         Piece\n      \} \{\n         Piece text\.\n      \}\n   \}\n\}/ );
   assert.deepEqual( r.chapters, [ "What the tool is for", "Installing and updating", "A first run", "The dialog, control by control", "More" ] );
   // the opening's first paragraph is only the brief
   assert.equal( (p.match( /Opening line\./g ) || []).length, 1 );
} );

Test( "guideToPidoc: inline code, strong, emphasis, lists, tables, links and a figure", () =>
{
   const r = Convert( [ "## More", "", "A **strong** word, an *emphasis*, and `a\\b<c>\\x` code; see [the part](#the-part) or [PixInsight](https://pixinsight.com/).", "",
                        "- one", "- two", "  - two a", "  - two b", "- three", "", "3. third", "4. fourth", "   - fourth a", "",
                        "| Message | Meaning |", "|---|---|", "| \"a\" | **b** `c|d` |", "",
                        "![The dialog, after a search.](figures/dialog.png)", "", "### The part", "", "Here." ] );
   const p = r.pidoc;
   assert.ok( p.includes( "A \\s {strong} word, an \\e {emphasis}, and \\c {a\\\\b&lt;c&gt;\\\\x} code; see \\lref mlr_the_part {the part} or " +
                          "\\xref https://pixinsight.com/ {PixInsight}." ), p );
   assert.ok( p.includes( "\\label mlr_the_part" ), "a linked heading gets its label" );
   assert.ok( !p.includes( "\\label mlr_more" ), "a heading no link names gets none (no unreferenced label)" );
   assert.match( p, /\\list \{\n\s+\{\n\s+one\n\s+\}\n\s+\{\n\s+two\n\s+\\list \{\n\s+\{\n\s+two a\n\s+\}\n\s+\{\n\s+two b\n\s+\}\n\s+\}\n\s+\}\n\s+\{\n\s+three\n\s+\}\n\s+\}/ );
   assert.match( p, /\\list\[ordered:3\] \{\n\s+\{\n\s+third\n\s+\}\n\s+\{\n\s+fourth\n\s+\\list \{\n\s+\{\n\s+fourth a/ );
   assert.ok( p.includes( "\\table[header] {\n      { { Message } { Meaning } }\n      { { \"a\" } { \\s {b} \\c {c|d} } }\n   }" ), p );
   assert.ok( p.includes( "\\figure {\n      \\figtag The dialog, after a search.\n      \\image figures/dialog.png\n   }" ), p );
   assert.deepEqual( r.figures, [ "figures/dialog.png" ] );
} );

Test( "guideToPidoc: the reserved characters are escaped; two hyphens and #: stay literal", () =>
{
   const p = Convert( [ "## More", "", "50 % of {a} [b] \\c & d < e > f -- g --- h #:i \\\\ j" ] ).pidoc;
   assert.ok( p.includes( "50 \\% of \\{a\\} \\[b\\] \\\\c &amp; d &lt; e &gt; f -&#45; g -&#45;&#45; h &#35;:i \\\\ j" ), p );
   assert.equal( G.EscapeText( "a\\b{c}[d]%e" ), "a\\\\b\\{c\\}\\[d\\]\\%e" );
   assert.equal( G.Slug( "The dialog, control by control" ), "the-dialog-control-by-control" );
} );

Test( "guideToPidoc: Markdown outside the subset stops the conversion at its line", () =>
{
   const base = FRAME.length + 3;   // the tail's third line, after "## More" and a blank line
   const cases = [
      [ [ "> quoted" ], /block quote/ ],
      [ [ "```", "code", "```" ], /fenced code/ ],
      [ [ "---" ], /horizontal rule/ ],
      [ [ "<div>x</div>" ], /raw HTML/ ],
      [ [ "Text with <b>bold</b>." ], /raw HTML/ ],
      [ [ "##### deep" ], /level 5/ ],
      [ [ "A ![picture](figures/a.png) inline." ], /image inside a paragraph/ ],
      [ [ "See [x](other.md)." ], /only #heading or https/ ],
      [ [ "See [x](#nowhere)." ], /no heading/ ],
      [ [ "An **open strong." ], /not closed/ ],
      [ [ "An `open code." ], /not closed/ ],
      [ [ "[ref]: https://example.invalid/" ], /reference definition/ ],
      [ [ "| a | b |", "| c | d |" ], /\|---\|/ ],
      [ [ "| a | b |", "|---|---|", "| c |" ], /row of 1 cells/ ],
      [ [ "![A figure](elsewhere/a.png)" ], /file of figures/ ],
      [ [ "    indented code" ], /indented code/ ],
      [ [ "Text", "- a list straight after" ], /blank line/ ] ];
   for ( const [ tail, re ] of cases )
   {
      const line = StopLine( [ "## More", "" ].concat( tail ), re );
      assert.ok( line >= base && line <= base + tail.length, re + ": line " + line + ", expected from " + base );
   }
   // the frame itself
   assert.ok( StopLine( [ "## More", "", "# A second title" ], /second title/ ) === base );
   assert.throws( () => G.GuideToPidoc( "No title.\n" ), /line 1: the guide must start with its title/ );
   assert.throws( () => G.GuideToPidoc( FRAME.slice( 0, 8 ).join( "\n" ) + "\n## A first run\n\nx\n" ), /must be "Installing and updating"/ );
   assert.throws( () => G.GuideToPidoc( FRAME.join( "\n" ).replace( "Opening line.", "x".repeat( 257 ) ) ), /at most 256 characters/ );
   assert.throws( () => Convert( [ "## A first run", "", "again" ] ), /second heading/ );
   assert.throws( () => Convert( [] ), /no chapter after the usage chapters/ );
   assert.throws( () => G.GuideToPidoc( FRAME.join( "\n" ).replace( "Install.", "### In\n\nx\n\n#### Too deep\n\ny" ) + "\n## More\n\nz\n" ), /deepest there/ );
} );

Test( "guideConverts: docs/user-guide.md converts without a stop, and every figure it names is in docs/figures/", () =>
{
   const text = fs.readFileSync( G.GUIDE, "utf8" );
   const r = G.GuideToPidoc( text );
   assert.ok( r.brief.length > 50 && r.brief.length <= 256, "the brief: " + r.brief );
   assert.ok( !/\(draft\)/.test( text.split( "\n" )[0] ), "the title still says draft" );
   assert.ok( r.figures.length > 0, "no figure" );
   const missing = r.figures.filter( f => !fs.existsSync( path.join( ROOT, "docs", f ) ) );
   assert.deepEqual( missing, [], "figures missing from docs/figures/" );
   for ( const want of [ "What is kept on your computer", "Messages", "Limits", "The outputs", "Process icons, batches and the history" ] )
      assert.ok( r.chapters.includes( want ), "no chapter " + want );
} );

Test( "guideConverts (D415): MLR Compare's page: its own script, steps, figures that are there, a link to the tool's page and one back", () =>
{
   const r = G.PagePidoc( G.PAGES[2] );
   assert.match( r.pidoc, /\\script MLRCompare\n/ );
   assert.match( r.pidoc, /\\relatedscript MicrolensReflectionRemoval\n/ );
   for ( const n of [ 1, 2, 3, 4 ] )
      assert.ok( r.pidoc.includes( "Step " + n + ": " ), "step " + n );
   assert.deepEqual( r.chapters, [ "What the script is for", "Step by step", "The window, control by control", "What is kept, and what else it starts", "Messages", "Limits" ] );
   // PixInsight's rules for certified developers: a script's page names the
   // files it writes and the programs it starts
   assert.match( r.pidoc, /mlr_compare_/ );
   assert.match( r.pidoc, /File Explorer/ );
   assert.ok( r.figures.length > 0, "no figure" );
   assert.deepEqual( r.figures.filter( f => !fs.existsSync( path.join( ROOT, "docs", f ) ) ), [], "figures missing from docs/figures/" );
   assert.match( G.PagePidoc().pidoc, /\\sref MLRCompare \{[^}]+\}[\s\S]*\\relatedscript MLRCompare\n/ );
} );

Test( "guideConverts (D408): MLR FixStarGlow's page: its own script, steps, a link to the other page with the script listed as related; both scripts' pages have their feature ids", () =>
{
   const page = G.PAGES[1];
   const r = G.PagePidoc( page );
   assert.match( r.pidoc, /\\script MLRFixStarGlow\n/ );
   assert.match( r.pidoc, /\\sref MicrolensReflectionRemoval \{quick start\}/ );
   assert.equal( (r.pidoc.match( /\\relatedscript MicrolensReflectionRemoval\n/g ) || []).length, 1 );
   assert.deepEqual( r.chapters.slice( 0, 4 ), [ "What the script is for", "When to run it", "Step by step", "The window, control by control" ] );
   for ( const n of [ 1, 2, 3, 4 ] )
      assert.ok( r.pidoc.includes( "Step " + n + ": " ), "step " + n );
   for ( const want of [ "Messages", "Limits", "Process icons and the history" ] )
      assert.ok( r.chapters.includes( want ), "no chapter " + want );
   assert.ok( r.figures.length > 0, "no figure" );
   assert.deepEqual( r.figures.filter( f => !fs.existsSync( path.join( ROOT, "docs", f ) ) ), [], "figures missing from docs/figures/" );
   // the user guide names the page, so the tool's page links to it too
   assert.match( G.PagePidoc().pidoc, /\\sref MLRFixStarGlow \{[^}]+\}[\s\S]*\\relatedscript MLRFixStarGlow\n/ );
   // PixInsight finds a page by the script's feature id
   const ids = [ "MicrolensReflectionRemoval.js", "MLRFixStarGlow.js", "MLRCompare.js" ].map( n =>
      /^#feature-id\s+([^\s:]+)/m.exec( fs.readFileSync( path.join( ROOT, "src", n ), "utf8" ) )[1] );
   assert.deepEqual( G.PAGES.map( p => p.id ), ids );
   for ( const [ file, name ] of [ [ "MLRDialog.js", ids[0] ], [ "MLRGlowDialog.js", ids[1] ], [ "MLRCompareDialog.js", ids[2] ] ] )
      assert.equal( /^#define MLR_\w+_PAGE_ID +"([^"]+)"/m.exec( fs.readFileSync( path.join( ROOT, "src", "ui", file ), "utf8" ) )[1], name );
   // a page the script does not know is still refused
   assert.throws( () => G.GuideToPidoc( fs.readFileSync( page.guide, "utf8" ).replace( "](user-guide.md)", "](other.md)" ), undefined, page ), /only #heading or https/ );
} );

// PixInsight 1.9.6 sorts a menu by the codes of the characters ("MLR" comes
// before "Mic") and shows no "&" (seen in its own menu, 2026-12-30).
Test( "menu (D437): the main script first, then MLR FixStarGlow, then MLR Compare, and each named in the menu as in its window's title", () =>
{
   const entries = [ "MicrolensReflectionRemoval.js", "MLRFixStarGlow.js", "MLRCompare.js" ].map( n =>
   {
      const text = fs.readFileSync( path.join( ROOT, "src", n ), "utf8" );
      return { item: /^#feature-id\s+[^\s:]+ : MLR > (.+?)\s*$/m.exec( text )[1], title: /^#define TITLE\s+"([^"]+)"/m.exec( text )[1] };
   } );
   assert.deepEqual( entries.map( e => e.item ).sort(), entries.map( e => e.item ) );
   assert.deepEqual( entries.map( e => e.item.replace( "&", "" ) ), entries.map( e => e.title ) );
   assert.deepEqual( entries.map( e => e.title ), [ "MicroLensReflection Removal", "MLR FixStarGlow", "MLR Compare" ] );
} );

// ----------------------------------------------------------------------------
// EOF guide-to-pidoc.test.js - Released 2026-12-06
