// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// pjsr-node.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.39
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Loads PJSR-style source files into Node for testing.
 *
 * Preprocessor subset (what the core files use):
 *
 *    #include "relative/path.js"    quoted paths, relative to the including file
 *    #define NAME [value]           object-like macros, substituted in code only
 *    #undef NAME
 *    #ifdef NAME / #ifndef NAME / #else / #endif
 *
 * #engine and #feature-* directives are ignored. #include <...> (PJSR system
 * headers), #if/#ifeq-style conditionals, function-like macros and
 * conflicting redefinitions are errors. A line that starts with '#' followed
 * by any other word is left as code (class private fields).
 *
 * Macros are not substituted inside strings, comments or template literals
 * (including their ${} parts). Regular expression literals are not
 * recognised, so a quote character inside one confuses the scanner.
 *
 * The result runs in a vm context holding only ECMAScript built-ins: no
 * console, require, process or PJSR globals, and also no Date, Intl,
 * WebAssembly or Math.random (core code must be deterministic), and no
 * string code generation (eval, new Function). Errors report the original
 * file and line.
 *
 * Usage:   const PJSRNode = require( "./tools/pjsr-node.js" );
 *          let lib = PJSRNode.Load( "src/core/MLRNumerics.js" );
 *          lib.context.MLRMedian( [ 3, 1, 2 ] );   // var and function symbols
 *          lib.get( "SomeLetOrClassName" );         // any top-level binding
 *
 * Command line:   node tools/pjsr-node.js <file.js>   prints the preprocessed
 *                 source with its origin per line.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const vm = require( "node:vm" );

/*
 * ECMAScript (ES2025 and Annex B) global names kept in the bare context.
 * Date and Intl are deliberately absent.
 */
const ES_GLOBALS = [
   "globalThis", "Infinity", "NaN", "undefined",
   "eval", "isFinite", "isNaN", "parseFloat", "parseInt",
   "decodeURI", "decodeURIComponent", "encodeURI", "encodeURIComponent", "escape", "unescape",
   "Object", "Function", "Array", "Number", "Boolean", "String", "Symbol", "BigInt",
   "Math", "JSON", "Reflect", "Proxy", "Promise", "RegExp", "Iterator",
   "Map", "Set", "WeakMap", "WeakSet", "WeakRef", "FinalizationRegistry",
   "ArrayBuffer", "SharedArrayBuffer", "DataView", "Atomics",
   "Int8Array", "Uint8Array", "Uint8ClampedArray", "Int16Array", "Uint16Array",
   "Int32Array", "Uint32Array", "Float16Array", "Float32Array", "Float64Array",
   "BigInt64Array", "BigUint64Array",
   "Error", "AggregateError", "EvalError", "RangeError", "ReferenceError",
   "SyntaxError", "TypeError", "URIError", "SuppressedError",
   "DisposableStack", "AsyncDisposableStack"
];

const HANDLED_DIRECTIVES = new Set( [ "include", "define", "undef", "ifdef", "ifndef", "else", "endif" ] );
const IGNORED_DIRECTIVES = new Set( [ "engine", "feature-id", "feature-icon", "feature-info", "feature-help" ] );
const UNSUPPORTED_CONDITIONALS = new Set( [ "if", "ifeq", "ifneq", "iflt", "ifle", "ifgt", "ifge" ] );
const UNSUPPORTED_DIRECTIVES = new Set( [ "elif", "error", "warning", "pragma", "line" ] );

const DIRECTIVE_REGEX = /^\s*#([A-Za-z][\w-]*)(.*)$/;
const IDENTIFIER_REGEX = /^[A-Za-z_$][\w$]*$/;
const BUNDLE_NAME_REGEX = /(pjsr-bundle-\d+\.js):(\d+)(?::(\d+))?/g;

let s_bundleCount = 0;
const s_bundleLineMaps = new Map();

// ----------------------------------------------------------------------------
// Scanner
// ----------------------------------------------------------------------------

/*
 * Scanner state carried from line to line. The stack holds "block" (inside a
 * block comment), "template" (inside a template literal) or a number (brace
 * depth inside a template ${} expression).
 */
function NewScanState()
{
   return { stack: [] };
}

/*
 * Splits one line into segments { kind: "code"|"comment"|"string", text }.
 * Quoted strings end at the line end; block comments and template literals
 * continue through the state.
 */
