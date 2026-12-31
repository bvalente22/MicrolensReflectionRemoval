// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// package.test.js - Released 2026-12-06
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
 * tools/package.js (milestone M13; design 11 (a) 2 and 5, D274, D277,
 * D283; 9.1's iconFile, zipWriter and xri): the icon by reading, the zip
 * writer on a made-up tree, updates.xri of a made-up archive, and which
 * signature belongs to which entry script (D383).
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test, WriteTree, RemoveTree } = require( "./harness.js" );
const P = require( "../../tools/package.js" );

Test( "iconFile: the icon is square (512), under 20 KB, and holds no script, image, foreign object, import, font or outside reference", () =>
{
   const file = path.join( ROOT, "rsc", "MicrolensReflectionRemoval.svg" );
   const text = fs.readFileSync( file, "utf8" );
   assert.deepEqual( P.CheckIcon( text, fs.statSync( file ).size ), [] );
   assert.ok( (text.match( /<circle\b/g ) || []).length - 2 <= 9, "at most nine discs (the star's two circles aside)" );
   // the checks themselves
   const bad = [
      [ text.replace( "viewBox=\"0 0 512 512\"", "viewBox=\"0 0 512 400\"" ), /view box/ ],
      [ text.replace( "</svg>", "<script>alert(1)</script></svg>" ), /<script>/ ],
      [ text.replace( "</svg>", "<image href=\"x.png\"/></svg>" ), /<image>/ ],
      [ text.replace( "</svg>", "<foreignObject/></svg>" ), /foreignObject/ ],
      [ text.replace( "</svg>", "<text>Hi</text></svg>" ), /<text>/ ],
      [ text.replace( "url(#sky)", "url(https://example.invalid/a.svg#sky)" ), /reference/ ],
      [ text.replace( "<rect ", "<rect onclick=\"x()\" " ), /event handler/ ],
      [ text.replace( "</svg>", "<style>@import url(a.css);</style></svg>" ), /@import/ ] ];
   for ( const [ t, re ] of bad )
      assert.ok( P.CheckIcon( t, t.length ).some( p => re.test( p ) ), "not refused: " + re );
   assert.ok( P.CheckIcon( text, 20*1024 ).some( p => /bytes/.test( p ) ), "the size" );
} );

Test( "zipWriter: the same made-up tree gives the same bytes twice; tar -xf unpacks it to the same tree; a backslash name is refused", () =>
{
   const files = {
      "src/scripts/MicrolensReflectionRemoval/MicrolensReflectionRemoval.js": "// entry\n" + "x".repeat( 5000 ) + "\n",
      "src/scripts/MicrolensReflectionRemoval/core/A.js": "var a = 1;\n",
      "rsc/icons/script/MicrolensReflectionRemoval/MicrolensReflectionRemoval.svg": "<svg/>",
      "doc/scripts/MicrolensReflectionRemoval/images/f.png": Buffer.from( [ 0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 255, 0 ] ),
      "doc/scripts/MicrolensReflectionRemoval/MicrolensReflectionRemoval.html": "<html></html>\n" };
   const tree = WriteTree( files );
   const work = WriteTree( {} );
   try
   {
      const names = Object.keys( files );
      const Entries = () => names.slice().reverse().map( name => ( { name, data: fs.readFileSync( path.join( tree, name ) ) } ) );
      const a = P.ZipWrite( Entries(), "2026-12-06" );
      const b = P.ZipWrite( Entries().reverse(), "2026-12-06" );
      assert.ok( a.equals( b ), "two runs differ" );
      assert.equal( P.Sha1( a ), P.Sha1( b ) );
      assert.ok( !a.equals( P.ZipWrite( Entries(), "2026-12-07" ) ), "the date is not in the archive" );
      // name order and no extra fields, read back
      const back = P.ZipRead( a );
      assert.deepEqual( back.map( e => e.name ), names.slice().sort() );
      for ( const e of back )
         assert.ok( e.data.equals( fs.readFileSync( path.join( tree, e.name ) ) ), e.name );
      // another program unpacks it to the same tree
      const zipFile = path.join( work, "t.zip" );
      fs.writeFileSync( zipFile, a );
      assert.equal( P.CheckUnpacked( zipFile, tree, path.join( work, "out" ) ), names.length );
      // refused names
      for ( const bad of [ "src\\a.js", "/abs/a.js", "X:/made/up/a.js", "a/../b.js", "dir/", "naïve.js" ] )
         assert.throws( () => P.ZipWrite( [ { name: bad, data: Buffer.from( "x" ) } ], "2026-12-06" ), /not a relative path/, bad );
      assert.throws( () => P.ZipWrite( [ { name: "a", data: Buffer.alloc( 1 ) }, { name: "a", data: Buffer.alloc( 1 ) } ], "2026-12-06" ), /twice/ );
   }
   finally
   {
      RemoveTree( tree );
      RemoveTree( work );
   }
} );

