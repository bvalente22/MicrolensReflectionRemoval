// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - release tool (not shipped)
// ----------------------------------------------------------------------------
// guide-to-pidoc.js - Released 2026-12-29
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
 * Converts the quick start and the user guide to one PIDoc file (milestone
 * M13, design 11 (a) 3, D275; D388: the quick start is the page's first
 * chapter), and the pages of the other scripts, MLR FixStarGlow (D408) and MLR
 * BeforeAfter (D415), to one each. docs/quick-start.md, docs/user-guide.md,
 * docs/fixstarglow.md and docs/beforeafter.md stay the one source of their text;
 * this tool changes none of it.
 *
 *    node tools/guide-to-pidoc.js [guide.md] [out.pidoc]
 *
 * The guide: docs/user-guide.md by default (docs/quick-start.md goes before
 * it; a guide named on the command line is converted alone); the output:
 * standard output by default. tools/build-doc.js calls GuideToPidoc() itself.
 *
 * The Markdown it takes, and nothing else (anything outside stops it with
 * the line number, so that the guide's source stays within what converts):
 *
 *    # Title                 the first line, once (the page takes the
 *                            script's name as its title)
 *    ## / ### / ####         chapter, section, division
 *    paragraphs              lines joined; a blank line ends one
 *    **strong**, *emphasis*, `code`
 *    - item, 1. item         lists; an item indented under another nests
 *    | a | b |               tables, with the |---| line under the header
 *    [text](#heading)        a link to a heading of the guide
 *    [text](https://...)     a link out
 *    [text](user-guide.md)   a link to another script's page (PAGES' links)
 *    ![caption](figures/f.png)   a figure, alone in its paragraph
 *
 * In the quick start and in the other scripts' pages, besides: blank lines between
 * the items of a numbered list, and after an item's text a table or a paragraph
 * indented under it.
 *
 * The PIDoc written: \documentclass PIScriptDoc, \script, \keywords,
 * \author, \copyright, \brief (the opening's first paragraph, as plain
 * text), \description (the rest of the opening and the chapter "What the
 * tool is for"; with a quick start, that chapter first, both as
 * subsections, its steps as divisions), \usage (the chapters "Installing and updating", "A first
 * run" and "The dialog, control by control", each a \subsection), then a
 * \section per further chapter with \subsection and \division below it,
 * and \make. No \title: a script document must not carry one (read in the
 * installation's PIDoc reference). PIDoc's reserved characters are
 * escaped: the backslash, braces, square brackets and the percent sign;
 * the ampersand and the angle brackets are written as character entities,
 * as are a second hyphen (two or three hyphens would become a dash) and a
 * number sign before a colon ("#:" opens a verbatim block). The other scripts'
 * pages have the same frame with chapters of their own (PAGES).
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );

const ROOT = path.resolve( __dirname, ".." );
const ID = "MicrolensReflectionRemoval";
const GUIDE = path.join( ROOT, "docs", "user-guide.md" );
const QUICK_START = path.join( ROOT, "docs", "quick-start.md" );
const GLOW_ID = "MLRFixStarGlow";
const GLOW_GUIDE = path.join( ROOT, "docs", "fixstarglow.md" );
const ANIM_ID = "MLRBeforeAfter";
const ANIM_GUIDE = path.join( ROOT, "docs", "beforeafter.md" );
// the quick start's chapter, and where its link to the guide leads on the page
const QUICK_START_CHAPTER = "Quick start";
const QUICK_START_GUIDE_LINK = [ "(user-guide.md)", "(#the-dialog-control-by-control)" ];

const KEYWORDS = [ "microlens", "reflection", "ghost", "diffraction", "lattice", "camera window", "filter reflection",
                   "bright star", "artefact removal" ];
const AUTHOR = "Brian Valente";
const COPYRIGHT = "2026 Brian Valente";
const BRIEF_MAX = 256;

// the chapters that go into \description and \usage, in this order, first
const DESCRIPTION_CHAPTERS = [ "What the tool is for" ];
const USAGE_CHAPTERS = [ "Installing and updating", "A first run", "The dialog, control by control" ];

/*
 * The pages of PixInsight's documentation, one per script, each named by its
 * script's feature id: guide and quickStart (null: none) are its sources; loose:
 * the guide itself may hold what else only the quick start may, and its numbered
 * headings are steps; links: the other sources a link may name, with the script
 * whose page holds them.
 */
const PAGES = [
   { id: ID, guide: GUIDE, quickStart: QUICK_START, keywords: KEYWORDS, description: DESCRIPTION_CHAPTERS, usage: USAGE_CHAPTERS,
     loose: false, links: { "fixstarglow.md": GLOW_ID, "beforeafter.md": ANIM_ID } },
   { id: GLOW_ID, guide: GLOW_GUIDE, quickStart: null,
     keywords: [ "star", "glow", "halo", "colour", "ghost", "reflection", "microlens", "green cast", "colour image" ],
     description: [ "What the script is for", "When to run it", "Step by step" ], usage: [ "The window, control by control" ],
     loose: true, links: { "user-guide.md": ID, "quick-start.md": ID } },
   { id: ANIM_ID, guide: ANIM_GUIDE, quickStart: null,
     keywords: [ "before and after", "comparison", "blink", "animation", "WebP", "GIF", "correction", "reflection", "microlens" ],
     description: [ "What the script is for", "Step by step" ], usage: [ "The window, control by control" ],
     loose: true, links: { "user-guide.md": ID, "quick-start.md": ID } }
];

/*
 * A stop: the line of the guide and what is outside the subset.
 */
class GuideError extends Error
{
   constructor( line, message )
   {
      super( "line " + line + ": " + message );
      this.line = line;
   }
}

// ----------------------------------------------------------------------------
// Blocks
// ----------------------------------------------------------------------------

const HEADING = /^(#{1,6})(\s*)(.*)$/;
const LIST_ITEM = /^( *)([-*]|(\d+)\.) +(.*)$/;
const FIGURE = /^!\[([^\]]+)\]\(([^()\s]+)\)\s*$/;
const TABLE_RULE = /^\|(\s*:?-{3,}:?\s*\|)+\s*$/;

/*
 * The lines that open something outside the subset, with what it is.
 */
function Outsider( line )
{
   if ( /^ {0,3}>/.test( line ) )
      return "a block quote";
   if ( /^ {0,3}(```|~~~)/.test( line ) )
      return "a fenced code block";
   if ( /^ {0,3}((-\s*){3,}|(\*\s*){3,}|(_\s*){3,})$/.test( line ) )
      return "a horizontal rule (or a heading underline)";
   if ( /^ {0,3}=+\s*$/.test( line ) )
      return "a heading underline";
   if ( /^ {0,3}<\/?[A-Za-z!]/.test( line ) )
      return "raw HTML";
   if ( /^ {0,3}\[[^\]]+\]:/.test( line ) )
      return "a link reference definition";
   if ( /^\t/.test( line ) )
      return "a tab at the start of a line";
   return null;
}

/*
 * The guide as blocks: { kind: "title" | "heading" | "paragraph" | "list"
 * | "table" | "figure", line, ... }. loose: a list may hold blank lines
 * (LooseEnd()), and tables and paragraphs under its items (the quick start).
 */
function ParseBlocks( text, loose )
{
   const lines = text.replace( /\r\n?/g, "\n" ).split( "\n" );
   const blocks = [];
   let i = 0;
   const Blank = k => k >= lines.length || lines[k].trim().length === 0;
   while ( i < lines.length )
   {
      const line = lines[i];
      const n = i + 1;
      if ( line.trim().length === 0 )
      {
         ++i;
         continue;
      }
      const outsider = Outsider( line );
      if ( outsider !== null )
         throw new GuideError( n, outsider + " is outside the guide's Markdown" );
      const h = HEADING.exec( line );
      if ( h !== null )
      {
         const level = h[1].length;
         if ( h[2].length === 0 )
            throw new GuideError( n, "a heading needs a space after its #" );
         if ( level > 4 )
            throw new GuideError( n, "a heading of level " + level + " (four at most)" );
         if ( level === 1 && blocks.length > 0 )
            throw new GuideError( n, "a second title (# is the first line only)" );
         if ( level > 1 && blocks.length === 0 )
            throw new GuideError( n, "the guide must start with its title (# ...)" );
         const title = h[3].trim();
         if ( title.length === 0 || /#\s*$/.test( title ) )
            throw new GuideError( n, "an empty heading or one closed with #" );
         blocks.push( { kind: (level === 1) ? "title" : "heading", level, text: title, line: n } );
         ++i;
         continue;
      }
      if ( blocks.length === 0 )
         throw new GuideError( n, "the guide must start with its title (# ...)" );
      const f = FIGURE.exec( line );
      if ( f !== null )
      {
         if ( !Blank( i + 1 ) )
            throw new GuideError( n, "a figure must be alone in its paragraph" );
         blocks.push( { kind: "figure", caption: f[1], file: f[2], line: n } );
         ++i;
         continue;
      }
      if ( line.startsWith( "|" ) )
      {
         const start = i;
         while ( i < lines.length && lines[i].startsWith( "|" ) )
            ++i;
         blocks.push( TableBlock( lines.slice( start, i ), start ) );
         if ( !Blank( i ) )
            throw new GuideError( i + 1, "a blank line must follow a table" );
         continue;
      }
      if ( LIST_ITEM.test( line ) )
      {
         if ( /^ +/.test( line ) )
            throw new GuideError( n, "an indented list must sit under an item of another list" );
         const items = [];
         for ( ;; )
         {
            if ( Blank( i ) )
            {
               // (a loose list goes on after blank lines with its next number,
               // or with what is indented under its last item)
               let k = i;
               while ( k < lines.length && lines[k].trim().length === 0 )
                  ++k;
               if ( loose !== true || k >= lines.length )
                  break;
               const next = LIST_ITEM.exec( lines[k] );
               const last = items.filter( it => it.indent === 0 ).pop();
               if ( next !== null && next[1].length === 0 && last.ordered && Number( next[3] ) === last.number + 1 )
               {
                  i = k;
                  continue;
               }
               if ( next !== null || !/^ {2,}\S/.test( lines[k] ) )
                  break;
               i = k;
               while ( !Blank( k ) )
                  ++k;
               const under = lines.slice( i, k ).map( l => l.trim() );
               if ( under[0].startsWith( "|" ) )
                  last.after.push( TableBlock( under, i ) );
               else
               {
                  const j = under.findIndex( l => Outsider( l ) !== null || HEADING.test( l ) || FIGURE.test( l ) || LIST_ITEM.test( l ) || l.startsWith( "|" ) );
                  if ( j >= 0 )
                     throw new GuideError( i + j + 1, "only a table or a paragraph may follow under a list item" );
                  last.after.push( { kind: "paragraph", text: under.join( " " ), line: i + 1 } );
               }
               i = k;
               continue;
            }
            const l = lines[i];
            const m = LIST_ITEM.exec( l );
            if ( m !== null )
               items.push( { after: [], indent: m[1].length, ordered: m[3] !== undefined, number: (m[3] !== undefined) ? Number( m[3] ) : 0,
                             text: m[4], line: i + 1 } );
            else if ( /^ +\S/.test( l ) && items.length > 0 )
            {
               const o = Outsider( l.trimStart() );
               if ( o !== null || FIGURE.test( l.trim() ) || l.trim().startsWith( "|" ) || HEADING.test( l.trim() ) )
                  throw new GuideError( i + 1, ((o !== null) ? o : "a block") + " inside a list item is outside the guide's Markdown" );
               items[items.length - 1].text += " " + l.trim();
            }
            else
               throw new GuideError( i + 1, "a line in a list that is neither an item nor indented under one" );
            ++i;
         }
         blocks.push( { kind: "list", tree: ListTree( items ), line: n } );
         continue;
      }
      if ( /^ {4,}\S/.test( line ) )
         throw new GuideError( n, "an indented code block is outside the guide's Markdown" );
      // a paragraph: up to a blank line; nothing else may start inside it
      const parts = [];
      const start = i;
      while ( i < lines.length && lines[i].trim().length > 0 )
      {
         const l = lines[i];
         if ( i > start )
         {
            const o = Outsider( l );
            if ( o !== null )
               throw new GuideError( i + 1, o + " is outside the guide's Markdown" );
            if ( HEADING.test( l ) || LIST_ITEM.test( l ) || l.startsWith( "|" ) || FIGURE.test( l ) )
               throw new GuideError( i + 1, "a heading, list, table or figure must follow a blank line" );
         }
         parts.push( l.trim() );
         ++i;
      }
      blocks.push( { kind: "paragraph", text: parts.join( " " ), line: n } );
   }
   return blocks;
}

/*
 * A table from its rows; start: the index of the first one's line.
 */
function TableBlock( rows, start )
{
   if ( rows.length < 2 || !TABLE_RULE.test( rows[1] ) )
      throw new GuideError( start + 2, "a table needs the |---| line under its header" );
   const cells = rows.map( ( r, k ) => SplitRow( r, start + k + 1 ) );
   const width = cells[0].length;
   for ( let k = 2; k < cells.length; ++k )
      if ( cells[k].length !== width )
         throw new GuideError( start + k + 1, "a table row of " + cells[k].length + " cells under a header of " + width );
   if ( cells[1].length !== width )
      throw new GuideError( start + 2, "the |---| line has " + cells[1].length + " cells for a header of " + width );
   return { kind: "table", header: cells[0], rows: cells.slice( 2 ), line: start + 1,
            lines: rows.slice( 2 ).map( ( r, k ) => start + k + 3 ) };
}

/*
 * A table row's cells (a pipe inside inline code is not a separator).
 */
function SplitRow( row, line )
{
   const t = row.trim();
   if ( !t.endsWith( "|" ) )
      throw new GuideError( line, "a table row must end with |" );
   const cells = [];
   let cell = "";
   let code = false;
   for ( let k = 1; k < t.length; ++k )
   {
      const c = t[k];
      if ( c === "`" )
         code = !code;
      if ( c === "|" && !code )
      {
         cells.push( cell.trim() );
         cell = "";
      }
      else
         cell += c;
   }
   return cells;
}

/*
 * The flat list of items as a tree: [ { ordered, start, items: [ { text,
 * line, children: [ <list> ], after: [ <table or paragraph> ] } ] } ]. An
 * item nests under the previous one when it is indented by two or more
 * spaces past that item's marker.
 */
function ListTree( items )
{
   function Build( k, indent )
   {
      const list = { ordered: items[k].ordered, start: items[k].number, items: [], indent };
      while ( k < items.length && items[k].indent >= indent )
      {
         const it = items[k];
         if ( it.indent > indent )
         {
            const parent = list.items[list.items.length - 1];
            if ( parent === undefined || it.indent < indent + 2 )
               throw new GuideError( it.line, "a list item indented by " + it.indent + " spaces fits under no item" );
            const sub = Build( k, it.indent );
            parent.children.push( sub.list );
            k = sub.next;
            continue;
         }
         if ( it.ordered !== list.ordered )
            throw new GuideError( it.line, "a numbered and a bulleted item in one list" );
         list.items.push( { text: it.text, line: it.line, children: [], after: it.after } );
         ++k;
      }
      return { list, next: k };
   }
   const out = Build( 0, 0 );
   if ( out.next < items.length )
      throw new GuideError( items[out.next].line, "a list item indented less than the list" );
   return out.list;
}

// ----------------------------------------------------------------------------
// Inline text
// ----------------------------------------------------------------------------

/*
 * Plain text in PIDoc: the reserved characters escaped.
 */
function EscapeText( s )
{
   let out = "";
   for ( let k = 0; k < s.length; ++k )
   {
      const c = s[k];
      if ( c === "\\" || c === "{" || c === "}" || c === "[" || c === "]" || c === "%" )
         out += "\\" + c;
      else if ( c === "&" )
         out += "&amp;";
      else if ( c === "<" )
         out += "&lt;";
      else if ( c === ">" )
         out += "&gt;";
      else if ( c === "-" && s[k - 1] === "-" )
         out += "&#45;";
      else if ( c === "#" && s[k + 1] === ":" )
         out += "&#35;";
      else if ( c === "\t" || c === "\n" )
         out += " ";
      else
         out += c;
   }
   return out;
}

/*
 * The label of a heading: its words in lower case joined by underscores
 * (GitHub's anchor, with "-" for "_", is how a link names it).
 */
function Slug( title )
{
   return title.toLowerCase().replace( /[`*]/g, "" ).replace( /[^a-z0-9 _-]/g, "" ).trim().replace( /[ -]+/g, "-" );
}

function LabelOf( slug )
{
   return "mlr_" + slug.replace( /-/g, "_" );
}

/*
 * Inline Markdown to PIDoc: code, strong, emphasis, links; the rest
 * escaped. ctx: { line, slugs (Set), links (Set, filled), pages (the page's
 * links), related (Set, filled: the scripts linked to) }. plain: the text only
 * (for the brief).
 */
function Inline( text, ctx, plain )
{
   let out = "";
   let run = "";            // plain text, escaped as one run (a hyphen sees the one before it)
   const Put = s => { out += (plain ? run : EscapeText( run )) + s; run = ""; };
   const open = [];
   let k = 0;
   const Fail = message => { throw new GuideError( ctx.line, message ); };
   while ( k < text.length )
   {
      const c = text[k];
      if ( c === "`" )
      {
         const end = text.indexOf( "`", k + 1 );
         if ( end < 0 )
            Fail( "an inline code span is not closed" );
         const code = text.slice( k + 1, end );
         if ( code.length === 0 )
            Fail( "an empty code span" );
         Put( plain ? code : "\\c {" + EscapeText( code ) + "}" );
         k = end + 1;
         continue;
      }
      if ( c === "*" && text[k + 1] === "*" )
      {
         if ( open.length > 0 && open[open.length - 1] === "**" )
         {
            open.pop();
            Put( plain ? "" : "}" );
         }
         else
         {
            open.push( "**" );
            Put( plain ? "" : "\\s {" );
         }
         k += 2;
         continue;
      }
      if ( c === "*" )
      {
         if ( open.length > 0 && open[open.length - 1] === "*" )
         {
            open.pop();
            Put( plain ? "" : "}" );
         }
         else
         {
            if ( text[k + 1] === " " || k + 1 >= text.length )
               Fail( "a lone * (write emphasis as *text*)" );
            open.push( "*" );
            Put( plain ? "" : "\\e {" );
         }
         ++k;
         continue;
      }
      if ( c === "!" && text[k + 1] === "[" )
         Fail( "an image inside a paragraph (a figure must be alone in its paragraph)" );
      if ( c === "[" )
      {
         const m = /^\[([^\]]+)\]\(([^()\s]*)\)/.exec( text.slice( k ) );
         if ( m !== null )
         {
            const target = m[2];
            const inner = Inline( m[1], ctx, plain );
            if ( plain )
               Put( inner );
            else if ( target.startsWith( "#" ) )
            {
               const slug = target.slice( 1 );
               if ( !ctx.slugs.has( slug ) )
                  Fail( "a link to #" + slug + ", which no heading of the guide has" );
               ctx.links.add( slug );
               Put( "\\lref " + LabelOf( slug ) + " {" + inner + "}" );
            }
            else if ( /^https:\/\/[^\s{}\\\[\]%]+$/.test( target ) )
               Put( "\\xref " + target + " {" + inner + "}" );
            else if ( Object.prototype.hasOwnProperty.call( ctx.pages, target ) )
            {
               ctx.related.add( ctx.pages[target] );
               Put( "\\sref " + ctx.pages[target] + " {" + inner + "}" );
            }
            else
               Fail( "a link to " + JSON.stringify( target ) + " (only #heading or https:// links)" );
            k += m[0].length;
            continue;
         }
         if ( /^\[[^\]]*\]\[[^\]]*\]/.test( text.slice( k ) ) )
            Fail( "a reference-style link" );
      }
      if ( c === "<" && /^<\/?[A-Za-z][A-Za-z0-9-]*(\s[^<>]*)?\/?>/.test( text.slice( k ) ) )
         Fail( "raw HTML" );
      if ( c === "\\" && k + 1 < text.length && /[\\`*_{}\[\]()#+\-.!|<>]/.test( text[k + 1] ) )
      {
         run += text[k + 1];
         k += 2;
         continue;
      }
      run += c;
      ++k;
   }
   if ( open.length > 0 )
      Fail( "a " + open[open.length - 1] + " is not closed in its paragraph" );
   Put( "" );
   return out;
}

// ----------------------------------------------------------------------------
// Writing
// ----------------------------------------------------------------------------

function Indent( text, n )
{
   const pad = " ".repeat( n );
   return text.split( "\n" ).map( l => (l.length > 0) ? pad + l : l ).join( "\n" );
}

function ListText( list, ctx )
{
   const params = list.ordered ? ((list.start !== 1) ? "[ordered:" + list.start + "]" : "[ordered]") : "";
   const items = list.items.map( it =>
   {
      ctx.line = it.line;
      let body = Inline( it.text, ctx, false );
      for ( const sub of it.children )
         body += "\n" + ListText( sub, ctx );
      for ( const b of it.after )
         body += "\n\n" + BlockText( b, ctx );
      return "{\n" + Indent( body, 3 ) + "\n}";
   } );
   return "\\list" + params + " {\n" + Indent( items.join( "\n" ), 3 ) + "\n}";
}

function TableText( b, ctx )
{
   ctx.line = b.line;
   const Row = ( cells, line ) =>
   {
      ctx.line = line;
      return "{ " + cells.map( c => "{ " + Inline( c, ctx, false ) + " }" ).join( " " ) + " }";
   };
   const rows = [ Row( b.header, b.line ) ].concat( b.rows.map( ( r, k ) => Row( r, b.lines[k] ) ) );
   return "\\table[header] {\n" + Indent( rows.join( "\n" ), 3 ) + "\n}";
}

function FigureText( b, ctx )
{
   ctx.line = b.line;
   if ( !/^figures\/[A-Za-z0-9._-]+\.(png|jpg|jpeg|svg|webp)$/.test( b.file ) )
      throw new GuideError( b.line, "a figure must be a file of figures/ (png, jpg, svg or webp) with a plain name: " + b.file );
   ctx.figures.push( b.file );
   return "\\figure {\n" + Indent( "\\figtag " + Inline( b.caption, ctx, false ) + "\n\\image " + b.file, 3 ) + "\n}";
}

function BlockText( b, ctx )
{
   ctx.line = b.line;
   switch ( b.kind )
   {
   case "paragraph":
      return Inline( b.text, ctx, false );
   case "list":
      return ListText( b.tree, ctx );
   case "table":
      return TableText( b, ctx );
   case "figure":
      return FigureText( b, ctx );
   default:
      throw new GuideError( b.line, "unexpected " + b.kind );
   }
}

/*
 * The chapters: [ { title, line, body: [ blocks ], sections: [ { title,
 * line, body, divisions: [ { title, line, body } ] } ] } ].
 */
function Chapters( blocks )
{
   const chapters = [];
   const opening = [];
   let ch = null;
   let sec = null;
   let div = null;
   for ( const b of blocks )
   {
      if ( b.kind === "title" )
         continue;
      if ( b.kind === "heading" )
      {
         if ( b.level === 2 )
         {
            ch = { title: b.text, line: b.line, body: [], sections: [] };
            chapters.push( ch );
            sec = div = null;
         }
         else if ( b.level === 3 )
         {
            if ( ch === null )
               throw new GuideError( b.line, "a ### heading before the first chapter (##)" );
            sec = { title: b.text, line: b.line, body: [], divisions: [] };
            ch.sections.push( sec );
            div = null;
         }
         else
         {
            if ( sec === null )
               throw new GuideError( b.line, "a #### heading outside a ### section" );
            div = { title: b.text, line: b.line, body: [] };
            sec.divisions.push( div );
         }
         continue;
      }
      (div !== null) ? div.body.push( b ) : (sec !== null) ? sec.body.push( b ) : (ch !== null) ? ch.body.push( b ) : opening.push( b );
   }
   return { opening, chapters };
}

/*
 * A heading as PIDoc: \<command> { title } { \label (when linked) body }.
 */
function HeadingText( command, node, bodyText, ctx )
{
   ctx.line = node.line;
   const slug = Slug( node.title );
   const label = ctx.links.has( slug ) ? "\\label " + LabelOf( slug ) + "\n\n" : "";
   return "\\" + command + " {\n" + Indent( Inline( node.title, ctx, false ), 3 ) + "\n} {\n" + Indent( label + bodyText, 3 ) + "\n}";
}

function BodyText( blocks, ctx )
{
   return blocks.map( b => BlockText( b, ctx ) ).join( "\n\n" );
}

/*
 * Writes a chapter with its sections and divisions at the given commands
 * (null: the chapter's own heading is not written, as for \description).
 */
function ChapterText( ch, commands, ctx )
{
   const parts = [];
   if ( ch.body.length > 0 )
      parts.push( BodyText( ch.body, ctx ) );
   for ( const sec of ch.sections )
   {
      const inner = [];
      if ( sec.body.length > 0 )
         inner.push( BodyText( sec.body, ctx ) );
      for ( const div of sec.divisions )
      {
         if ( commands[2] === null )
            throw new GuideError( div.line, "a #### heading in a chapter of the usage section (### is the deepest there)" );
         inner.push( HeadingText( commands[2], div, BodyText( div.body, ctx ), ctx ) );
      }
      parts.push( HeadingText( commands[1], sec, inner.join( "\n\n" ), ctx ) );
   }
   const body = parts.join( "\n\n" );
   return (commands[0] === null) ? body : HeadingText( commands[0], ch, body, ctx );
}

/*
 * Where the first chapter's heading is among the guide's blocks.
 */
function FirstChapter( blocks )
{
   const k = blocks.findIndex( b => b.kind === "heading" );
   return (k < 0) ? blocks.length : k;
}

/*
 * A step's heading: the page numbers its headings itself, so "1. Set Up" is
 * "Step 1: Set Up".
 */
function StepTitle( text )
{
   return text.replace( /^(\d+)\. /, "Step $1: " );
}

/*
 * The quick start as a chapter: its title becomes the chapter's heading, its
 * steps the chapter's sections, its link to the guide one within the page.
 */
function QuickStartBlocks( markdown )
{
   const blocks = ParseBlocks( markdown.split( QUICK_START_GUIDE_LINK[0] ).join( QUICK_START_GUIDE_LINK[1] ), true );
   return blocks.map( b =>
   {
      if ( b.kind === "title" )
         return { kind: "heading", level: 2, text: QUICK_START_CHAPTER, line: b.line };
      return (b.kind === "heading") ? Object.assign( {}, b, { level: b.level + 1, text: StepTitle( b.text ) } ) : b;
   } );
}

/*
 * The whole conversion. Returns { pidoc, figures (as the guide names them),
 * brief, chapters (titles) }; throws a GuideError. quickStart: the quick
 * start's Markdown, the page's first chapter (its line numbers are its own).
 * page: one of PAGES (the tool's own when it is not given).
 */
function GuideToPidoc( markdown, quickStart, page = PAGES[0] )
{
   const blocks = ParseBlocks( markdown, page.loose );
   if ( page.loose )
      for ( const b of blocks )
         if ( b.kind === "heading" )
            b.text = StepTitle( b.text );
   if ( quickStart !== undefined )
      blocks.splice( FirstChapter( blocks ), 0, ...QuickStartBlocks( quickStart ) );
   const slugs = new Set();
   for ( const b of blocks )
      if ( b.kind === "heading" )
      {
         const s = Slug( b.text );
         if ( slugs.has( s ) )
            throw new GuideError( b.line, "a second heading \"" + b.text + "\": headings must differ" );
         slugs.add( s );
      }
   const ctx = { line: 0, slugs, links: new Set(), figures: [], pages: page.links, related: new Set() };
   // a first pass finds the links, so that only linked headings get a label
   for ( const b of blocks )
   {
      ctx.line = b.line;
      if ( b.kind === "paragraph" )
         Inline( b.text, ctx, false );
      else if ( b.kind === "list" )
         ListText( b.tree, ctx );
      else if ( b.kind === "table" )
         TableText( b, ctx );
      else if ( b.kind === "figure" )
         FigureText( b, ctx );
   }
   ctx.figures = [];
   const { opening, chapters } = Chapters( blocks );
   if ( opening.length === 0 || opening[0].kind !== "paragraph" )
      throw new GuideError( (blocks.length > 1) ? blocks[1].line : 1, "the guide must open with a paragraph (the brief)" );
   ctx.line = opening[0].line;
   const brief = Inline( opening[0].text, ctx, true ).replace( /\s+/g, " " ).trim();
   if ( brief.length > BRIEF_MAX )
      throw new GuideError( opening[0].line, "the opening paragraph is the brief: at most " + BRIEF_MAX + " characters (" + brief.length + ")" );
   const first = ((quickStart !== undefined) ? [ QUICK_START_CHAPTER ] : []).concat( page.description );
   const want = first.concat( page.usage );
   for ( let k = 0; k < want.length; ++k )
      if ( chapters[k] === undefined || chapters[k].title !== want[k] )
         throw new GuideError( (chapters[k] !== undefined) ? chapters[k].line : blocks[blocks.length - 1].line,
                               "chapter " + (k + 2) + " must be \"" + want[k] + "\" (the description and usage chapters come first, in order)" );
   if ( chapters.length === want.length )
      throw new GuideError( blocks[blocks.length - 1].line, "no chapter after the usage chapters" );

   const description = [];
   if ( opening.length > 1 )
      description.push( BodyText( opening.slice( 1 ), ctx ) );
   for ( const ch of chapters.slice( 0, first.length ) )
      description.push( ChapterText( ch, (first.length > 1) ? [ "subsection", "division", null ] : [ null, "subsection", "division" ], ctx ) );
   const usage = chapters.slice( first.length, want.length ).map( ch => ChapterText( ch, [ "subsection", "division", null ], ctx ) );
   const sections = chapters.slice( want.length ).map( ch => ChapterText( ch, [ "section", "subsection", "division" ], ctx ) );

   const Block = ( command, text ) => "\\" + command + " {\n" + Indent( text, 3 ) + "\n}";
   const out = [
      "% " + page.id + "'s page, written by tools/guide-to-pidoc.js from " +
      ((page.quickStart !== null) ? "docs/" + path.basename( page.quickStart ) + " and " : "") + "docs/" + path.basename( page.guide ) + ".",
      "% Do not edit: change the Markdown and convert it again.",
      "",
      "\\documentclass PIScriptDoc",
      "",
      "\\script " + page.id,
      "",
      Block( "keywords", page.keywords.map( EscapeText ).join( ", " ) ),
      "",
      Block( "author", EscapeText( AUTHOR ) ),
      "",
      Block( "copyright", EscapeText( COPYRIGHT ) ),
      "",
      Block( "brief", EscapeText( brief ) ),
      "",
      Block( "description", description.join( "\n\n" ) ),
      "",
      Block( "usage", usage.join( "\n\n" ) ),
      "",
      sections.join( "\n\n" ),
      "",
      ...[ ...ctx.related ].flatMap( id => [ "\\relatedscript " + id, "" ] ),
      "\\make",
      "" ];
   return { pidoc: out.join( "\n" ), figures: ctx.figures, brief, chapters: chapters.map( c => c.title ) };
}

/*
 * A page from its sources as they are in docs/ (the tool's own when none is
 * given).
 */
function PagePidoc( page = PAGES[0] )
{
   return GuideToPidoc( fs.readFileSync( page.guide, "utf8" ), (page.quickStart !== null) ? fs.readFileSync( page.quickStart, "utf8" ) : undefined, page );
}

function Main( argv )
{
   const guide = (argv[0] !== undefined) ? path.resolve( argv[0] ) : GUIDE;
   const own = PAGES.find( p => p.quickStart === null && p.guide === guide );
   try
   {
      const r = (own !== undefined) ? PagePidoc( own ) : (argv[0] !== undefined) ? GuideToPidoc( fs.readFileSync( guide, "utf8" ) ) : PagePidoc();
      if ( argv[1] !== undefined )
      {
         fs.writeFileSync( path.resolve( argv[1] ), r.pidoc );
         console.log( "guide-to-pidoc: " + path.relative( process.cwd(), guide ) + " -> " + argv[1] + " (" + r.chapters.length +
                      " chapters, " + r.figures.length + " figures)" );
      }
      else
         process.stdout.write( r.pidoc );
      return 0;
   }
   catch ( x )
   {
      if ( x instanceof GuideError )
      {
         console.error( "guide-to-pidoc: " + path.relative( process.cwd(), guide ) + ", " + x.message );
         return 1;
      }
      throw x;
   }
}

module.exports = { GuideToPidoc, PagePidoc, GuideError, EscapeText, Slug, ID, GUIDE, QUICK_START, KEYWORDS, PAGES };

if ( require.main === module )
   process.exitCode = Main( process.argv.slice( 2 ) );

// ----------------------------------------------------------------------------
// EOF guide-to-pidoc.js - Released 2026-12-29
