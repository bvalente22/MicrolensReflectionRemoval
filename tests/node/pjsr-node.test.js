// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// pjsr-node.test.js - Released 2026-11-29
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
 * Tests of the preprocessor and loader in tools/pjsr-node.js.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, WriteTree, RemoveTree } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

function Lines( ...lines )
{
   return lines.join( "\n" ) + "\n";
}

/*
 * Runs fn( dir ) on a temporary tree and removes the tree afterwards.
 */
function WithTree( files, fn )
{
   const dir = WriteTree( files );
   try
   {
      return fn( dir );
   }
   finally
   {
      RemoveTree( dir );
   }
}

Test( "a guarded file included twice is emitted once", () =>
{
   WithTree( {
      "main.js": Lines( "#include \"lib/A.js\"", "#include \"lib/A.js\"", "var mainCount = counter;" ),
      "lib/A.js": Lines( "#ifndef __A_js", "#define __A_js", "var counter = (typeof counter === \"number\") ? counter + 1 : 1;", "#endif   // __A_js" )
   }, dir =>
   {
      const lib = PJSRNode.Load( path.join( dir, "main.js" ) );
      assert.equal( lib.context.mainCount, 1 );
      assert.equal( lib.files.length, 3 ); // main, A, A again (guarded)
   } );
} );

Test( "quoted includes resolve relative to the including file", () =>
{
   WithTree( {
      "main.js": Lines( "#include \"core/B.js\"", "var fromMain = B() + C();" ),
      "core/B.js": Lines( "#ifndef __B_js", "#define __B_js", "#include \"C.js\"", "#include \"../shared/D.js\"",
                          "function B() { return 10 + D(); }", "#endif" ),
      "core/C.js": Lines( "#ifndef __C_js", "#define __C_js", "function C() { return 100; }", "#endif" ),
      "shared/D.js": Lines( "#ifndef __D_js", "#define __D_js", "function D() { return 1; }", "#endif" )
   }, dir =>
   {
      const lib = PJSRNode.Load( path.join( dir, "main.js" ) );
      assert.equal( lib.context.fromMain, 111 );
   } );
} );

Test( "#define constants are substituted in code, not in strings or comments", () =>
{
   WithTree( {
      "main.js": Lines(
         "#define SCALE 4.685",
         "#define TWICE (2*SCALE)",
         "#define LABEL \"scale\"",
         "var a = SCALE;",
         "var b = TWICE;",
         "var c = \"SCALE\" + 'SCALE' + `SCALE`;",
         "var d = LABEL; // SCALE in a comment",
         "/* SCALE in a",
         "   block comment */ var e = SCALE_X = 1e5 + 0x1F;",
         "var SCALE_X;" )
   }, dir =>
   {
      const lib = PJSRNode.Load( path.join( dir, "main.js" ) );
      assert.equal( lib.context.a, 4.685 );
      assert.equal( lib.context.b, 9.37 );
      assert.equal( lib.context.c, "SCALESCALESCALE" );
      assert.equal( lib.context.d, "scale" );
      assert.equal( lib.context.e, 100031 );
      assert.match( lib.code, /SCALE in a comment/ );
   } );
} );

Test( "#ifdef, #ifndef, #else and predefined macros", () =>
{
   const files = {
      "main.js": Lines(
         "#ifdef MODE_A",
         "var mode = \"A\";",
         "#else",
         "var mode = \"not A\";",
         "#ifndef MODE_B",
         "var inner = \"no B\";",
         "#endif",
         "#endif" )
   };
   WithTree( files, dir =>
   {
      assert.equal( PJSRNode.Load( path.join( dir, "main.js" ) ).context.mode, "not A" );
      assert.equal( PJSRNode.Load( path.join( dir, "main.js" ) ).context.inner, "no B" );
      const a = PJSRNode.Load( path.join( dir, "main.js" ), { defines: { MODE_A: "" } } );
      assert.equal( a.context.mode, "A" );
      assert.equal( a.context.inner, undefined );
   } );
} );

