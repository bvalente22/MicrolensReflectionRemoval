// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - release tool (not shipped)
// ----------------------------------------------------------------------------
// build-quick-start.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.21
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The pages that the Help buttons show where PixInsight's documentation does not
 * have them, from the Markdown that stays the one source of their text: the
 * tool's (D385) from docs/quick-start.md, MLR FixStarGlow's (D408) from
 * docs/fixstarglow.md and MLR BeforeAfter's (D415) from docs/beforeafter.md, both
 * up to the chapter on the script's controls. Run it from the project
 * root after every change of one of them:
 *
 *    node tools/build-quick-start.js [--check]
 *
 * It writes the lines between the two marks of src/ui/MLRQuickStartPage.js,
 * MLRGlowHelpPage.js and MLRBeforeAfterHelpPage.js, and nothing else of those
 * files; --check only
 * compares them (as tests/node/quick-start.test.js does) and exits 1 when they
 * differ.
 *
 * Each page is one self-contained HTML text with a content-security policy
 * that allows its own style and nothing else: no script, no image, no
 * address. The Markdown it takes: #, ## and ### headings, paragraphs, lists
 * (nested, with paragraphs and tables in their items), tables, **strong**,
 * *emphasis*, `code`, and links, of which the text alone is kept. Of
 * the other scripts' pages the figures are left out. Anything else stops it.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );

const ROOT = path.resolve( __dirname, ".." );
const SOURCE = path.join( ROOT, "docs", "quick-start.md" );
const TARGET = path.join( ROOT, "src", "ui", "MLRQuickStartPage.js" );
const PAGES = [
   { source: SOURCE, target: TARGET, title: "Quick start", until: null },
   { source: path.join( ROOT, "docs", "fixstarglow.md" ), target: path.join( ROOT, "src", "ui", "MLRGlowHelpPage.js" ), title: "MLR FixStarGlow",
     until: "## The window, control by control" },
   { source: path.join( ROOT, "docs", "beforeafter.md" ), target: path.join( ROOT, "src", "ui", "MLRBeforeAfterHelpPage.js" ), title: "MLR BeforeAfter",
     until: "## The window, control by control" }
];
const BEGIN = "   // the page: made by tools/build-quick-start.js from docs/";   // and the source's name
const END = "   // the end of the page";
const LINE = 120;   // characters of the page per line of source

const POLICY = "default-src 'none'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'";
const STYLE = [
   "body { font: 15px/1.5 'Segoe UI', 'Open Sans', 'Helvetica Neue', Arial, sans-serif; color: #202428; background: #fbfbfa; margin: 0 auto; padding: 8px 28px 40px; max-width: 46em; }",
   "h1 { font-size: 24px; line-height: 1.25; margin: 16px 0 8px; }",
   "h2 { font-size: 18px; margin: 28px 0 8px; padding: 5px 10px; background: #e4e3da; color: #0a50a8; }",
   "p, ul, ol, table { margin: 8px 0; }",
   "ul, ol { padding-left: 26px; }",
   "li { margin: 5px 0; }",
   "table { border-collapse: collapse; }",
   "th, td { border: 1px solid #c9c8c0; padding: 4px 9px; text-align: left; vertical-align: top; }",
   "th { background: #eeede6; }",
   "tr td:first-child { width: 45%; }"
];
const STYLE_H3 = " h3 { font-size: 16px; margin: 20px 0 6px; color: #0a50a8; }";   // on a page that has them

function Escape( s )
{
   return s.replace( /&/g, "&amp;" ).replace( /</g, "&lt;" ).replace( />/g, "&gt;" );
}

/*
 * Inline Markdown to HTML. Code first, so that nothing inside it is read.
 */
function Inline( text )
{
   return text.split( /(`[^`]*`)/ ).map( part =>
   {
      if ( part.length > 1 && part.startsWith( "`" ) )
         return "<code>" + Escape( part.slice( 1, -1 ) ) + "</code>";
      return Escape( part ).replace( /\[([^\]]+)\]\([^)\s]+\)/g, "$1" )
                           .replace( /\*\*([^*]+)\*\*/g, "<b>$1</b>" )
                           .replace( /(^|[^*\w])\*([^*\s][^*]*)\*(?![*\w])/g, "$1<i>$2</i>" );
   } ).join( "" );
}

function Cells( row )
{
   return row.trim().replace( /^\|/, "" ).replace( /\|$/, "" ).split( "|" ).map( c => c.trim() );
}

/*
 * Lines of Markdown to HTML blocks. inItem: a single paragraph is written
 * without <p>.
 */