function ScanLine( text, state )
{
   const segments = [];
   const n = text.length;
   const top0 = state.stack.length > 0 ? state.stack[state.stack.length - 1] : null;
   let kind = (top0 === "block") ? "comment" : ((top0 === "template") ? "string" : "code");
   let start = 0;
   let i = 0;

   function Switch( newKind, at )
   {
      if ( at > start )
         segments.push( { kind, text: text.slice( start, at ) } );
      kind = newKind;
      start = at;
   }

   while ( i < n )
   {
      const last = state.stack.length - 1;
      const top = last >= 0 ? state.stack[last] : null;
      const c = text[i];

      if ( top === "block" )
      {
         if ( c === "*" && text[i + 1] === "/" )
         {
            i += 2;
            state.stack.pop();
            Switch( "code", i );
         }
         else
            ++i;
         continue;
      }

      if ( top === "template" )
      {
         if ( c === "\\" )
            i += 2;
         else if ( c === "`" )
         {
            ++i;
            state.stack.pop();
            Switch( "code", i );
         }
         else if ( c === "$" && text[i + 1] === "{" )
         {
            i += 2;
            state.stack.push( 0 );
            Switch( "code", i );
         }
         else
            ++i;
         continue;
      }

      // code, at top level or inside a template ${} expression
      if ( c === "/" && text[i + 1] === "/" )
      {
         Switch( "comment", i );
         i = n;
         continue;
      }
      if ( c === "/" && text[i + 1] === "*" )
      {
         Switch( "comment", i );
         i += 2;
         state.stack.push( "block" );
         continue;
      }
      if ( c === "'" || c === "\"" )
      {
         Switch( "string", i );
         ++i;
         while ( i < n && text[i] !== c )
            i += (text[i] === "\\") ? 2 : 1;
         i = Math.min( i + 1, n );
         Switch( "code", i );
         continue;
      }
      if ( c === "`" )
      {
         Switch( "string", i );
         ++i;
         state.stack.push( "template" );
         continue;
      }
      if ( typeof top === "number" )
      {
         if ( c === "{" )
            state.stack[last] = top + 1;
         else if ( c === "}" )
         {
            if ( top === 0 )
            {
               state.stack.pop();
               Switch( "string", i );
               ++i;
               continue;
            }
            state.stack[last] = top - 1;
         }
      }
      ++i;
   }

   if ( n > start )
      segments.push( { kind, text: text.slice( start ) } );
   return segments;
}

/*
 * Returns the source with every comment and string literal replaced by spaces.
 * Line structure is preserved, so line numbers stay valid.
 */
function StripCommentsAndStrings( source )
{
   const state = NewScanState();
   return source.split( /\r?\n/ ).map( line =>
      ScanLine( line, state ).map( s => (s.kind === "code") ? s.text : " ".repeat( s.text.length ) ).join( "" )
   ).join( "\n" );
}

// ----------------------------------------------------------------------------
// Macro expansion
// ----------------------------------------------------------------------------

function ExpandCode( code, defines, seen )
{
   // Numbers are matched so that identifier-like parts of them (1e5, 0x1F) are skipped.
   return code.replace( /[A-Za-z_$][\w$]*|\d[\w.$]*/g, token =>
   {
      if ( !defines.has( token ) || seen.has( token ) )
         return token;
      const inner = new Set( seen );
      inner.add( token );
      return ExpandText( defines.get( token ), defines, inner );
   } );
}

function ExpandText( text, defines, seen )
{
   return ScanLine( text, NewScanState() ).map( s =>
      (s.kind === "code") ? ExpandCode( s.text, defines, seen ) : s.text ).join( "" );
}

function ExpandLine( line, state, defines )
{
   if ( defines.size === 0 )
   {
      ScanLine( line, state );
      return line;
   }
   return ScanLine( line, state ).map( s =>
      (s.kind === "code") ? ExpandCode( s.text, defines, new Set() ) : s.text ).join( "" );
}

/*
 * Removes comments from the remainder of a directive line.
 */
function DirectiveArgument( rest )
{
   return ScanLine( rest, NewScanState() ).filter( s => s.kind !== "comment" ).map( s => s.text ).join( "" ).trim();
}

// ----------------------------------------------------------------------------
// Preprocessor
// ----------------------------------------------------------------------------

/*
 * Preprocesses a file and everything it includes.
 *
 * options.defines   { NAME: value } macros defined before the first line
 *                   (use "" for a plain flag such as MLR_LIBRARY_MODE).
 *
 * Returns { code, lineMap: [ { file, line } ], files, defines }.
 */