Test( "PJSR system includes and unsupported directives are errors", () =>
{
   WithTree( {
      "sys.js": Lines( "var x = 1;", "#include <pjsr/UndoFlag.jsh>" ),
      "ifeq.js": Lines( "#ifeq __PI_PLATFORM__ MACOSX", "#endif" ),
      "open.js": Lines( "#ifndef __OPEN_js", "var x = 1;" ),
      "fn.js": Lines( "#define SQ(x) ((x)*(x))" ),
      "redef.js": Lines( "#define K 1", "#define K 2" )
   }, dir =>
   {
      assert.throws( () => PJSRNode.Load( path.join( dir, "sys.js" ) ), /sys\.js:2: #include <pjsr\/UndoFlag\.jsh>/ );
      assert.throws( () => PJSRNode.Load( path.join( dir, "ifeq.js" ) ), /#ifeq is not supported/ );
      assert.throws( () => PJSRNode.Load( path.join( dir, "open.js" ) ), /has no #endif/ );
      assert.throws( () => PJSRNode.Load( path.join( dir, "fn.js" ) ), /function-like macro/ );
      assert.throws( () => PJSRNode.Load( path.join( dir, "redef.js" ) ), /redefined/ );
   } );
} );

Test( "class private fields and #feature-info continuations pass through", () =>
{
   WithTree( {
      "main.js": Lines(
         "#feature-info  First line \\",
         "   continued line with words \\",
         "   last line.",
         "var Counter = class",
         "{",
         "   #count = 0;",
         "   next() { return ++this.#count; }",
         "};",
         "var c = new Counter(); c.next(); var two = c.next();" )
   }, dir =>
   {
      const lib = PJSRNode.Load( path.join( dir, "main.js" ) );
      assert.equal( lib.context.two, 2 );
      assert.doesNotMatch( lib.code, /continued line/ );
   } );
} );

Test( "errors report the original file and line", () =>
{
   WithTree( {
      "main.js": Lines( "#include \"sub/Thrower.js\"", "var ok = 1;" ),
      "sub/Thrower.js": Lines( "#ifndef __Thrower_js", "#define __Thrower_js", "", "function Throw()", "{",
                               "   throw new Error( \"boom\" );", "}", "#endif" ),
      "syntax.js": Lines( "#define X 1", "var a = 1;", "var b = ;" )
   }, dir =>
   {
      const lib = PJSRNode.Load( path.join( dir, "main.js" ) );
      try
      {
         lib.context.Throw();
         assert.fail( "Throw() did not throw" );
      }
      catch ( x )
      {
         assert.match( PJSRNode.RewriteStack( x.stack ), /Thrower\.js:6:/ );
      }
      assert.throws( () => PJSRNode.Load( path.join( dir, "syntax.js" ) ), x =>
         x.name === "SyntaxError" && /syntax\.js:3/.test( x.stack ) );
   } );
} );

Test( "top-level let, const and class bindings are reachable through get()", () =>
{
   WithTree( {
      "main.js": Lines( "let L = 2;", "const K = 3;", "class Q { static v() { return 4; } }" )
   }, dir =>
   {
      const lib = PJSRNode.Load( path.join( dir, "main.js" ) );
      assert.equal( lib.get( "L" ) + lib.get( "K" ) + lib.get( "Q" ).v(), 9 );
      assert.equal( lib.context.L, undefined );
      assert.throws( () => lib.get( "L; 1" ), /not an identifier/ );
   } );
} );

Test( "the entry script loads in library mode (core only in Node); main() opens the dialog or runs headless", () =>
{
   let required = null;
   const lib = PJSRNode.Load( path.join( ROOT, "src", "MicrolensReflectionRemoval.js" ), {
      defines: { MLR_LIBRARY_MODE: "", MLR_CORE_ONLY: "" },
      globals: {
         CoreApplication: { ensureMinimumVersion: ( ...v ) => { required = v; } }
      }
   } );
   assert.deepEqual( required, [ 1, 9, 6 ] );
   // M13: the version tools/set-version.js wrote, the same as the banner's
   const banner = /This file is part of MicrolensReflectionRemoval script version (\S+)/.exec(
      require( "node:fs" ).readFileSync( path.join( ROOT, "src", "MicrolensReflectionRemoval.js" ), "utf8" ) );
   assert.ok( banner !== null, "the entry script's banner has no version line" );
   assert.equal( lib.defines.get( "VERSION" ), "\"" + banner[1] + "\"" );
   assert.equal( typeof lib.context.MLRMedian, "function", "the entry script includes core/MLRNumerics.js" );
   // the platform part (M10) is left out in Node, and main() is not run in
   // library mode
   assert.equal( typeof lib.context.main, "undefined", "main() is platform code" );
   assert.equal( typeof lib.context.MLRDialog, "undefined", "the dialog is platform code" );
   // main(): headless on a view target, a global icon run or automation;
   // else the dialog on the active view
   const text = require( "node:fs" ).readFileSync( path.join( ROOT, "src", "MicrolensReflectionRemoval.js" ), "utf8" );
   const body = text.slice( text.indexOf( "function main()" ) );
   assert.match( body, /Parameters\.isViewTarget[\s\S]*MLRRunHeadless\( Parameters\.targetView, "replace" \)/ );
   assert.match( body, /Parameters\.isGlobalTarget \|\| CoreApplication\.automationMode/ );
   // D394: past the question about an image that was corrected already
   assert.match( body, /const view = MLRAskCorrected\( window\.currentView \);\s+if \( view === null \)\s+return;/ );
   assert.match( body, /new MLRDialog\( view, \{\} \)/ );
   assert.match( text, /#ifndef MLR_LIBRARY_MODE\s+main\(\);\s+#endif/ );
} );

// ----------------------------------------------------------------------------
// EOF pjsr-node.test.js - Released 2026-11-29