Test( "xri: updates.xri of a made-up archive parses; fileName, sha1, releaseDate, the platform and the four remove paths are as designed", () =>
{
   const sha1 = P.Sha1( Buffer.from( "made-up archive" ) );
   const text = P.XriText( { fileName: "MicrolensReflectionRemoval-1.0.0-rc.1.zip", sha1, releaseDate: "20261206", version: "1.0.0-rc.1" } );
   const x = P.XriRead( text );
   assert.equal( x.package.fileName, "MicrolensReflectionRemoval-1.0.0-rc.1.zip" );
   assert.equal( x.package.sha1, sha1 );
   assert.equal( x.package.type, "script" );
   assert.equal( x.package.releaseDate, "20261206" );
   assert.deepEqual( x.platform, { os: "all", arch: "noarch", version: "1.9.6:1.9.6" } );
   assert.deepEqual( x.remove, [ "src/scripts/MicrolensReflectionRemoval", "rsc/icons/script/MicrolensReflectionRemoval",
                                 "doc/scripts/MicrolensReflectionRemoval", "doc/scripts/MLRFixStarGlow", "doc/scripts/MLRCompare" ] );
   assert.equal( x.title, "MicroLensReflection Removal script version 1.0.0-rc.1" );
   assert.ok( !/https?:|serverURL|<Signature/.test( text ), "an address or a signature" );
   // the reader refuses what PixInsight would
   assert.throws( () => P.XriRead( text.replace( "20261206", "20260229" ) ), /release date/ );
   assert.throws( () => P.XriRead( text.replace( sha1, sha1.toUpperCase() ) ), /sha1/ );
   assert.throws( () => P.XriRead( text.replace( "</platform>", "" ) ), /xml/ );
   assert.throws( () => P.XriRead( text.replace( "<p>", "<p>a & b " ) ), /bare '&'/ );
   assert.throws( () => P.XriRead( text.replace( "version=\"1.0\">", "version=\"2.0\">" ) ), /root/ );
} );

Test( "xri (D459): a signed updates.xri is read as without its signature, which PixInsight writes after the root element", () =>
{
   const text = P.XriText( { fileName: "MicrolensReflectionRemoval-1.0.0.zip", sha1: P.Sha1( Buffer.from( "made-up archive" ) ), releaseDate: "20261206", version: "1.0.0" } );
   assert.deepEqual( P.SplitXri( text ), { text, developer: "" } );
   const Signed = attributes => text + "<Signature " + attributes + " encoding=\"Base64\">bWFkZSB1cA==</Signature>\n";
   const s = P.SplitXri( Signed( "developerId=\"MadeUp\" timestamp=\"2026-12-31T12:00:00.000Z\"" ) );
   assert.deepEqual( s, { text, developer: "MadeUp" } );
   assert.deepEqual( P.XriRead( s.text ), P.XriRead( text ) );
   assert.throws( () => P.SplitXri( Signed( "timestamp=\"2026-12-31T12:00:00.000Z\"" ) ), /without a developer/ );
} );

function MadeUpSignature( id, o )
{
   const q = Object.assign( { developer: "MadeUp", time: "2026-12-28T12:00:00.000Z", code: "bWFkZSB1cA==" }, o || {} );
   return "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<xsgn version=\"1.0\" xmlns=\"http://www.pixinsight.com/xsgn\">\n   <CreationTime>" + q.time +
          "</CreationTime>\n   <Signature version=\"1.0\" scriptId=\"" + id + "\" developerId=\"" + q.developer + "\">\n      <Timestamp>" + q.time +
          "</Timestamp>\n      <CodeSignature encoding=\"Base64\">" + q.code + "</CodeSignature>\n   </Signature>\n</xsgn>\n";
}

Test( "signatures (D383): each goes to its own entry script whatever its file is called; none, or all; wrong, double, old and mixed ones are refused", () =>
{
   // the real entry scripts, whose feature ids the signatures name
   const scripts = P.ENTRIES.map( e => ( { name: path.basename( e ), text: fs.readFileSync( path.join( ROOT, e ), "utf8" ) } ) );
   assert.deepEqual( scripts.map( s => s.name ), [ "MicrolensReflectionRemoval.js", "MLRFixStarGlow.js", "MLRCompare.js" ] );
   const changed = new Date( "2026-12-28T11:00:00-00:00" );
   const Match = list => P.MatchSignatures( list.map( ( [ file, text ] ) => ( { file, text } ) ), scripts, changed );
   const main = [ "a.xsgn", MadeUpSignature( "MicrolensReflectionRemoval" ) ];
   const glow = [ "b.xsgn", MadeUpSignature( "MLRFixStarGlow" ) ];
   const anim = [ "d.xsgn", MadeUpSignature( "MLRCompare" ) ];
   assert.deepEqual( Match( [] ), [] );
   for ( const list of [ [ main, glow, anim ], [ anim, glow, main ] ] )
      assert.deepEqual( Match( list ).map( s => s.file + " " + s.name ), [ "a.xsgn MicrolensReflectionRemoval.xsgn", "b.xsgn MLRFixStarGlow.xsgn", "d.xsgn MLRCompare.xsgn" ] );
   assert.throws( () => Match( [ main, anim ] ), /no signature of MLRFixStarGlow\.js/ );
   assert.throws( () => Match( [ glow, anim ] ), /no signature of MicrolensReflectionRemoval\.js/ );
   assert.throws( () => Match( [ main, main, glow, anim ] ), /two signatures/ );
   assert.throws( () => Match( [ main, glow, anim, [ "c.xsgn", MadeUpSignature( "Another" ) ] ] ), /signs Another/ );
   assert.throws( () => Match( [ main, anim, [ "b.xsgn", MadeUpSignature( "MLRFixStarGlow", { time: "2026-12-28T10:59:00.000Z" } ) ] ] ), /older.*sign MLRFixStarGlow\.js again/ );
   assert.throws( () => Match( [ main, anim, [ "b.xsgn", MadeUpSignature( "MLRFixStarGlow", { developer: "Other" } ) ] ] ), /different developers/ );
   for ( const bad of [ "", "<xsgn version=\"1.0\"></xsgn>", MadeUpSignature( "MLRFixStarGlow", { code: "" } ), MadeUpSignature( "MLRFixStarGlow", { time: "x" } ) ] )
      assert.throws( () => Match( [ main, anim, [ "b.xsgn", bad ] ] ), /not a signature file/ );
} );

// ----------------------------------------------------------------------------
// EOF package.test.js - Released 2026-12-06