function Preprocess( entryPath, options )
{
   options = options || {};
   const defines = new Map();
   for ( const [ name, value ] of Object.entries( options.defines || {} ) )
      defines.set( name, String( value ) );
   const out = [];
   const lineMap = [];
   const files = [];

   ProcessFile( path.resolve( entryPath ), [] );
   return { code: out.join( "\n" ), lineMap, files, defines };

   function ProcessFile( file, includeStack )
   {
      if ( includeStack.length > 64 )
         throw new Error( "#include nesting deeper than 64 levels at " + file + " (missing include guard?)" );

      let text;
      try
      {
         text = fs.readFileSync( file, "utf8" );
      }
      catch ( x )
      {
         const from = includeStack.length > 0 ? " (included from " + includeStack[includeStack.length - 1] + ")" : "";
         throw new Error( "cannot read " + file + from );
      }
      if ( text.charCodeAt( 0 ) === 0xFEFF )
         text = text.slice( 1 );
      files.push( file );

      const lines = text.split( /\r?\n/ );
      const conditionals = [];
      const scan = NewScanState();
      const IsActive = () => conditionals.length === 0 || conditionals[conditionals.length - 1].active;

      for ( let ln = 0; ln < lines.length; ++ln )
      {
         const where = file + ":" + (ln + 1);
         const m = (scan.stack.length === 0) ? DIRECTIVE_REGEX.exec( lines[ln] ) : null;
         const name = m ? m[1] : null;
         const isDirective = m !== null && (HANDLED_DIRECTIVES.has( name ) || IGNORED_DIRECTIVES.has( name ) ||
                             UNSUPPORTED_CONDITIONALS.has( name ) || UNSUPPORTED_DIRECTIVES.has( name ));
         if ( !isDirective )
         {
            if ( IsActive() )
            {
               out.push( ExpandLine( lines[ln], scan, defines ) );
               lineMap.push( { file, line: ln + 1 } );
            }
            continue;
         }

         let rest = m[2];
         while ( /\\\s*$/.test( rest ) && ln + 1 < lines.length )
            rest = rest.replace( /\\\s*$/, " " ) + lines[++ln];
         const arg = DirectiveArgument( rest );
         const active = IsActive();

         switch ( name )
         {
         case "ifdef":
         case "ifndef":
            {
               const macro = arg.split( /\s+/ )[0];
               if ( !IDENTIFIER_REGEX.test( macro ) )
                  throw new Error( where + ": #" + name + " needs a macro name" );
               const test = defines.has( macro ) === (name === "ifdef");
               conditionals.push( { parentActive: active, active: active && test, taken: test, hasElse: false, where } );
            }
            break;
         case "else":
            {
               const top = conditionals[conditionals.length - 1];
               if ( top === undefined )
                  throw new Error( where + ": #else without #ifdef/#ifndef" );
               if ( top.hasElse )
                  throw new Error( where + ": second #else for the conditional opened at " + top.where );
               top.hasElse = true;
               top.active = top.parentActive && !top.taken;
            }
            break;
         case "endif":
            if ( conditionals.length === 0 )
               throw new Error( where + ": #endif without #ifdef/#ifndef" );
            conditionals.pop();
            break;
         default:
            if ( UNSUPPORTED_CONDITIONALS.has( name ) )
            {
               if ( active )
                  throw new Error( where + ": #" + name + " is not supported by pjsr-node" );
               conditionals.push( { parentActive: false, active: false, taken: true, hasElse: false, where } );
               break;
            }
            if ( !active || IGNORED_DIRECTIVES.has( name ) )
               break;
            if ( UNSUPPORTED_DIRECTIVES.has( name ) )
               throw new Error( where + ": #" + name + " is not supported by pjsr-node" );
            if ( name === "define" )
               Define( arg, where );
            else if ( name === "undef" )
               defines.delete( arg.split( /\s+/ )[0] );
            else if ( name === "include" )
               Include( arg, file, where, includeStack );
            break;
         }
      }

      if ( conditionals.length > 0 )
         throw new Error( file + ": conditional opened at " + conditionals[conditionals.length - 1].where + " has no #endif" );
   }

   function Define( arg, where )
   {
      const m = /^([A-Za-z_$][\w$]*)(\(?)\s*(.*)$/.exec( arg );
      if ( m === null )
         throw new Error( where + ": #define needs a macro name" );
      if ( m[2] === "(" )
         throw new Error( where + ": function-like macro " + m[1] + "() is not supported by pjsr-node" );
      const value = m[3].trim();
      if ( defines.has( m[1] ) && defines.get( m[1] ) !== value )
         throw new Error( where + ": " + m[1] + " redefined with a different value" );
      defines.set( m[1], value );
   }

   function Include( arg, file, where, includeStack )
   {
      let m = /^<([^>]+)>/.exec( arg );
      if ( m !== null )
         throw new Error( where + ": #include <" + m[1] + ">: PJSR system headers are not available " +
                          "in Node; core files must not include them" );
      m = /^"([^"]+)"/.exec( arg );
      if ( m === null )
         throw new Error( where + ": #include needs a \"quoted/path.js\"" );
      ProcessFile( path.resolve( path.dirname( file ), m[1] ), includeStack.concat( [ file ] ) );
   }
}

