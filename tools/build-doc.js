// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - release tool (not shipped)
// ----------------------------------------------------------------------------
// build-doc.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.26
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Builds the pages of the three scripts (milestone M13, design 11 (a) 3 and 4, D275,
 * D276; question 137's default; D408: MLR FixStarGlow's) into a documentation
 * tree of our own, dist/doc/tree/, never into the installation's:
 *
 *    node tools/build-doc.js [--pixinsight <installation folder>]
 *
 * 1. tools/guide-to-pidoc.js converts each page of its PAGES; the PIDoc files
 *    and the figures they name go to dist/doc/src/.
 * 2. A PJSR driver written into dist/doc/ runs the installed documentation
 *    compiler (src/scripts/PIDocCompiler/, included by its absolute paths:
 *    nothing of it is copied here) in a new automation instance through
 *    tools/run-pi.ps1, into the twelve empty folders the compiler asks of a
 *    target. Any compiler warning fails the build.
 * 3. The page gets the content-security policy below as a meta tag right
 *    after its content-type meta, and the footer's build time becomes the
 *    release date, so that the same sources give the same page.
 * 4. The page is inspected as the owner's rule for HTML files asks (step
 *    2): addresses, frames, forms, handlers, scripts, code-from-text
 *    calls, connections, tracking images. Its one inline script must be
 *    the compiler's, known by its SHA-1 (its text is not copied here).
 * 5. The page is opened in PixInsight's own web view, in a second new
 *    automation instance, with the installation's shared files (doc/pidoc
 *    and the fonts it names) copied beside the tree for that run only and
 *    removed after: the shared script must be defined, the three style
 *    sheets loaded, every figure have a width, a section fold, eval be
 *    refused (the policy is in force) and no other violation be reported.
 *    No network request is made or attempted.
 *
 * It prints which of the two was done (the rule's step 3), and writes
 * dist/doc/build.json: the version, the date, DocSources() (the SHA-1 of
 * every source of the page), whether it passed, and the problems.
 * tools/package.js takes the page only from a build of the present sources.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const crypto = require( "node:crypto" );
const { spawnSync } = require( "node:child_process" );
const G = require( "./guide-to-pidoc.js" );

const ROOT = path.resolve( __dirname, ".." );
const IDS = G.PAGES.map( p => p.id );
const DOC = path.join( ROOT, "dist", "doc" );
const PIXINSIGHT = "C:/Program Files/PixInsight";

// question 137's default (R45: run in PixInsight's web view)
const POLICY = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self'; " +
               "font-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'";
const POLICY_META = "<meta http-equiv=\"Content-Security-Policy\" content=\"" + POLICY + "\" />";

// the compiler's own inline script (PIDoc compiler 1.8.1, PixInsight 1.9.6;
// one call of the shared script's, read at M13): a later compiler that
// writes another one is noticed here
const COMPILER_SCRIPT_SHA1 = [ "d2e6e4ecb61e619e9f6e6dd8532d4d70e596a035" ];
// the shared files the page may load, relative to its folder
const SHARED = [ "../../pidoc/scripts/pidoc-utility.js", "../../pidoc/css/pidoc-common.css", "../../pidoc/css/pidoc-highlight.css",
                 "../../pidoc/css/pidoc-tool.css", "../../pidoc/icons/pidoc-icon.svg" ];

const COMPILER_FILES = [ "PIDocGlobal", "PIDocCommand", "PIDocCompiler", "PIDocDialog", "PIDocDocument", "PIDocEquations", "PIDocOptions",
                         "PIDocSystem", "SyntaxHighlighter", "Utility" ];

function Sha1( bytes )
{
   return crypto.createHash( "sha1" ).update( bytes ).digest( "hex" );
}

/*
 * What the pages are made of, with each file's SHA-1: the Markdown files,
 * every figure they name, and the two tools that turn them into the pages.
 */
function DocSources( root )
{
   const texts = {};
   const figures = {};
   for ( const p of G.PAGES )
   {
      const Read = file =>
      {
         const rel = path.relative( ROOT, file ).replace( /\\/g, "/" );
         const bytes = fs.readFileSync( path.join( root, rel ) );
         texts[rel] = Sha1( bytes );
         return bytes.toString( "utf8" );
      };
      for ( const f of G.GuideToPidoc( Read( p.guide ), (p.quickStart !== null) ? Read( p.quickStart ) : undefined, p ).figures )
      {
         const file = path.join( root, "docs", f );
         figures[f] = fs.existsSync( file ) ? Sha1( fs.readFileSync( file ) ) : null;
      }
   }
   return {
      texts,
      figures,
      converter: Sha1( fs.readFileSync( path.join( root, "tools", "guide-to-pidoc.js" ) ) ),
      build: Sha1( fs.readFileSync( path.join( root, "tools", "build-doc.js" ) ) )
   };
}

// ----------------------------------------------------------------------------
// The page: the policy, the footer, the inspection
// ----------------------------------------------------------------------------

/*
 * The compiled page with the policy tag after its content-type meta and
 * the footer's build time replaced by the release date. Throws when the
 * page has no content-type meta or no footer of the known form.
 */
function FinishPage( html, date )
{
   const meta = /<meta http-equiv="content-type"[^>]*>/i;
   if ( !meta.test( html ) )
      throw new Error( "build-doc: the page has no content-type meta to put the policy after" );
   if ( /Content-Security-Policy/i.test( html ) )
      throw new Error( "build-doc: the page already has a content-security policy" );
   let out = html.replace( meta, m => m + "\n   " + POLICY_META );
   const footer = /(Generated by the PixInsight Documentation Compiler script version [0-9.]+ on )\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC/;
   if ( !footer.test( out ) )
      throw new Error( "build-doc: the page's footer is not of the known form" );
   out = out.replace( footer, "$1" + date );
   return out;
}

/*
 * The owner's rule, step 2, on the finished page. pageDir: its folder (for
 * the relative addresses), treeDir: the tree's root. Returns { problems,
 * checked, found }: what was looked for and what was seen.
 */
function InspectPage( html, pageDir, treeDir )
{
   const problems = [];
   const found = [];
   const checked = [];
   const Check = ( what, bad ) =>
   {
      checked.push( what );
      if ( bad.length > 0 )
         problems.push( what + ": " + bad.join( ", " ) );
   };
   // the policy, as early as the head allows
   const head = html.slice( 0, html.indexOf( "</head>" ) );
   const firstMetas = head.match( /<meta[^>]*>/gi ) || [];
   Check( "the policy tag right after the content-type meta",
          (firstMetas.length >= 2 && /http-equiv="content-type"/i.test( firstMetas[0] ) && firstMetas[1] === POLICY_META) ? [] : [ "not there" ] );
   Check( "one policy tag", ((html.match( /Content-Security-Policy/gi ) || []).length === 1) ? [] : [ "more than one" ] );
   // every address: src, href, url(), @import, @font-face
   const links = [];
   html.replace( /<([a-z]+)\b([^>]*)>/gi, ( m, tag, attrs ) =>
   {
      attrs.replace( /\b(src|href|action|data|poster|srcset|background|formaction)\s*=\s*"([^"]*)"/gi, ( a, name, url ) =>
      {
         links.push( { tag: tag.toLowerCase(), name: name.toLowerCase(), url } );
         return a;
      } );
      return m;
   } );
   const outside = [];
   const missing = [];
   const plainOut = [];
   for ( const l of links )
   {
      if ( l.url.startsWith( "#" ) )
         continue;
      if ( /^https?:\/\//i.test( l.url ) )
      {
         // only a plain hyperlink of the text may point out
         if ( l.tag === "a" && l.name === "href" )
            plainOut.push( l.url );
         else
            outside.push( "<" + l.tag + " " + l.name + "=" + l.url + ">" );
         continue;
      }
      if ( /^[a-z][a-z0-9+.-]*:/i.test( l.url ) || l.url.startsWith( "//" ) )
      {
         outside.push( "<" + l.tag + " " + l.name + "=" + l.url.slice( 0, 40 ) + ">" );
         continue;
      }
      const target = path.resolve( pageDir, l.url.split( "#" )[0] );
      if ( path.relative( treeDir, target ).startsWith( ".." ) )
         outside.push( l.url + " (leaves the documentation tree)" );
      else if ( SHARED.indexOf( l.url ) < 0 && !fs.existsSync( target ) )
         missing.push( l.url );
   }
   Check( "no src or href to an address, a data: or javascript: URI, or outside the documentation tree", outside );
   Check( "every local file the page names is there (the shared files of doc/pidoc are the installation's)", missing );
   found.push( "outward links in the text: " + ((plainOut.length > 0) ? plainOut.join( ", " ) : "none") );
   const urls = (html.match( /url\(\s*['"]?[^)'"]*/gi ) || []).map( u => u.replace( /^url\(\s*['"]?/i, "" ) );
   Check( "no url() but to a file of the page", urls.filter( u => /^[a-z][a-z0-9+.-]*:/i.test( u ) || u.startsWith( "//" ) || u.startsWith( ".." ) ) );
   Check( "no @import or @font-face in the page", html.match( /@import|@font-face/gi ) || [] );
   Check( "no data: or javascript: anywhere", html.match( /\b(data|javascript|vbscript):[^\s"']{0,20}/gi ) || [] );
   Check( "no frame, object, embed, form, base or meta refresh",
          (html.match( /<(iframe|frame|frameset|object|embed|form|base|applet)\b|http-equiv="refresh"/gi ) || []) );
   // scripts
   const scripts = [];
   html.replace( /<script\b([^>]*)>([\s\S]*?)<\/script>/gi, ( m, attrs, body ) =>
   {
      scripts.push( { src: (/\bsrc="([^"]*)"/i.exec( attrs ) || [])[1] || null, body } );
      return m;
   } );
   const external = scripts.filter( s => s.src !== null ).map( s => s.src );
   const inline = scripts.filter( s => s.src === null );
   Check( "the only script file is the installation's shared one", external.filter( s => s !== SHARED[0] ) );
   const inlineSha1 = inline.map( s => Sha1( Buffer.from( s.body, "utf8" ) ) );
   Check( "one inline script, the compiler's (by its SHA-1)",
          (inline.length === 1 && COMPILER_SCRIPT_SHA1.indexOf( inlineSha1[0] ) >= 0) ? [] :
          [ inline.length + " inline scripts, SHA-1 " + inlineSha1.join( " " ) ] );
   found.push( "inline script SHA-1: " + inlineSha1.join( " " ) );
   // handlers: the folding ones only
   const handlers = [];
   html.replace( /\s(on[a-z]+)\s*=\s*"([^"]*)"/gi, ( m, name, code ) =>
   {
      handlers.push( { name: name.toLowerCase(), code } );
      return m;
   } );
   Check( "no inline handler but the sections' folding (onclick=\"pidoc_...\")",
          handlers.filter( h => !(h.name === "onclick" && /^pidoc_[A-Za-z]+\(\s*'[^'"]*'\s*(,\s*this\s*)?\);?$/.test( h.code.trim() )) )
                  .map( h => h.name + "=" + h.code.slice( 0, 40 ) ) );
   found.push( handlers.length + " folding handlers" );
   // code from text, connections, encoded blobs
   const text = html.replace( /<script\b[^>]*src="[^"]*"[^>]*><\/script>/gi, "" );
   Check( "no eval, new Function, string setTimeout or atob", text.match( /\beval\s*\(|new\s+Function\b|set(Timeout|Interval)\s*\(\s*['"]|\batob\s*\(/g ) || [] );
   Check( "no fetch, XMLHttpRequest, WebSocket, EventSource or sendBeacon",
          text.match( /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/g ) || [] );
   Check( "no long encoded or minified blob", text.match( /[A-Za-z0-9+\/=]{200,}/g ) || [] );
   // images: the figures, from images/, each a real file; no tracking pixel
   const images = links.filter( l => l.tag === "img" ).map( l => l.url );
   Check( "every image is a figure of images/ (no tracking pixel)", images.filter( u => !/^images\/[A-Za-z0-9._-]+\.(png|jpg|jpeg|svg|webp)$/.test( u ) ) );
   found.push( images.length + " figures" );
   return { problems, checked, found };
}

/*
 * The installation's shared script and style sheets the page loads, read
 * for what the page itself must not hold (R45 read them; read again at
 * every build).
 */
function InspectShared( pixinsight )
{
   const problems = [];
   const dir = path.join( pixinsight, "doc", "pidoc" );
   for ( const rel of SHARED.filter( s => /\.(js|css)$/.test( s ) ) )
   {
      const file = path.join( dir, rel.replace( "../../pidoc/", "" ) );
      if ( !fs.existsSync( file ) )
      {
         problems.push( rel + " is not in the installation" );
         continue;
      }
      const t = fs.readFileSync( file, "utf8" );
      const bad = t.match( /\beval\s*\(|new\s+Function\b|\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|@import|url\(\s*['"]?(https?:|\/\/)/g );
      if ( bad !== null )
         problems.push( rel + ": " + bad.join( ", " ) );
   }
   return problems;
}

// ----------------------------------------------------------------------------
// The PixInsight driver
// ----------------------------------------------------------------------------

function DriverText( pixinsight )
{
   const inc = COMPILER_FILES.map( f => "#include \"" + pixinsight + "/src/scripts/PIDocCompiler/" + f + ".js\"" ).join( "\n" );
   return `#engine v8

// Written by tools/build-doc.js (MicrolensReflectionRemoval, M13): the
// installed documentation compiler, run unattended into dist/doc/tree/, and
// the pages opened in PixInsight's web view. Arguments: the result file, the
// repository root, then "compile" or "view".

#include <pjsr/utility/Parallel.js>
#include <pjsr/utility/ScriptErrors.js>
${inc}

var IDS = ${JSON.stringify( IDS )};
var s_Out = null;
var s_Lines = [];

function Emit( line )
{
   s_Lines.push( line );
   console.writeln( line );
   File.writeTextFile( s_Out, s_Lines.join( "\\n" ) + "\\n" );
}

function Names( dir )
{
   const ff = new FileFind;
   const names = [];
   if ( ff.begin( dir + "/*" ) )
      do
         if ( ff.name !== "." && ff.name !== ".." )
            names.push( [ ff.name, ff.isDirectory ] );
      while ( ff.next() );
   return names;
}

function CopyTree( from, to )
{
   let n = 0;
   if ( !File.directoryExists( to ) )
      File.createDirectory( to, true );
   for ( const e of Names( from ) )
      if ( e[1] )
         n += CopyTree( from + "/" + e[0], to + "/" + e[0] );
      else
      {
         if ( File.exists( to + "/" + e[0] ) )
            File.remove( to + "/" + e[0] );
         File.copyFile( to + "/" + e[0], from + "/" + e[0] );
         ++n;
      }
   return n;
}

function RemoveTree( dir )
{
   for ( const e of Names( dir ) )
      if ( e[1] )
         RemoveTree( dir + "/" + e[0] );
      else
         File.remove( dir + "/" + e[0] );
   File.removeDirectory( dir );
}

function PageFile( base, id )
{
   return base + "/scripts/" + id + "/" + id + ".html";
}

function Compile( doc )
{
   const base = doc + "/tree";
   if ( File.directoryExists( base ) )
      RemoveTree( base );
   for ( const d of PIDocSystem.systemDirectories() )
      File.createDirectory( base + "/" + d, true );
   if ( !PIDocSystem.isValidSystem( base ) )
   {
      Emit( "FAIL the empty folders are not a valid documentation system" );
      return;
   }
   // the pages link to each other: an empty file stands for the one to come
   for ( const id of IDS )
   {
      File.createDirectory( base + "/scripts/" + id, true );
      File.writeTextFile( PageFile( base, id ), "" );
   }
   for ( const id of IDS )
      CompilePage( doc, base, id );
}

function CompilePage( doc, base, id )
{
   File.remove( PageFile( base, id ) );
   const warnings = [];
   options.baseDirectory = base;
   options.push();
   try
   {
      document.reset();
      const warn = document.warning;
      document.warning = function( message, tokens, index )
      {
         let where = "";
         try
         {
            if ( tokens !== undefined )
               where = " (line " + ((new DocumentLocation( tokens, index )).lineNumber + 1) + ")";
         }
         catch ( x )
         {
         }
         warnings.push( message + where );
         return warn.call( this, message, tokens, index );
      };
      const T = new ElapsedTime;
      (new PIDocCompiler).compile( doc + "/src/" + id + ".pidoc" );
      if ( options.generateOutput && document.hasXhtmlDocument() )
         document.writeXhtmlDocument();
      Emit( "INFO " + id + ": compiled in " + T.value.toFixed( 2 ) + " s by the PIDoc compiler of " + CoreApplication.versionMajor + "." +
            CoreApplication.versionMinor + "." + CoreApplication.versionRelease + "; " + document.warningCount + " warnings" );
      for ( const w of warnings )
         Emit( "INFO warning: " + w );
      if ( document.warningCount === 0 && File.exists( PageFile( base, id ) ) )
         Emit( "PASS compiled without a warning into scripts/" + id + "/" + id + ".html" );
      else
         Emit( "FAIL " + id + ": the compiler gave " + document.warningCount + " warnings, or wrote no page" );
   }
   catch ( x )
   {
      Emit( "FAIL " + id + ": the compiler stopped: " + String( x.message || x ) +
            ((x.location !== undefined && x.location !== null) ? " at line " + (x.location.lineNumber + 1) : "") );
   }
   finally
   {
      options.pop();
   }
}

// the page's state: nothing here loads or connects anywhere
var PROBE = "(function(){var r={};" +
   "r.protocol=location.protocol;" +
   "r.script=typeof pidoc_toggleSection;" +
   "r.sheets=Array.from(document.styleSheets).map(function(s){try{return s.cssRules.length;}catch(e){return -1;}});" +
   "r.images=Array.from(document.images).map(function(i){return [i.getAttribute('src'),i.naturalWidth,i.width];});" +
   "r.font=getComputedStyle(document.body).fontFamily.substring(0,40);" +
   "r.violations=(window.__mlrv||[]).slice(0,20);" +
   "return JSON.stringify(r);})()";
// a fold of the first section that folds, and eval, which the policy must refuse
var ACT = "(function(){window.__mlrv=window.__mlrv||[];" +
   "document.addEventListener('securitypolicyviolation',function(e){window.__mlrv.push(e.violatedDirective+' '+String(e.blockedURI).substring(0,60));});" +
   "var t=document.querySelector('[onclick]');var id=t?(t.getAttribute('onclick').match(/'([^']+)'/)||[])[1]:null;" +
   "var el=id?document.getElementById(id):null;var before=el?getComputedStyle(el).display:null;" +
   "if(t)t.click();var after=el?getComputedStyle(el).display:null;if(t)t.click();var back=el?getComputedStyle(el).display:null;" +
   "var ev='ran';try{ev=String(eval('1+1'));}catch(e){ev='refused';}" +
   "return JSON.stringify({fold:[before,after,back],eval:ev});})()";

class ViewDialog extends Dialog
{
   constructor( url )
   {
      super();
      this.windowTitle = File.extractName( url );
      this.url = url;
      this.stage = 0;
      this.outcome = {};
      this.web = new WebView( this );
      this.web.setScaledMinSize( 900, 700 );
      this.sizer = new VerticalSizer;
      this.sizer.add( this.web );
      this.timer = new Timer;
      this.timer.interval = 1.5;
      this.timer.periodic = false;
      this.timer.onTimeout = () =>
      {
         this.stage = 2;
         this.web.evaluateScript( PROBE );
      };
      this.guard = new Timer;
      this.guard.interval = 60;
      this.guard.periodic = false;
      this.guard.onTimeout = () =>
      {
         Emit( "FAIL the web view did not answer within 60 s (stage " + this.stage + ")" );
         this.ok();
      };
      this.web.onLoadFinished = ( ok ) =>
      {
         this.outcome.loaded = ok;
         this.stage = 1;
         this.web.evaluateScript( ACT );
      };
      this.web.onScriptResultAvailable = ( value ) =>
      {
         if ( this.stage === 1 )
         {
            this.outcome.act = JSON.parse( String( value ) );
            this.timer.start();
         }
         else if ( this.stage === 2 )
         {
            this.outcome.state = JSON.parse( String( value ) );
            this.guard.stop();
            this.ok();
         }
      };
      this.onShow = () =>
      {
         this.guard.start();
         this.web.loadContent( this.url );
      };
   }
}

function View( doc )
{
   const base = doc + "/tree";
   // the installation's shared files beside the tree, for this run only
   const n = CopyTree( CoreApplication.docDirPath + "/pidoc", base + "/pidoc" ) +
             CopyTree( CoreApplication.rscDirPath + "/fonts/OpenSans", doc + "/rsc/fonts/OpenSans" );
   Emit( "INFO copied " + n + " shared files of the installation beside the tree (removed after)" );
   const outcomes = [];
   try
   {
      for ( const id of IDS )
      {
         const d = new ViewDialog( "file:///" + PageFile( base, id ) );
         d.execute();
         outcomes.push( d.outcome );
      }
   }
   finally
   {
      RemoveTree( base + "/pidoc" );
      RemoveTree( doc + "/rsc" );
      for ( const d of PIDocSystem.systemDirectories().filter( d => d.startsWith( "pidoc" ) ) )
         File.createDirectory( base + "/" + d, true );
   }
   IDS.forEach( ( id, k ) => Judge( id, outcomes[k] ) );
}

function Judge( id, r )
{
   Emit( "INFO web view: " + id + " " + JSON.stringify( r ) );
   if ( r === undefined || r.state === undefined || r.act === undefined )
   {
      Emit( "FAIL " + id + ": the web view gave no answer" );
      return;
   }
   const s = r.state;
   const Check = ( name, ok, note ) => Emit( (ok ? "PASS " : "FAIL ") + id + ": " + name + ((note !== undefined) ? ": " + note : "") );
   Check( "the page loaded from a file: address", r.loaded === true && s.protocol === "file:", s.protocol );
   Check( "the shared script is defined", s.script === "function", s.script );
   Check( "three style sheets loaded, each with rules", s.sheets.length === 3 && s.sheets.every( k => k > 0 ), JSON.stringify( s.sheets ) );
   Check( "every figure has a width", s.images.length > 0 && s.images.every( i => i[1] > 0 && i[2] > 0 ),
          s.images.length + " images: " + s.images.map( i => i[0] + " " + i[1] ).join( ", " ) );
   Check( "a section folds and unfolds", r.act.fold[0] !== null && r.act.fold[0] !== r.act.fold[1] && r.act.fold[2] === r.act.fold[0],
          JSON.stringify( r.act.fold ) );
   Check( "eval is refused (the policy is in force)", r.act.eval === "refused", r.act.eval );
   const other = s.violations.filter( v => !/^script-src eval/.test( v ) );
   Check( "no violation reported but the refused eval", other.length === 0, JSON.stringify( s.violations ) );
}

function Main()
{
   s_Out = Runtime.jsArguments[0];
   const root = Runtime.jsArguments[1];
   const mode = Runtime.jsArguments[2];
   const doc = root + "/dist/doc";
   try
   {
      if ( mode === "compile" )
         Compile( doc );
      else if ( mode === "view" )
         View( doc );
      else
         Emit( "FAIL unknown mode " + mode );
   }
   catch ( x )
   {
      Emit( "FAIL unexpected: " + String( x ) );
   }
   Emit( "DONE" );
}

Main();
`;
}

/*
 * Runs the driver in a new automation instance; returns the result lines.
 */
function RunDriver( mode )
{
   const out = path.join( DOC, mode + ".txt" );
   const r = spawnSync( "powershell", [ "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join( ROOT, "tools", "run-pi.ps1" ),
                                        "-Script", "dist/doc/build-doc-driver.js", "-Out", out, "-ScriptArgs", mode, "-TimeoutMinutes", "5" ],
                        { cwd: ROOT, encoding: "utf8", stdio: [ "ignore", "pipe", "pipe" ] } );
   const lines = fs.existsSync( out ) ? fs.readFileSync( out, "utf8" ).split( /\r?\n/ ).filter( l => l.length > 0 ) : [];
   return { lines, status: r.status, output: String( r.stdout ) + String( r.stderr ) };
}

function Main( argv )
{
   let pixinsight = PIXINSIGHT;
   for ( let i = 0; i < argv.length; ++i )
      if ( argv[i] === "--pixinsight" )
         pixinsight = argv[++i].replace( /\\/g, "/" );
      else
         throw new Error( "build-doc: unknown argument " + argv[i] );
   const release = require( "./package.js" ).Release();
   const problems = [];
   const record = { version: release.version, date: release.date, sources: DocSources( ROOT ), ok: false, problems,
                    inspected: false, opened: false };
   fs.rmSync( DOC, { recursive: true, force: true } );
   fs.mkdirSync( path.join( DOC, "src", "figures" ), { recursive: true } );
   const Done = () =>
   {
      record.ok = problems.length === 0;
      fs.writeFileSync( path.join( DOC, "build.json" ), JSON.stringify( record, null, 3 ) + "\n" );
      console.log( "build-doc: " + (record.ok ? "passed" : "FAILED: " + problems.join( "; " )) );
      console.log( "build-doc: the " + IDS.length + " pages were " + (record.inspected ? "inspected (static reading of the HTML)" : "not inspected") +
                   (record.opened ? " and opened in PixInsight's web view (" + record.view + ")" : ", and not opened in a web view") );
      return record.ok ? 0 : 1;
   };

   // 1. the PIDoc files and their figures
   for ( const p of G.PAGES )
   {
      const conv = G.PagePidoc( p );
      fs.writeFileSync( path.join( DOC, "src", p.id + ".pidoc" ), conv.pidoc );
      for ( const f of conv.figures )
         fs.copyFileSync( path.join( ROOT, "docs", f ), path.join( DOC, "src", f ) );
      console.log( "build-doc: " + p.id + ": " + conv.chapters.length + " chapters, " + conv.figures.length + " figures, brief of " +
                   conv.brief.length + " characters" );
   }

   // 2. the compile
   fs.writeFileSync( path.join( DOC, "build-doc-driver.js" ), DriverText( pixinsight ) );
   const c = RunDriver( "compile" );
   for ( const l of c.lines )
      console.log( "   " + l );
   if ( c.status !== 0 || c.lines.filter( l => l.startsWith( "PASS compiled" ) ).length !== IDS.length )
   {
      problems.push( "the compile failed (dist/doc/compile.txt and compile.log)" );
      return Done();
   }

   // 3. the policy and the footer
   const shared = InspectShared( pixinsight );
   for ( const p of shared )
      problems.push( "inspection: " + p );
   record.pages = {};
   record.inspection = { shared };
   for ( const id of IDS )
   {
      const pageDir = path.join( DOC, "tree", "scripts", id );
      const pageFile = path.join( pageDir, id + ".html" );
      const html = FinishPage( fs.readFileSync( pageFile, "utf8" ), release.date );
      fs.writeFileSync( pageFile, html );
      record.pages[id] = { size: Buffer.byteLength( html ), sha1: Sha1( Buffer.from( html, "utf8" ) ),
                           images: fs.readdirSync( path.join( pageDir, "images" ) ).sort() };

      // 4. the inspection
      const insp = InspectPage( html, pageDir, path.join( DOC, "tree" ) );
      record.inspection[id] = { checked: insp.checked, found: insp.found, problems: insp.problems };
      for ( const p of insp.problems )
         problems.push( "inspection of " + id + ": " + p );
      console.log( "build-doc: " + id + " inspected (" + insp.checked.length + " checks): " +
                   ((insp.problems.length === 0) ? "nothing found" : insp.problems.join( "; " )) + "; " + insp.found.join( "; " ) );
   }
   record.inspected = true;
   console.log( "build-doc: shared files: " + ((shared.length === 0) ? "clean" : shared.join( "; " )) );

   // 5. the look in a web view
   const v = RunDriver( "view" );
   for ( const l of v.lines )
      console.log( "   " + l );
   record.opened = v.lines.filter( l => l.startsWith( "INFO web view:" ) ).length === IDS.length;
   record.view = v.lines.filter( l => /^(PASS|FAIL)/.test( l ) ).length + " checks, " + v.lines.filter( l => /^FAIL/.test( l ) ).length + " failed";
   record.viewLines = v.lines;
   if ( v.status !== 0 || v.lines.some( l => l.startsWith( "FAIL" ) ) || !v.lines.some( l => l === "DONE" ) )
      problems.push( "the web view check failed (dist/doc/view.txt)" );
   return Done();
}

module.exports = { DocSources, FinishPage, InspectPage, POLICY, POLICY_META };

if ( require.main === module )
{
   try
   {
      process.exitCode = Main( process.argv.slice( 2 ) );
   }
   catch ( x )
   {
      console.error( String( x.message || x ) );
      process.exitCode = 1;
   }
}

// ----------------------------------------------------------------------------
// EOF build-doc.js - Released 2026-12-29
