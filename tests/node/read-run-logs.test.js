// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// read-run-logs.test.js - Released 2026-12-04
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
 * tools/read-run-logs.js (milestone M11q; design 7.34, D224; 9.1's
 * readRunLogs): three small logs written here, their records made by
 * core/MLRRunRecord.js from hand-made state and the adjusts by
 * core/MLRAdjust.js, so that the reader reads the format the script
 * writes. Paths in them are made up.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { execFileSync } = require( "node:child_process" );
const { ROOT, assert, Test, WriteTree, RemoveTree } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );
const Reader = require( "../../tools/read-run-logs.js" );

const R = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRunRecord.js" ) ).context;

/*
 * A log being written: Add( t, record ) appends a line; Adjust( next, t,
 * record ) sets the record's set from the adjust before to next.
 */
function NewLog( imageId )
{
   const log = { lines: [], adjust: R.MLRNewAdjust( {} ) };
   log.Add = ( t, record ) =>
   {
      log.lines.push( R.MLRRunRecordLine( Object.assign( { t }, record ) ) );
      return record;
   };
   log.Set = ( t, next, record ) =>
   {
      const set = R.MLRRunRecordDiff( R.MLRAdjustToJSON( log.adjust ), R.MLRAdjustToJSON( next ) );
      log.adjust = next;
      return log.Add( t, Object.assign( record, { set } ) );
   };
   log.Change = ( t, next, n ) =>
   {
      const pending = { text: R.MLRAdjustToJSON( next ), n: n || 1, t0: t - 1, t1: t, via: null };
      const c = R.MLRRunRecordChange( pending, R.MLRAdjustToJSON( log.adjust ) );
      log.adjust = next;
      return log.Add( t, c );
   };
   log.Add( 0, R.MLRRunRecordStart( {
      version: "0.0.1+abc1234", pi: "1.9.6", platform: "MSWINDOWS", kind: "dialog", at: "2026-12-04T10:00:00Z", utcOffsetMin: 0,
      image: { id: imageId, file: "X:/made/up/" + imageId + ".xisf", width: 2000, height: 1500, channels: 1 },
      keywords: [ { name: "FILTER", value: "'SII'" }, { name: "XPIXSZ", value: 3.76 } ] } ) );
   log.Add( 14.2, R.MLRRunRecordDetect( { how: "first", ok: true, seconds: 14.1, planOptions: {},
                                          plan: { ready: true, warnings: [], summary: { filter: { name: "SII" }, factor: 4 } },
                                          found: { sources: [ { id: "S1", x: 1000, y: 700, method: "star" } ],
                                                   lattices: [ { id: "L1", source: "S1", accepted: true, used: true, z: 14.5, K: 1850,
                                                                 discRadius: 120 } ],
                                                   ghosts: [], noSource: [], warnings: [] } } ) );
   return log;
}

function Row( key, verdict, suggestion )
{
   return { sourceId: "S1", key, kind: "disc", label: "S1 (" + key + ")", verdict, stale: false,
            scores: { left: 20.5, level: 2.3, body: 10, edge: 12, vane: 3, contrast: 0.2 }, suggestion, marks: {},
            vaneMeasured: (key === "1,1") ? { value: 0.71, error: 0.08, why: "measured", suggested: null } : undefined };
}

/*
 * The three logs: A, applied (two suggestions kept, one changed by 0.15,
 * one cleared, a value by hand where Analyse declined, the pattern amount
 * in two change records 4 s apart); B, closed without Apply; C, cut short
 * with a broken last line.
 */
