// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// set-version.test.js - Released 2026-12-06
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
 * tools/set-version.js (milestone M13; design 11 (a) 1, D273; 9.1's
 * setVersion): a copy of three banner files in a temporary git repository.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { execFileSync } = require( "node:child_process" );
const { ROOT, assert, Test, WriteTree, RemoveTree } = require( "./harness.js" );
const SV = require( "../../tools/set-version.js" );

function Git( dir, args )
{
   return execFileSync( "git", [ "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "init.defaultBranch=main" ].concat( args ),
                        { cwd: dir, encoding: "utf8", stdio: [ "ignore", "pipe", "pipe" ] } );
}

/*
 * A repository holding copies of the entry scripts, one core file and one
 * tool, committed.
 */
function MakeRepository()
{
   const files = {};
   for ( const name of [ "src/MicrolensReflectionRemoval.js", "src/MLRFixStarGlow.js", "src/MLRBeforeAfter.js", "src/core/MLRStore.js", "tools/publish.js" ] )
      files[name] = fs.readFileSync( path.join( ROOT, name ), "utf8" );
   const dir = WriteTree( files );
   Git( dir, [ "init", "-q" ] );
   Git( dir, [ "add", "-A" ] );
   Git( dir, [ "commit", "-q", "-m", "start" ] );
   return dir;
}

function Read( dir, name )
{
   return fs.readFileSync( path.join( dir, name ), "utf8" );
}

Test( "setVersion: semantic-version order, with a pre-release before its release", () =>
{
   const order = [ "0.0.1", "0.9.9", "1.0.0-alpha", "1.0.0-rc.1", "1.0.0-rc.2", "1.0.0-rc.10", "1.0.0", "1.0.1", "1.10.0" ];
   for ( let i = 0; i + 1 < order.length; ++i )
   {
      assert.ok( SV.CompareVersions( order[i], order[i + 1] ) < 0, order[i] + " < " + order[i + 1] );
      assert.ok( SV.CompareVersions( order[i + 1], order[i] ) > 0, order[i + 1] + " > " + order[i] );
   }
   assert.equal( SV.CompareVersions( "1.0.0-rc.1", "1.0.0-rc.1" ), 0 );
   for ( const bad of [ "1.0", "1.0.0+abc1234", "01.0.0", "v1.0.0", "1.0.0-" ] )
      assert.equal( SV.ParseVersion( bad ), null, bad );
} );

Test( "setVersion: the version line, both dates and VERSION change; a lower version, a dirty tree and an existing tag are refused", () =>
{
   // versions above any present one, so the test does not age with the next release
   const dir = MakeRepository();
   try
   {
      const r = SV.SetVersion( dir, "9.0.0-rc.1", "2026-12-24" );
      assert.equal( r.from, SV.PresentVersion( ROOT ) );
      assert.deepEqual( r.files, [ "src/MLRBeforeAfter.js", "src/MLRFixStarGlow.js", "src/MicrolensReflectionRemoval.js", "src/core/MLRStore.js", "tools/publish.js" ] );
      for ( const name of r.files )
      {
         const text = Read( dir, name );
         const base = path.basename( name );
         assert.ok( text.includes( "This file is part of MicrolensReflectionRemoval script version 9.0.0-rc.1\n" ), name + ": version line" );
         assert.ok( text.includes( "// " + base + " - Released 2026-12-24\n" ), name + ": the header's date" );
         assert.ok( text.includes( "// EOF " + base + " - Released 2026-12-24" ), name + ": the EOF line's date" );
         assert.equal( (text.match( /Released \d{4}-\d{2}-\d{2}/g ) || []).filter( d => d !== "Released 2026-12-24" ).length, 0,
                       name + ": another date left" );
      }
      for ( const name of SV.ENTRIES )
         assert.ok( Read( dir, name ).includes( "#define VERSION \"9.0.0-rc.1\"" ), "VERSION of " + name );
      assert.equal( SV.PresentVersion( dir ), "9.0.0-rc.1" );

      // a dirty tree (the changes just made are not committed)
      assert.throws( () => SV.SetVersion( dir, "9.0.0-rc.2", "2026-12-24" ), /uncommitted changes/ );
      Git( dir, [ "commit", "-q", "-a", "-m", "9.0.0-rc.1" ] );
      // a lower version
      assert.throws( () => SV.SetVersion( dir, "0.9.0", "2026-12-24" ), /below the present version/ );
      assert.throws( () => SV.SetVersion( dir, "9.0.0-beta.3", "2026-12-24" ), /below the present version/ );
      // an existing tag, either spelling
      Git( dir, [ "tag", "v9.0.0" ] );
      assert.throws( () => SV.SetVersion( dir, "9.0.0", "2026-12-24" ), /already has a git tag/ );
      Git( dir, [ "tag", "9.0.1" ] );
      assert.throws( () => SV.SetVersion( dir, "9.0.1", "2026-12-24" ), /already has a git tag/ );
      // a stamp and a bad date
      assert.throws( () => SV.SetVersion( dir, "9.0.0+abc1234", "2026-12-24" ), /build stamp/ );
      assert.throws( () => SV.SetVersion( dir, "9.0.2", "2026-02-30" ), /not a date/ );
      // nothing was written by the refusals
      assert.equal( Git( dir, [ "status", "--porcelain" ] ).trim(), "" );
      // the release itself
      const r2 = SV.SetVersion( dir, "9.0.2", "2026-12-25" );
      assert.equal( r2.files.length, 5 );
      assert.ok( Read( dir, "tools/publish.js" ).includes( "script version 9.0.2\n" ) );
   }
   finally
   {
      RemoveTree( dir );
   }
} );

// ----------------------------------------------------------------------------
// EOF set-version.test.js - Released 2026-12-06
