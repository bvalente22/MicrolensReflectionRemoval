// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRReport.test.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.34
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * "Report a problem" (design 7.101): the names and folders taken out, the
 * summary, the copy of the image and the zip, made by the script's own code
 * and read back by tools/read-report.js. All paths and names are made up.
 */

"use strict";

const fs = require( "node:fs" );
const os = require( "node:os" );
const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );
const Read = require( "../../tools/read-report.js" );

const R = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRReport.js" ) ).context;
const M = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRMaps.js" ) ).context;

const Plain = v => JSON.parse( JSON.stringify( v ) );

Test( "D448: a report's texts hold no folder, no account's and no computer's name; file names, web addresses, numbers and times stay", () =>
{
   const clean = R.MLRReportCleaner( { user: "someone", computer: "DESKTOP-ABC1" } );
   const cases = [
      [ "D:/Images of mine/M42 (2026)/master Ha.xisf", "master Ha.xisf" ],
      [ "read C:\\Users\\Some One\\Desktop\\log.txt at 10:15:20", "read log.txt at 10:15:20" ],
      [ "file:///C:/Users/x/a.js:120:7", "file:///a.js:120:7" ],
      [ "\\\\nas\\astro\\a.xisf", "a.xisf" ],
      [ "'/home/me/pictures/a.xisf' is not there", "'a.xisf' is not there" ],
      [ "/Volumes/My Disk/a.xisf", "a.xisf" ],
      [ "https://github.com/x/y/issues", "https://github.com/x/y/issues" ],
      [ "f/6.8, 12/24 of the area, S1 (0,0), 1/2", "f/6.8, 12/24 of the area, S1 (0,0), 1/2" ],
      [ "Someone's image on desktop-abc1", "<user>'s image on <computer>" ],
      [ "master_someoneelse", "master_someoneelse" ]
   ];
   for ( const [ text, want ] of cases )
      assert.equal( clean( text ), want );
   assert.deepEqual( Plain( R.MLRReportCleanValue( { a: [ "D:/x/y.z", 3, null ], b: { c: "someone" } }, clean ) ), { a: [ "y.z", 3, null ], b: { c: "<user>" } } );
   // a short name would take away half the text
   assert.equal( R.MLRReportCleaner( { user: "me" } )( "me and mine" ), "me and mine" );
} );

const LOG = [
   { t: 0, e: "start", version: "1.0.35", build: "abc", pi: "1.9.6 (1)", kind: "dialog", at: "2026-12-30T10:00:00Z", computer: { system: "Windows 11", threads: 8 }, tools: [],
     image: { id: "M42", file: "D:/my images/M42.xisf", width: 100, height: 80, channels: 1 }, header: { FILTER: "Ha" }, history: [ "ImageIntegration" ], pixels: [ { median: 0.01 } ] },
   { t: 1, e: "step", name: "Detecting the microlens pattern", step: "bright stars (step 2 of 9)" },
   { t: 60, e: "detect", how: "first", ok: true, seconds: 59.123, found: { sources: [ {} ], lattices: [ { id: "L1", z: 9.8234, discRadius: 415.2, accepted: true, used: true }, { id: "L2", z: 3, used: false } ], warnings: [] } },
   { t: 70, e: "change", n: 3, dur: 1, set: [ [ "latticeAmount", 1, 0.8 ] ] },
   { t: 80, e: "action", name: "fitEdges", error: "TypeError: x is undefined", trace: [ "MLRFitEdges 120:7" ] },
   { t: 61, e: "said", text: "One pattern found.\nmore of it" },
   { t: 90, e: "said", in: "reflections", text: "Nothing was added." },
   { t: 91, e: "error", where: "applyButton.onClick", error: "Error: broken" }
];