function Logs()
{
   const A = NewLog( "master_SII" );
   const rows = [ Row( "1,0", "suggested", { amount: 1.2 } ), Row( "-1,0", "suggested", { amount: 0.9 } ),
                  Row( "0,1", "suggested", { amount: 1.1 } ), Row( "0,-1", "suggested", { amount: 1.3 } ),
                  Row( "1,1", "sky?", null ) ].map( r =>
   {
      if ( r.vaneMeasured === undefined )
         delete r.vaneMeasured;
      return r;
   } );
   const analysis = { adjustKey: R.MLRAdjustToJSON( R.MLRAdjustWithoutFloor( A.adjust ) ), summary: [ "5 reflections: 4 suggested, 1 sky?." ],
                      rows };
   const applied = R.MLRApplySuggestions( A.adjust, analysis );
   A.Set( 30.5, applied.adjust, R.MLRRunRecordAnalysis( { analysis, seconds: 2.4, applied } ) );
   A.Change( 100, R.MLRNewAdjust( Object.assign( JSON.parse( R.MLRAdjustToJSON( A.adjust ) ), { latticeAmount: 0.9 } ) ), 5 );
   A.Change( 104, R.MLRNewAdjust( Object.assign( JSON.parse( R.MLRAdjustToJSON( A.adjust ) ), { latticeAmount: 0.8 } ) ), 3 );
   A.Change( 120, R.MLRAdjustSetReflection( A.adjust, "S1", "0,1", { amount: 1.25 }, "hand" ), 4 );
   const f = JSON.parse( R.MLRAdjustToJSON( A.adjust ) );
   delete f.reflections.S1["0,-1"];
   A.Set( 130, R.MLRNewAdjust( f ), R.MLRRunRecordAction( { name: "resetOne", info: { reflection: "S1 (0,-1)" } } ) );
   A.Change( 150, R.MLRAdjustSetReflection( A.adjust, "S1", "1,1", { amount: 0.6 }, "hand" ), 2 );
   A.Add( 160, R.MLRRunRecordApply( { result: { ok: true, windows: { corrected: "master_SII" }, removal: { changed: 120000 } },
                                       mode: "replace", seconds: 3.2 } ) );
   A.Add( 163.5, R.MLRRunRecordEnd( { outcome: "applied", seconds: 163.5, adjust: A.adjust, analysisCurrent: false,
                                      display: { view: "After", preset: "Auto" },
                                      latency: [ { kind: "adjust", seconds: 0.12, draft: true }, { kind: "adjust", seconds: 0.2, draft: true } ],
                                      counts: { start: 1, detect: 1, analysis: 1, change: 4, action: 1, apply: 1, end: 1 } } ) );

   const B = NewLog( "master_Ha" );
   B.Change( 40, R.MLRNewAdjust( { discScale: 1.05 } ), 6 );
   B.Add( 55, R.MLRRunRecordEnd( { outcome: "closed", seconds: 55, adjust: B.adjust, counts: { start: 1, detect: 1, change: 1, end: 1 } } ) );

   const C = NewLog( "master_OIII" );
   C.Change( 20, R.MLRNewAdjust( { ghostAmount: 0.5 } ), 2 );
   C.lines.push( "{\"t\":31.2,\"e\":\"cha" );
   return {
      "mlr-20261204-100000-master_SII.jsonl": A.lines.join( "\n" ) + "\n",
      "mlr-20261204-110000-master_Ha.jsonl": B.lines.join( "\n" ) + "\n",
      "mlr-20261204-120000-master_OIII.jsonl": C.lines.join( "\n" ),
      "notes.txt": "not a log\n"
   };
}

