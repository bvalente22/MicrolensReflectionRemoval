// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// publish.test.js - Released 2026-12-26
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
 * tools/publish.js and the next number of tools/set-version.js (D331): plain
 * versions, one for each published copy, in a temporary git repository.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { execFileSync, spawnSync } = require( "node:child_process" );
const { ROOT, assert, Test, WriteTree, RemoveTree } = require( "./harness.js" );
const SV = require( "../../tools/set-version.js" );

const ENTRY = "src/MicrolensReflectionRemoval.js";
const SECOND = "src/MLRFixStarGlow.js";
const THIRD = "src/MLRCompare.js";

function Git( dir, args )
{
   return execFileSync( "git", [ "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "init.defaultBranch=main" ].concat( args ),
                        { cwd: dir, encoding: "utf8", stdio: [ "ignore", "pipe", "pipe" ] } ).trim();
}

Test( "nextVersion (D331): the last number one higher; a pre-release's own release", () =>
{
   for ( const [ a, b ] of [ [ "1.0.0", "1.0.1" ], [ "1.0.9", "1.0.10" ], [ "1.4.2", "1.4.3" ], [ "1.0.0-rc.3", "1.0.0" ] ] )
      assert.equal( SV.NextVersion( a ), b );
   assert.throws( () => SV.NextVersion( "1.0.0+abc1234" ), /not MAJOR\.MINOR\.PATCH/ );
} );

Test( "publish (D331): the copy has the plain version and its commit apart; a used number, a lower one and one without a changelog section are refused", () =>
{
   const files = { "LICENSE": "MIT\n", "CHANGELOG.md": "# Changelog\n\n## [9.0.0] - 2026-12-26\n" };
   // the real scripts, each including only a small file and what that one needs
   for ( const name of [ ENTRY, SECOND, THIRD ] )
      files[name] = fs.readFileSync( path.join( ROOT, name ), "utf8" ).replace( /\r\n/g, "\n" )
                      .replace( /^#include .*\n/gm, "" ).replace( "#define MLR_BUILD \"\"\n", "$&#include \"core/MLRStore.js\"\n" );
   files["src/core/MLRStore.js"] = "#ifndef __MLRStore_js\n#define __MLRStore_js\n#include \"MLRMask.js\"\nvar a = 1;\n#endif\n";
   files["src/core/MLRMask.js"] = "#ifndef __MLRMask_js\n#define __MLRMask_js\nvar b = 1;\n#endif\n";
   const dir = WriteTree( files );
   const Commit = text =>
   {
      Git( dir, [ "add", "-A" ] );
      Git( dir, [ "commit", "-q", "-m", text ] );
      return Git( dir, [ "rev-parse", "--short", "HEAD" ] );
   };
   const to = path.join( dir, "dist", "MicrolensReflectionRemoval" );
   const Published = () => fs.readFileSync( path.join( to, "MicrolensReflectionRemoval.js" ), "utf8" );
   const Run = () =>
   {
      const r = spawnSync( process.execPath, [ path.join( ROOT, "tools", "publish.js" ), "--root", dir ], { encoding: "utf8" } );
      return { ok: r.status === 0, text: r.stdout + r.stderr };
   };
   try
   {
      fs.writeFileSync( path.join( dir, ".gitignore" ), "dist/\n" );
      Git( dir, [ "init", "-q" ] );
      Commit( "start" );
      SV.SetVersion( dir, "9.0.0", "2026-12-26" );
      const first = Commit( "Version 9.0.0" );
      let r = Run();
      assert.ok( r.ok && r.text.includes( "published 9.0.0 (commit " + first + ")" ), r.text );
      let text = Published();
      assert.ok( text.includes( "#define VERSION \"9.0.0\"\n" ), "VERSION is not the plain number" );
      assert.ok( text.includes( "#define MLR_BUILD \"" + first + "\"\n" ), "the commit is not in MLR_BUILD" );
      assert.ok( /#feature-info[\s\S]*<br\/>Version 9\.0\.0 \(\d{4}-\d{2}-\d{2}\)\.\n\n#define VERSION/.test( text ), "the description" );
      // the other scripts the same (D377, D415)
      for ( const name of [ SECOND, THIRD ] )
      {
         text = fs.readFileSync( path.join( to, path.basename( name ) ), "utf8" );
         assert.ok( text.includes( "#define VERSION \"9.0.0\"\n" ) && text.includes( "#define MLR_BUILD \"" + first + "\"\n" ), name + ": the stamp" );
         assert.ok( /#feature-info[\s\S]*<br\/>Version 9\.0\.0 \(\d{4}-\d{2}-\d{2}\)\.\n\n#define VERSION/.test( text ), name + ": the description" );
      }
      assert.ok( fs.readFileSync( path.join( to, "PUBLISHED.txt" ), "utf8" ).startsWith( "MicrolensReflectionRemoval 9.0.0\nCommit " + first ) );

      // in the flat form that CodeSign can read (D459)
      assert.ok( text.includes( "\n#include \"core/MLRMask.js\"\n#include \"core/MLRStore.js\"\n" ), "the includes" );
      assert.ok( !fs.readFileSync( path.join( to, "core", "MLRStore.js" ), "utf8" ).includes( "#include" ), "an include in another file" );

      // the same src/ again, after a commit of something else: allowed
      fs.writeFileSync( path.join( dir, "notes.md" ), "text\n" );
      Commit( "notes" );
      r = Run();
      assert.ok( r.ok, r.text );

      // src/ changed under the same number: refused, the copy left alone
      fs.appendFileSync( path.join( dir, "src/core/MLRStore.js" ), "// changed\n" );
      Commit( "a change" );
      r = Run();
      assert.ok( !r.ok && /9\.0\.0 is published already/.test( r.text ) && /set-version\.js next/.test( r.text ), r.text );
      assert.ok( !fs.readFileSync( path.join( to, "core", "MLRStore.js" ), "utf8" ).includes( "// changed" ), "the copy was replaced" );

      // the next number, first without its section in the changelog
      SV.SetVersion( dir, SV.NextVersion( SV.PresentVersion( dir ) ), "2026-12-27" );
      Commit( "Version 9.0.1" );
      r = Run();
      assert.ok( !r.ok && /CHANGELOG\.md has no section "## \[9\.0\.1\]"/.test( r.text ), r.text );
      fs.writeFileSync( path.join( dir, "CHANGELOG.md" ), "# Changelog\n\n## [9.0.1] - 2026-12-27\n\n## [9.0.0] - 2026-12-26\n" );
      Commit( "The changelog" );
      r = Run();
      assert.ok( r.ok && Published().includes( "#define VERSION \"9.0.1\"\n" ), r.text );

      // back to the first commit: a lower number
      Git( dir, [ "checkout", "-q", first ] );
      r = Run();
      assert.ok( !r.ok && /9\.0\.1 is published there already, which is later than 9\.0\.0/.test( r.text ), r.text );
   }
   finally
   {
      RemoveTree( dir );
   }
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF publish.test.js - Released 2026-12-26