Test( "D448: the summary: the user's words, the computer, the image, every error with its place, what the window said last, the story in the order of time, sessions that PixInsight ended", () =>
{
   const clean = R.MLRReportCleaner( {} );
   const mine = R.MLRReportReadLog( LOG.map( r => JSON.stringify( r ) ).join( "\n" ) + "\n{ broken\n", clean );
   assert.equal( mine.bad, 1 );
   assert.equal( mine.records[0].image.file, "M42.xisf" );
   const cut = R.MLRReportReadLog( LOG.slice( 0, 2 ).map( r => JSON.stringify( r ) ).join( "\n" ), clean );
   const s = R.MLRReportSummary( { script: "The Script", version: "1.0.35", build: "abc", at: "2026-12-30 11:00", words: "It is too dark.", records: mine.records,
                                   others: [ { name: "mlr-1.jsonl", records: cut.records, bad: 0 } ], files: [ { name: "a.txt", what: "a text" } ] } );
   for ( const t of [ "The Script, version 1.0.35, build abc", "It is too dark.", "Windows 11", "Header: FILTER Ha", "Steps in its history: ImageIntegration",
                      "fitEdges: TypeError: x is undefined\n      at MLRFitEdges 120:7", "applyButton.onClick: Error: broken", "reflections: Nothing was added.", "One pattern found.\nmore of it",
                      "1 patterns used (L1 z 9.823, radius 415.2 px)", "1 not used (L2 z 3)", "latticeAmount 1 -> 0.8", "a.txt: a text",
                      "It has no end: PixInsight or the computer stopped while it was open, during \"Detecting the microlens pattern\" (bright stars (step 2 of 9))." ] )
      assert.ok( s.includes( t ), t + "\n" + s );
   const story = s.slice( s.indexOf( "What happened" ) );
   assert.ok( story.indexOf( "One pattern found." ) < story.indexOf( "changed: latticeAmount" ), "the order of time" );
   assert.ok( !/undefined|\[object|NaN/.test( s.replace( /x is undefined/g, "" ) ), s );
   // a session of a thousand records: the first and the last ones
   const many = Array.from( { length: 1000 }, ( _, k ) => ( { t: k, e: "note", by: "user", text: "note " + k } ) );
   const long = R.MLRReportSummary( { script: "S", version: "1", at: "", words: "", records: many, others: [], files: [] } );
   assert.ok( long.includes( "note 0" ) && long.includes( "note 999" ) && !long.includes( "note 400" ) && long.length < 20000 );
} );

/*
 * A grey scene with a sky, a disc, grain, small stars and one saturated star.
 */
function Scene( W, H, seed )
{
   let s = seed;
   const U = () => ((s = (Math.imul( s, 1664525 ) + 1013904223) >>> 0))/4294967296;
   const a = new Float32Array( W*H );
   for ( let y = 0, i = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x, ++i )
         a[i] = 0.01 + 0.002*x/W + ((Math.hypot( x - 500, y - 260 ) < 90) ? 0.0006 : 0) + 0.0008*(U() + U() + U() + U() - 2);
   const Star = ( cx, cy, peak, sigma ) =>
   {
      const r = Math.ceil( 6*sigma );
      for ( let y = Math.max( 0, cy - r ); y <= Math.min( H - 1, cy + r ); ++y )
         for ( let x = Math.max( 0, cx - r ); x <= Math.min( W - 1, cx + r ); ++x )
            a[y*W + x] = Math.min( 0.9, a[y*W + x] + peak*Math.exp( -((x - cx)**2 + (y - cy)**2)/(2*sigma*sigma) ) );
   };
   for ( let k = 0; k < 150; ++k )
      Star( Math.floor( U()*W ), Math.floor( U()*H ), 0.004 + 0.2*U()**4, 1.6 );
   Star( 300, 210, 8, 5 );
   return a;
}

function Copy( channels, W, H )
{
   const cell = R.MLRReportCell( W, H, channels.length, 24e6 );
   const b = new M.MLRMapBuilder( W, H, channels.length, cell );
   channels.forEach( ( a, c ) => b.addStrip( c, a, 0, H ) );
   const planes = [].concat( ...channels.map( ( a, c ) => [ b.mean[c], b.quantile[c], b.sigma[c] ].map( R.MLRReportCode ) ) );
   const pieces = R.MLRReportPiecePlaces( b.mean, b.width, b.height, cell, W, H );
   for ( const p of pieces )
      p.data = channels.map( a =>
      {
         const d = new Float32Array( p.size*p.size );
         for ( let y = 0; y < p.size; ++y )
            d.set( a.subarray( (p.y + y)*W + p.x, (p.y + y)*W + p.x + p.size ), y*p.size );
         return d;
      } );
   const head = { width: W, height: H, channels: channels.length, keywords: [ { name: "FILTER", value: "'Ha'" }, { name: "XPIXSZ", value: "3.76" } ], properties: [], history: [ "ImageIntegration" ] };
   return { bytes: R.MLRReportCopy( head, cell, planes, pieces, channels.map( a => a.reduce( ( p, q ) => Math.max( p, q ), 0 ) ) ), pieces, cell };
}

Test( "D451 (R88): the image made again of its copy has the maps of the image (means, 25th percentiles, scatter within a few hundredths of the grain), the bright stars pixel by pixel, the same saturated stars and no brighter pixel", () =>
{
   const W = 1003, H = 701;
   const a = Scene( W, H, 5 );
   const c = Copy( [ a ], W, H );
   assert.equal( c.cell, 8 );
   const copy = Read.ReadCopy( Buffer.from( c.bytes ) );
   assert.deepEqual( [ copy.width, copy.height, copy.channels, copy.keywords.length, copy.history[0] ], [ W, H, 1, 2, "ImageIntegration" ] );
   const back = Read.MakeImage( copy )[0];
   const p = M.MLRBuildMaps( [ a ], W, H, 8 ), q = M.MLRBuildMaps( [ back ], W, H, 8 );
   const grain = Float32Array.from( p.sigma[0] ).sort()[p.sigma[0].length >> 1];
   for ( const [ name, most ] of [ [ "mean", 0.05 ], [ "suppressed", 0.05 ], [ "sigma", 0.05 ] ] )
   {
      const d = Float32Array.from( p[name][0], ( v, i ) => Math.abs( v - q[name][0][i] )/grain ).sort();
      assert.ok( d[Math.floor( 0.98*d.length )] < most, name + ": 98 % within " + d[Math.floor( 0.98*d.length )] );
   }
   for ( const e of c.pieces )
      for ( let y = e.y; y < e.y + e.size; y += 7 )
         for ( let x = e.x; x < e.x + e.size; x += 5 )
            assert.equal( back[y*W + x], a[y*W + x] );
   assert.ok( c.pieces[0].size === 384 && Math.abs( c.pieces[0].x + 192 - 300 ) < 12, JSON.stringify( Plain( c.pieces[0] ) ) );
   let bright = 0, most = 0;
   for ( let i = 0; i < a.length; ++i )
   {
      bright += (back[i] >= 0.882) - (a[i] >= 0.882);
      most = Math.max( most, back[i] );
   }
   assert.ok( bright === 0 && most === a.reduce( ( u, v ) => Math.max( u, v ), 0 ), bright + " saturated pixels more, most " + most );
} );

Test( "D451: a colour image's copy keeps its channels apart; a very large image gets larger cells and stays under the limit; a flat plane and one with no number do no harm", () =>
{
   const W = 640, H = 480;
   const all = [ 1, 2, 3 ].map( k => Scene( W, H, k ) );
   const back = Read.MakeImage( Read.ReadCopy( Buffer.from( Copy( all, W, H ).bytes ) ) );
   assert.equal( back.length, 3 );
   for ( let c = 0; c < 3; ++c )
   {
      const p = M.MLRBuildMaps( [ all[c] ], W, H, 8 ).mean[0], q = M.MLRBuildMaps( [ back[c] ], W, H, 8 ).mean[0];
      p.forEach( ( v, i ) => assert.ok( Math.abs( v - q[i] ) < 0.05*v + 1e-4, c + " cell " + i % 80 + "," + Math.floor( i/80 ) + ": " + v + " " + q[i] ) );
   }
   assert.equal( R.MLRReportCell( 9576, 6388, 3, 24e6 ), 8 );
   assert.equal( R.MLRReportCell( 14208, 10656, 1, 24e6 ), 8 );
   const large = R.MLRReportCell( 14208, 10656, 3, 24e6 );
   assert.ok( large === 16 && R.MLRReportCopyBytes( 14208, 10656, 3, large ) < 24e6 );
   const flat = R.MLRReportCode( new Float32Array( 10 ).fill( 0.25 ) );
   assert.ok( flat.lo === 0.25 && flat.top === 0 && flat.codes.every( v => v === 0 ) );
   assert.ok( R.MLRReportCode( Float32Array.of( NaN, 1, 2 ) ).codes.length === 3 );
} );

Test( "D448: the zip is one that other programs read: its files come back byte for byte, with their names and time; the reader takes known names only, and writes nowhere else", () =>
{
   const files = [ { name: "summary.txt", bytes: R.MLRReportBytes( "caf\u00e9 \u2192 \ud83d\ude00\n" ) }, { name: "log-this-session.jsonl", bytes: R.MLRReportBytes( R.MLRReportLogText( LOG ) ) },
                   { name: "empty.txt", bytes: new Uint8Array( 0 ) } ];
   const zip = Buffer.from( R.MLRReportZip( files, { year: 2026, month: 12, day: 30, hours: 11, minutes: 5, seconds: 20 } ) );
   assert.equal( R.MLRReportCRC32( R.MLRReportBytes( "123456789" ) ), 0xCBF43926 );
   const got = Read.ReadZip( zip );
   assert.deepEqual( got.map( f => f.name ), files.map( f => f.name ) );
   got.forEach( ( f, k ) => assert.ok( f.bytes.equals( Buffer.from( files[k].bytes ) ), f.name ) );
   assert.equal( got[0].bytes.toString( "utf8" ), "caf\u00e9 \u2192 \ud83d\ude00\n" );
   const folder = fs.mkdtempSync( path.join( os.tmpdir(), "mlr-report-test-" ) );
   try
   {
      const bad = Buffer.from( R.MLRReportZip( files.concat( [ { name: "../../evil.js", bytes: R.MLRReportBytes( "x" ) }, { name: "C:/evil.txt", bytes: R.MLRReportBytes( "x" ) } ] ),
                                                { year: 2026, month: 12, day: 30, hours: 0, minutes: 0, seconds: 0 } ) );
      const file = path.join( folder, "r.zip" );
      fs.writeFileSync( file, bad );
      const r = Read.ReadReport( file, path.join( folder, "out" ) );
      assert.deepEqual( r.written.map( f => path.basename( f ) ).sort(), [ "log-this-session.jsonl", "summary.txt" ] );
      assert.deepEqual( r.left.sort(), [ "../../evil.js", "C:/evil.txt", "empty.txt" ] );
      assert.deepEqual( fs.readdirSync( path.join( folder, "out" ) ).sort(), [ "log-this-session.jsonl", "summary.txt" ] );
      assert.throws( () => Read.ReadReport( file, path.join( folder, "out" ) ), /is there already/ );
      assert.throws( () => Read.ReadZip( bad.subarray( 0, bad.length - 40 ) ), /not a report/ );
   }
   finally
   {
      fs.rmSync( folder, { recursive: true } );
   }
} );