// ----------------------------------------------------------------------------
// Bare context and loading
// ----------------------------------------------------------------------------

/*
 * Creates a vm context that holds only the ES_GLOBALS, plus any extra globals
 * supplied by a test (for example a stub CoreApplication for the entry
 * script). Returns { context, removed } where removed lists deleted names.
 *
 * The context is created with vm.constants.DONT_CONTEXTIFY, so its global is
 * an ordinary object rather than a contextified sandbox behind interceptors.
 * Every global lookup in core code (Math, Float32Array, the MLR functions)
 * goes through that object, and with interceptors a pixel loop runs about 40
 * times slower than in plain Node. context is then the global object itself.
 */
function CreateBareContext( extraGlobals )
{
   const context = vm.createContext( vm.constants.DONT_CONTEXTIFY,
                                     { name: "pjsr-node", codeGeneration: { strings: false, wasm: false } } );
   const prune = vm.runInContext(
      "(function( allowed )\n" +
      "{\n" +
      "   const removed = [];\n" +
      "   for ( const name of Object.getOwnPropertyNames( globalThis ) )\n" +
      "      if ( !allowed.includes( name ) )\n" +
      "      {\n" +
      "         delete globalThis[name];\n" +
      "         removed.push( name );\n" +
      "      }\n" +
      "   delete Math.random;\n" +
      "   return removed;\n" +
      "})", context );
   const removed = Array.from( prune( ES_GLOBALS ) );
   for ( const [ name, value ] of Object.entries( extraGlobals || {} ) )
      context[name] = value;
   return { context, removed };
}

/*
 * Rewrites bundle locations (pjsr-bundle-N.js:line:column) in a stack trace
 * or message to the original file and line.
 */
function RewriteStack( text )
{
   if ( typeof text !== "string" )
      return text;
   return text.replace( BUNDLE_NAME_REGEX, ( match, bundle, line, column ) =>
   {
      const map = s_bundleLineMaps.get( bundle );
      const origin = map ? map[Number( line ) - 1] : undefined;
      if ( origin === undefined )
         return match;
      return origin.file + ":" + origin.line + (column !== undefined ? ":" + column : "");
   } );
}

function RemapError( x )
{
   if ( x !== null && typeof x === "object" && typeof x.stack === "string" )
   {
      try
      {
         x.stack = RewriteStack( x.stack );
      }
      catch ( _ )
      {
      }
   }
   return x;
}

/*
 * Preprocesses entryPath and runs it in a fresh bare context.
 *
 * options.defines   see Preprocess()
 * options.globals   extra globals placed in the context before the code runs
 *
 * Returns { context, get( name ), files, defines, code, removedGlobals }.
 * Top-level 'var' and 'function' symbols are properties of context; get()
 * also reaches top-level let, const and class bindings.
 */
function Load( entryPath, options )
{
   options = options || {};
   const pp = Preprocess( entryPath, options );
   const bare = CreateBareContext( options.globals );
   const filename = "pjsr-bundle-" + (++s_bundleCount) + ".js";
   s_bundleLineMaps.set( filename, pp.lineMap );
   try
   {
      new vm.Script( pp.code, { filename } ).runInContext( bare.context );
   }
   catch ( x )
   {
      throw RemapError( x );
   }
   return {
      context: bare.context,
      get( name )
      {
         if ( !IDENTIFIER_REGEX.test( name ) )
            throw new Error( "get(): not an identifier: " + name );
         return vm.runInContext( name, bare.context );
      },
      files: pp.files,
      defines: pp.defines,
      code: pp.code,
      removedGlobals: bare.removed
   };
}

module.exports = {
   ES_GLOBALS,
   Preprocess,
   Load,
   CreateBareContext,
   RewriteStack,
   RemapError,
   StripCommentsAndStrings,
   ScanLine,
   NewScanState
};

if ( require.main === module )
{
   if ( process.argv.length < 3 )
   {
      console.error( "usage: node tools/pjsr-node.js <file.js>" );
      process.exit( 2 );
   }
   const pp = Preprocess( process.argv[2] );
   const root = path.dirname( path.resolve( process.argv[2] ) );
   pp.code.split( "\n" ).forEach( ( line, i ) =>
   {
      const o = pp.lineMap[i];
      console.log( (path.relative( root, o.file ) + ":" + o.line).padEnd( 28 ) + " | " + line );
   } );
}

// ----------------------------------------------------------------------------
// EOF pjsr-node.js - Released 2026-12-31