function Blocks( lines, inItem )
{
   const out = [];
   let i = 0;
   const Item = line => /^(-|\d+\.)(\s+)(.*)$/.exec( line );
   while ( i < lines.length )
   {
      const line = lines[i];
      if ( line.trim().length === 0 )
      {
         ++i;
         continue;
      }
      const heading = /^(#{1,3}) (.+)$/.exec( line );
      if ( heading !== null )
      {
         out.push( { html: "<h" + heading[1].length + ">" + Inline( heading[2] ) + "</h" + heading[1].length + ">" } );
         ++i;
         continue;
      }
      if ( line.startsWith( "|" ) )
      {
         const rows = [];
         for ( ; i < lines.length && lines[i].startsWith( "|" ); ++i )
            rows.push( lines[i] );
         if ( rows.length < 3 || !/^\|[\s:|-]+$/.test( rows[1] ) )
            throw new Error( "build-quick-start: a table without its line of dashes: " + rows[0] );
         const Row = ( r, tag ) => "<tr>" + Cells( r ).map( c => "<" + tag + ">" + Inline( c ) + "</" + tag + ">" ).join( "" ) + "</tr>";
         out.push( { html: "<table>" + Row( rows[0], "th" ) + rows.slice( 2 ).map( r => Row( r, "td" ) ).join( "" ) + "</table>" } );
         continue;
      }
      const first = Item( line );
      if ( first !== null )
      {
         const ordered = first[1] !== "-";
         const items = [];
         while ( i < lines.length )
         {
            const m = Item( lines[i] );
            if ( m === null || (m[1] !== "-") !== ordered )
               break;
            const indent = ordered ? 3 : 2;
            const own = [ m[3] ];
            for ( ++i; i < lines.length && (lines[i].trim().length === 0 || /^\s/.test( lines[i] )); ++i )
            {
               if ( lines[i].trim().length > 0 && lines[i].slice( 0, indent ).trim().length > 0 )
                  throw new Error( "build-quick-start: an item's line is indented by less than " + indent + ": " + lines[i] );
               own.push( lines[i].slice( indent ) );
            }
            items.push( "<li>" + Blocks( own, true ) + "</li>" );
         }
         const start = ordered ? parseInt( first[1], 10 ) : 1;
         out.push( { html: ordered ? "<ol" + ((start !== 1) ? " start=\"" + start + "\"" : "") + ">" + items.join( "" ) + "</ol>" : "<ul>" + items.join( "" ) + "</ul>" } );
         continue;
      }
      if ( /^(#|>|```|!\[|---|\*\s|\s)/.test( line ) )
         throw new Error( "build-quick-start: not taken: " + line );
      const words = [];
      for ( ; i < lines.length && lines[i].trim().length > 0 && !lines[i].startsWith( "|" ) && Item( lines[i] ) === null; ++i )
         words.push( lines[i].trim() );
      out.push( { paragraph: true, text: Inline( words.join( " " ) ) } );
   }
   const single = inItem && out.filter( b => b.paragraph ).length === 1;
   return out.map( b => b.paragraph ? (single ? b.text : "<p>" + b.text + "</p>") : b.html ).join( "" );
}

/*
 * The page of a Markdown text (page: one of PAGES; the quick start when it is
 * not given).
 */
function QuickStartPage( markdown, page = PAGES[0] )
{
   let lines = markdown.split( /\r?\n/ );
   if ( page.until !== null )
   {
      const end = lines.indexOf( page.until );
      if ( end < 0 )
         throw new Error( "build-quick-start: no line \"" + page.until + "\" in " + path.basename( page.source ) );
      lines = lines.slice( 0, end ).filter( l => !l.startsWith( "![" ) );
   }
   const body = Blocks( lines, false );
   if ( /<(script|img|iframe|link|form|base|object)\b|javascript:|https?:|\son\w+=/i.test( body ) )
      throw new Error( "build-quick-start: the page would hold more than text" );
   return "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"" + POLICY +
          "\"><title>" + page.title + "</title><style>" + STYLE.join( " " ) + (body.includes( "<h3>" ) ? STYLE_H3 : "") + "</style></head><body>" + body + "</body></html>";
}

/*
 * The page as lines of JavaScript: strings of at most LINE characters, cut at
 * spaces. Every character outside ASCII is written as an escape.
 */
function PageLines( page )
{
   const parts = [];
   let rest = page;
   while ( rest.length > LINE )
   {
      const cut = rest.lastIndexOf( " ", LINE - 1 );
      const n = (cut > 0) ? cut + 1 : LINE;
      parts.push( rest.slice( 0, n ) );
      rest = rest.slice( n );
   }
   parts.push( rest );
   return parts.map( ( p, k ) => "   " + JSON.stringify( p ).replace( /[^\x20-\x7e]/g, c => "\\u" + c.charCodeAt( 0 ).toString( 16 ).padStart( 4, "0" ) ) +
                                 ((k + 1 < parts.length) ? "," : "") );
}

/*
 * The text of a page's target file with the page of the Markdown in it.
 */
function WithPage( source, markdown, page = PAGES[0] )
{
   const lines = source.split( /\r?\n/ );
   const a = lines.indexOf( BEGIN + path.basename( page.source ) );
   const b = lines.indexOf( END );
   if ( a < 0 || b < a )
      throw new Error( "build-quick-start: the two marks are not in " + path.basename( page.target ) );
   return lines.slice( 0, a + 1 ).concat( PageLines( QuickStartPage( markdown, page ) ), lines.slice( b ) ).join( "\n" );
}

function Main()
{
   const check = process.argv.includes( "--check" );
   let differ = false;
   for ( const page of PAGES )
   {
      const now = fs.readFileSync( page.target, "utf8" );
      const next = WithPage( now, fs.readFileSync( page.source, "utf8" ), page );
      const same = next === now.replace( /\r\n/g, "\n" );
      if ( !same && !check )
         fs.writeFileSync( page.target, next );
      console.log( "build-quick-start: src/ui/" + path.basename( page.target ) + " " +
                   (same ? "is up to date" : (check ? "is not of docs/" + path.basename( page.source ) + " as it is" : "written")) );
      differ = differ || !same;
   }
   if ( differ && check )
      process.exit( 1 );
}

module.exports = { QuickStartPage, WithPage, SOURCE, TARGET, PAGES };

if ( require.main === module )
{
   try
   {
      Main();
   }
   catch ( x )
   {
      console.error( String( x.message || x ) );
      process.exit( 1 );
   }
}

// ----------------------------------------------------------------------------
// EOF build-quick-start.js - Released 2026-12-29
// ----------------------------------------------------------------------------