Test( "readRunLogs: kept 2, changed 1 with its distance, cleared 1, by hand where declined 1 with the verdict; two change records 4 s apart count once; the cut log is no end, its broken line skipped; Brief under 6 KB names every changed value", () =>
{
   const dir = WriteTree( Logs() );
   try
   {
      const sessions = Reader.ReadLogs( [ dir ] );
      assert.deepEqual( sessions.map( s => s.name ), [ "mlr-20261204-100000-master_SII.jsonl", "mlr-20261204-110000-master_Ha.jsonl",
                                                       "mlr-20261204-120000-master_OIII.jsonl" ], "mlr-*.jsonl only, oldest first" );
      const sum = Reader.Summarise( sessions );
      const amount = sum.reflections.amount;
      assert.equal( amount.kept, 2 );
      assert.equal( amount.changed, 1 );
      assert.ok( Math.abs( amount.meanDistance - 0.15 ) < 1e-9, String( amount.meanDistance ) );
      assert.equal( amount.cleared, 1 );
      assert.equal( amount.handDeclined.length, 1 );
      assert.equal( amount.handDeclined[0].reflection, "S1 (1,1)" );
      assert.equal( amount.handDeclined[0].verdict, "sky?" );
      assert.deepEqual( amount.handDeclined[0].hand, { amount: 0.6 } );
      assert.equal( amount.handDeclined[0].measured.level, 2.3, "what Analyse had measured" );
      const la = sum.controls.latticeAmount;
      assert.equal( la.changes, 1, "two records 4 s apart count once" );
      assert.equal( la.away, 1 );
      assert.equal( la.mean, 0.8 );
      assert.equal( sum.controls.discScale.changes, 1 );
      assert.equal( sum.controls.ghostAmount.away, 1, "the cut log has no end: its adjust is replayed" );
      assert.equal( sum.controls.ghostAmount.changes, 1 );
      assert.equal( sum.noEnd, 1 );
      assert.equal( sum.unparsable, 1 );
      assert.deepEqual( sum.sessions.map( s => s.outcome ), [ "applied", "closed", "no end" ] );
      assert.equal( sum.sessions[0].filter, "SII" );
      assert.deepEqual( sum.buttons, { resetOne: 1 } );
      assert.equal( sum.times.analyse.count, 1 );
      assert.equal( sum.times.render["adjust draft"].count, 2 );
      // the replayed adjust of A agrees with its end record's (the values
      // at their defaults, never in a set, are absent from the replay)
      const replayed = Reader.Replay( Object.assign( {}, sessions[0], { end: null } ) ).final;
      for ( const k of Object.keys( replayed ) )
         assert.deepEqual( replayed[k], sessions[0].end.adjust[k], k );
      assert.ok( replayed.latticeAmount === 0.8 && replayed.reflections !== undefined );
      // the text forms
      const text = Reader.Format( sum );
      assert.ok( /Sessions: 3 \(1 with no end/.test( text ) && /amount: kept 2, changed 1 \(0\.15\), cleared 1/.test( text ), text );
      const brief = Reader.Brief( sessions[0] );
      assert.ok( Buffer.byteLength( brief ) < 6144, Buffer.byteLength( brief ) + " bytes" );
      for ( const r of sessions[0].records )
         for ( const [ p ] of (r.set || []) )
            assert.ok( brief.indexOf( p + ":" ) >= 0, "the brief names " + p );
      assert.ok( !/X:\/made\/up/.test( brief ), "the image's file by its name only" );
      assert.ok( /No end record/.test( Reader.Brief( sessions[2] ) ) );
      // --since and --version filter
      assert.equal( Reader.ReadLogs( [ dir ], { since: "2026-12-05" } ).length, 0 );
      assert.equal( Reader.ReadLogs( [ dir ], { version: "abc1234" } ).length, 3 );
      assert.equal( Reader.ReadLogs( [ dir ], { version: "zzz" } ).length, 0 );
      // the command line
      const tool = path.join( ROOT, "tools", "read-run-logs.js" );
      const out = execFileSync( process.execPath, [ tool, dir ], { encoding: "utf8" } );
      assert.ok( /^Sessions: 3/.test( out ), out );
      const one = execFileSync( process.execPath, [ tool, dir, "--brief", "mlr-20261204-100000-master_SII.jsonl" ], { encoding: "utf8" } );
      assert.equal( one.trim(), brief.trim() );
      const json = JSON.parse( execFileSync( process.execPath, [ tool, dir, "--json" ], { encoding: "utf8" } ) );
      assert.equal( json.reflections.amount.kept, 2 );
      assert.ok( fs.existsSync( path.join( dir, "notes.txt" ) ) );
   }
   finally
   {
      RemoveTree( dir );
   }
} );

Test( "readRunLogs (D330): the fit records by telescope, the last Apply of a session alone; --fit-records writes those lines and nothing else of a log; Brief tells what was fitted and set", () =>
{
   const Fit = ( focalRatio, amount ) => ( { e: "fitRecord", format: 1, version: "1.0.0+abc1234",
      optics: { focalRatio, focalMm: 1000*focalRatio, pitchUm: 3.76, obstruction: "auto", filter: "Ha" }, frame: [ 2000, 1500, 1 ],
      patterns: [ { source: "S1", z: 14.2, R: 120, hole: 0.4, stack: { hole: [ 0.43, 0.03, 0, 0 ], outer: [ 1.02, 0.02 ] },
                    reflections: [ { o: "1,0", at: [ 2.7, 0 ], fit: [ 1, 2 ], drawn: true, error: 0.09, set: { amount, by: { amount: "hand" } } },
                                   { o: "0,1", at: [ 0, 2.7 ], fit: [ 1, 2 ], drawn: false, error: 0.2, set: { slope: 0.1, by: { slope: "suggested" } } },
                                   { o: "2,0", at: [ 5.5, 0 ] } ] } ],
      around: [ { source: "S1", R: 333, at: [ 0, 0 ], light: [ 2e-5 ], fit: { fringe: 0 }, error: 0.04, drawn: true } ] } );
   const A = NewLog( "secret_target" );
   A.Add( 100, Fit( 6.8, 0.7 ) );
   A.Add( 200, Fit( 6.8, 1.3 ) );
   A.Add( 210, Object.assign( Fit( 6.8, 9.9 ), { of: "report" } ) );
   const B = NewLog( "secret_other" );
   B.Add( 90, Fit( 8, 1.1 ) );
   const dir = WriteTree( { "mlr-20261226-100000-secret_target.jsonl": A.lines.join( "\n" ) + "\n", "mlr-20261226-110000-secret_other.jsonl": B.lines.join( "\n" ) + "\n",
                            "mlr-20261226-120000-secret_none.jsonl": NewLog( "secret_none" ).lines.join( "\n" ) + "\n" } );
   try
   {
      const sessions = Reader.ReadLogs( [ dir ] );
      const list = Reader.FitRecords( sessions );
      assert.deepEqual( list.map( r => r.patterns[0].reflections[0].set.amount ), [ 1.3, 1.1 ], "the last Apply of each session, not a report's" );
      const sum = Reader.Summarise( sessions );
      assert.equal( sum.fits.length, 2 );
      const t = sum.fits[0];
      assert.deepEqual( [ t.focalRatio, t.records, t.reflections, t.fitted, t.error, t.handAmount ], [ 6.8, 1, 4, 2, 0.09, 1.3 ] );
      assert.deepEqual( t.hand, { amount: 1 }, "a suggested value is not one by hand" );
      assert.ok( Math.abs( t.hole - 0.43/1.02 ) < 1e-9 );
      assert.ok( /Fits by telescope[^]*f\/6\.8, 6800 mm, 3\.76 um: 1 /.test( Reader.Format( sum ) ), Reader.Format( sum ) );
      assert.ok( /Fit of S1: z 14\.2[^]*\(1,0\) \+-0\.09 [^]*\(0,1\) not drawn so[^]*Around the star: \(0,0\) 333 px/.test( Reader.Brief( sessions[0] ) ), Reader.Brief( sessions[0] ) );
      const tool = path.join( ROOT, "tools", "read-run-logs.js" );
      const file = path.join( dir, "fits.txt" );
      execFileSync( process.execPath, [ tool, dir, "--fit-records", file ], { encoding: "utf8" } );
      const text = fs.readFileSync( file, "utf8" );
      assert.deepEqual( text.trim().split( "\n" ).map( q => JSON.parse( q ) ), list );
      assert.ok( !/secret|made\/up|"t":|SII/.test( text ), text );
      assert.equal( execFileSync( process.execPath, [ tool, dir, "--fit-records", "-" ], { encoding: "utf8" } ), text );
   }
   finally
   {
      RemoveTree( dir );
   }
} );

// ----------------------------------------------------------------------------
// EOF read-run-logs.test.js - Released 2026-12-04
// ----------------------------------------------------------------------------
