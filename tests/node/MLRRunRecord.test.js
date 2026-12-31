// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRRunRecord.test.js - Released 2026-12-04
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
 * The run log's records (milestone M11q, design 7.34 and 9.1's revision 8.23
 * table): runLogDiff, runLogFold, runLogLine, runLogStart, runLogDetect,
 * runLogAnalysis, runLogEnd, runLogName, runLogPrune. Quick where the
 * records are made from small hand-made plans, results and analyses; the
 * halves that read a fitted scene are slow. Paths in fixtures are made up.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const LIB = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRunRecord.js" ) );
const R = LIB.context;

function Define( name )
{
   return Number( (LIB.defines instanceof Map) ? LIB.defines.get( name ) : LIB.defines[name] );
}

/*
 * A plain copy (objects made in the vm context compared with this realm's).
 */
function Plain( v )
{
   return JSON.parse( JSON.stringify( v ) );
}

/*
 * Applies a difference ([ [ path, from, to ] ]) to a parsed adjust: a
 * numeric step under an array or a missing list makes an array; to null
 * deletes the leaf, and a container left empty by it goes too.
 */
function ApplyDiff( base, set )
{
   const out = Plain( base );
   for ( const [ p, , to ] of set )
   {
      const keys = p.split( "/" );
      const chain = [ out ];
      let o = out;
      for ( let i = 0; i < keys.length - 1; ++i )
      {
         const k = keys[i];
         if ( o[k] === undefined || o[k] === null )
         {
            if ( to === null )
               break;
            o[k] = /^[0-9]+$/.test( keys[i + 1] ) ? [] : {};
         }
         o = o[k];
         chain.push( o );
      }
      if ( chain.length !== keys.length )
         continue;
      const last = keys[keys.length - 1];
      if ( to !== null )
      {
         o[last] = Plain( to );
         continue;
      }
      if ( Array.isArray( o ) )
         o.splice( Number( last ), 1 );
      else
         delete o[last];
      for ( let i = chain.length - 1; i > 0; --i )
      {
         const c = chain[i];
         const empty = Array.isArray( c ) ? c.length === 0 : Object.keys( c ).length === 0;
         if ( !empty )
            break;
         const parent = chain[i - 1];
         if ( Array.isArray( parent ) )
            parent.splice( Number( keys[i - 1] ), 1 );
         else
            delete parent[keys[i - 1]];
      }
   }
   return out;
}

function Text( fields )
{
   return R.MLRAdjustToJSON( R.MLRNewAdjust( fields ) );
}

const MARK = { marks: [ [ 1200, 800, 1 ], [ 1500, 820, 1 ] ], star: [ 1350, 600 ], starBy: "click" };

// ----------------------------------------------------------------------------
// runLogDiff, runLogFold, runLogLine
// ----------------------------------------------------------------------------

Test( "runLogDiff: [ path, from, to ] per value, null for an absent key, arrays whole, lists of objects by index; equal adjusts give []; applied, the first gives the second", () =>
{
   const base = { latticeAmount: 0.8, reflections: { S1: { "-1,0": { soft: 0.052, by: { edges: "suggested" } } } },
                  nudges: { S1: { all: [ 1, 0 ] } } };
   const pairs = [
      [ base, Object.assign( {}, base, { latticeAmount: 0.6 } ), [ [ "latticeAmount", 0.8, 0.6 ] ] ],
      [ base, Object.assign( {}, base, { reflections: { S1: { "-1,0": base.reflections.S1["-1,0"], "1,0": { amount: 1.3 } } } } ),
        [ [ "reflections/S1/1,0/amount", null, 1.3 ] ] ],
      [ base, Object.assign( {}, base, { nudges: { S1: { all: [ 1, -2.5 ] } } } ), [ [ "nudges/S1/all", [ 1, 0 ], [ 1, -2.5 ] ] ] ],
      // a suggested value cleared (Clear suggested)
      [ base, Object.assign( {}, base, { reflections: {} } ),
        [ [ "reflections/S1/-1,0/soft", 0.052, null ], [ "reflections/S1/-1,0/by/edges", "suggested", null ] ] ],
      [ base, Object.assign( {}, base, { marked: [ MARK ] } ), null ],
      [ Object.assign( {}, base, { marked: [ MARK ] } ), Object.assign( {}, base, { marked: [ MARK, Object.assign( {}, MARK, { star: null } ) ] } ),
        null ],
      [ base, Object.assign( {}, base, { floor: { area: [ 100, 200, 400, 500 ] } } ), null ],
      [ base, base, [] ]
   ];
   for ( const [ a, b, expected ] of pairs )
   {
      const ta = Text( a );
      const tb = Text( b );
      const set = Plain( R.MLRRunRecordDiff( ta, tb ) );
      if ( expected !== null )
         assert.deepEqual( set, expected, JSON.stringify( b ) );
      for ( const [ p, from, to ] of set )
         assert.ok( typeof p === "string" && p.length > 0 && from !== undefined && to !== undefined, JSON.stringify( set ) );
      assert.equal( Text( ApplyDiff( JSON.parse( ta ), set ) ), tb, "applied: " + JSON.stringify( set ) );
   }
   // a mark added: by index, the list of marks whole
   const marked = Plain( R.MLRRunRecordDiff( Text( base ), Text( Object.assign( {}, base, { marked: [ MARK ] } ) ) ) );
   assert.ok( marked.some( q => q[0] === "marked/0/marks" && JSON.stringify( q[2] ) === JSON.stringify( MARK.marks ) ), JSON.stringify( marked ) );
   // the floor's area drawn: an array written whole
   const floor = Plain( R.MLRRunRecordDiff( Text( base ), Text( Object.assign( {}, base, { floor: { area: [ 100, 200, 400, 500 ] } } ) ) ) );
   assert.ok( floor.some( q => q[0] === "floor/area" && q[1] === null && JSON.stringify( q[2] ) === "[100,200,400,500]" ), JSON.stringify( floor ) );
} );

Test( "runLogFold: twelve states of one slider in 3 s are one change (n 12, dur 3, the last value); back where it began writes nothing; two values in one set; via is the last given", () =>
{
   const written = Text( {} );
   let p = null;
   for ( let k = 1; k <= 12; ++k )
      p = R.MLRRunRecordFold( p, written, Text( { latticeAmount: (100 - 5*k)/100 } ), 3*(k - 1)/11, null );
   const c = Plain( R.MLRRunRecordChange( p, written ) );
   assert.equal( c.n, 12 );
   assert.equal( c.dur, 3 );
   assert.deepEqual( c.set, [ [ "latticeAmount", 1, 0.4 ] ] );
   // the same state again leaves the pending change as it is
   assert.equal( R.MLRRunRecordFold( p, written, p.text, 4, null ), p );
   // ending where it began
   let q = R.MLRRunRecordFold( null, written, Text( { latticeAmount: 0.7 } ), 0, null );
   q = R.MLRRunRecordFold( q, written, written, 1, null );
   assert.equal( q.n, 2 );
   assert.equal( R.MLRRunRecordChange( q, written ), null, "a value put back writes nothing" );
   // two values in one fold
   let two = R.MLRRunRecordFold( null, written, Text( { latticeAmount: 0.7 } ), 0, null );
   two = R.MLRRunRecordFold( two, written, Text( { latticeAmount: 0.7, discScale: 1.1 } ), 1, null );
   assert.deepEqual( Plain( R.MLRRunRecordChange( two, written ).set ), [ [ "latticeAmount", 1, 0.7 ], [ "discScale", 1, 1.1 ] ] );
   // "keys", then nothing: keys
   let k = R.MLRRunRecordFold( null, written, Text( { nudges: { S1: { all: [ 1, 0 ] } } } ), 0, "keys" );
   k = R.MLRRunRecordFold( k, written, Text( { nudges: { S1: { all: [ 2, 0 ] } } } ), 0.2, null );
   assert.equal( R.MLRRunRecordChange( k, written ).via, "keys" );
   assert.equal( R.MLRRunRecordChange( null, written ), null );
} );

Test( "runLogLine: one ASCII line; six significant figures; NaN and Infinity as null; null and empty fields left out; JSON.parse returns the rounded record; an adjust verbatim", () =>
{
   const record = { t: 12.3, e: "note", a: 0.123456789, big: 123456.789, n: 9576, nan: NaN, inf: Infinity, list: [ 1.000000001, NaN, null ],
                    none: null, empty: "", arr: [], obj: {}, nested: { x: null, y: 2.5 }, text: "H\u03b1 line\nnext",
                    file: "D:/Bilder/M42 \u00e9t\u00e9/master_SII.xisf", typed: new Float64Array( [ 0.1, 0.25 ] ),
                    adjust: { nudges: {}, ghostEdges: {}, latticeAmount: 0.123456789 } };
   const line = R.MLRRunRecordLine( record );
   assert.ok( !/\n|\r/.test( line ), "one line" );
   for ( let i = 0; i < line.length; ++i )
      assert.ok( line.charCodeAt( i ) < 128, "ASCII at " + i );
   const back = JSON.parse( line );
   assert.equal( back.a, 0.123457 );
   assert.equal( back.big, 123457 );
   assert.equal( back.n, 9576 );
   assert.ok( !("nan" in back) && !("inf" in back), "not finite: null, so left out of an object" );
   assert.deepEqual( back.list, [ 1, null, null ] );
   for ( const k of [ "none", "empty", "arr", "obj" ] )
      assert.ok( !(k in back), k + " left out" );
   assert.deepEqual( back.nested, { y: 2.5 } );
   assert.equal( back.text, "H\u03b1 line\nnext" );
   assert.equal( back.file, "D:/Bilder/M42 \u00e9t\u00e9/master_SII.xisf" );
   assert.deepEqual( back.typed, [ 0.1, 0.25 ] );
   assert.deepEqual( back.adjust, { nudges: {}, ghostEdges: {}, latticeAmount: 0.123456789 }, "an adjust as it is" );
   assert.deepEqual( Object.keys( back ).slice( 0, 2 ), [ "t", "e" ] );
} );

// ----------------------------------------------------------------------------
// start
// ----------------------------------------------------------------------------

function StartInput( extra )
{
   return Object.assign( {
      version: "1.0.1", build: "68270e5", pi: "1.9.6", platform: "MSWINDOWS", kind: "dialog", at: "2026-12-05T05:39:05Z", utcOffsetMin: -480,
      image: { id: "master_SII", file: "D:/images/M42/master_SII.xisf", width: 9576, height: 6388, channels: 1 },
      keywords: [ { name: "FILTER", value: "'SII     '" }, { name: "XPIXSZ", value: "7.52" }, { name: "XBINNING", value: 2 },
                  { name: "FOCALLEN", value: "4950" }, { name: "OBJECT", value: "'M42'" }, { name: "SITELAT", value: "'-31 16 24'" },
                  { name: "SITELONG", value: "'-70 46 0'" }, { name: "OBSERVER", value: "'A. Person'" }, { name: "DATE-OBS", value: "'2026-01-01'" } ],
      properties: [ { id: "Instrument:Telescope:Aperture", value: 0.508 }, { id: "Observation:Location:Latitude", value: -31.27 } ]
   }, extra || {} );
}

Test( "runLogStart: the plain version, the build of a published copy, dev without one (D331); controls, reflection and floor equal MLRAdjust's tables; no header value outside the list, though SITELAT and OBSERVER are given", () =>
{
   const s = JSON.parse( R.MLRRunRecordLine( R.MLRRunRecordStart( StartInput() ) ) );
   assert.equal( s.e, "start" );
   assert.equal( s.format, 1 );
   assert.ok( /run log/.test( s.about ) );
   assert.equal( s.version, "1.0.1" );
   assert.equal( s.build, "68270e5" );
   assert.ok( !("dev" in s), "a published copy is not dev" );
   const dev = Plain( R.MLRRunRecordStart( StartInput( { build: "" } ) ) );
   assert.equal( dev.dev, true );
   assert.ok( !("build" in dev) );
   assert.deepEqual( s.controls, Plain( R.MLR_ADJUST_RANGES ) );
   assert.deepEqual( s.reflection, Plain( R.MLR_REFLECTION_FIELDS ) );
   assert.deepEqual( s.floor, Plain( R.MLR_ADJUST_FLOOR_FIELDS ) );
   assert.deepEqual( s.header, { FILTER: "SII", XPIXSZ: 7.52, XBINNING: 2, FOCALLEN: 4950, OBJECT: "M42",
                                 "Instrument:Telescope:Aperture": 0.508 } );
   const allowed = R.MLR_RUNLOG_HEADER_KEYWORDS.concat( R.MLR_RUNLOG_HEADER_PROPERTIES );
   for ( const k of Object.keys( s.header ) )
      assert.ok( allowed.indexOf( k ) >= 0, k );
   // D449: the other keywords by name alone
   const line = R.MLRRunRecordLine( Object.assign( R.MLRRunRecordStart( StartInput() ), { headerNames: null } ) );
   assert.ok( !/SITELAT|SITELONG|OBSERVER|Person|Latitude|DATE-OBS|-31|-70 46|2026-01/.test( line ), line );
   assert.deepEqual( s.headerNames, [ "FILTER", "XPIXSZ", "XBINNING", "FOCALLEN", "OBJECT", "SITELAT", "SITELONG", "OBSERVER", "DATE-OBS" ] );
   assert.deepEqual( s.image, { id: "master_SII", file: "D:/images/M42/master_SII.xisf", width: 9576, height: 6388, channels: 1 } );
   // an image never saved, a preview's rectangle
   const p = JSON.parse( R.MLRRunRecordLine( R.MLRRunRecordStart( StartInput( {
      image: { id: "Image12", file: "", width: 800, height: 600, channels: 3, preview: [ 10, 20, 310, 220 ] } } ) ) ) );
   assert.ok( !("file" in p.image) );
   assert.deepEqual( p.image.preview, [ 10, 20, 310, 220 ] );
   // the adjust only when the session starts from one that is not the default
   assert.ok( !("adjust" in s) );
   assert.ok( !("adjust" in Plain( R.MLRRunRecordStart( StartInput( { adjust: {} } ) ) ) ) );
   assert.deepEqual( Plain( R.MLRRunRecordStart( StartInput( { adjust: { latticeAmount: 0.8 } } ) ) ).adjust,
                     JSON.parse( Text( { latticeAmount: 0.8 } ) ) );
} );

Test( "runLogStart (D449, D450): the computer, the star removal tools, the history and the few numbers of the pixels; of another script its name and no tables of controls", () =>
{
   const given = { tool: "MLR Compare", computer: { system: "Windows 11", threads: 32 }, tools: [ "StarNet2" ], history: [ "ImageIntegration" ],
                   pixels: [ { median: 0.01, max: 1 } ], kind: "compare" };
   const s = JSON.parse( R.MLRRunRecordLine( R.MLRRunRecordStart( StartInput( given ) ) ) );
   for ( const key of Object.keys( given ) )
      assert.deepEqual( s[key], given[key], key );
   assert.ok( !("controls" in s) && !("reflection" in s) && !("floor" in s) );
} );

Test( "D449: an error's record says what and where: the functions of its stack with their lines, without a folder; a text has none; a step, what the window said, a state", () =>
{
   const error = new Error( "no such thing: D:/Images of mine/M42/a b.xisf" );
   error.stack = "Error: no such thing\n    at MLRTest.work (C:/Users/someone/src/ui/MLRDialog.js:120:7)\n    at MLRDialog.js:9:1\n    at Object.fn (file:///C:/a/b.js:3:4)";
   const r = Plain( R.MLRRunRecordError( error, "MLRDialog.applyButton.onClick" ) );
   assert.deepEqual( r, { e: "error", where: "MLRDialog.applyButton.onClick", error: "Error: no such thing: a b.xisf", trace: [ "MLRTest.work 120:7", "(top) 9:1", "Object.fn 3:4" ] } );
   assert.deepEqual( Plain( R.MLRRunRecordError( "a text", "x" ) ), { e: "error", where: "x", error: "a text" } );
   assert.deepEqual( Plain( R.MLRRunRecordAction( { name: "fitEdges", error } ) ).trace, r.trace );
   assert.equal( JSON.parse( R.MLRRunRecordLine( R.MLRRunRecordStep( "Detecting", "step 2 of 9" ) ) ).step, "step 2 of 9" );
   assert.equal( R.MLRRunRecordSaid( "Read \\\\nas\\my images\\x.log; see https://a.b/c/d", "reflections" ).text, "Read x.log; see https://a.b/c/d" );
   assert.equal( R.MLRRunRecordNoFolders( "Read /home/me/my logs/y.log" ), "Read y.log" );
   // D313: how many other images, never their names; whole words only
   assert.equal( R.MLRRunRecordNoNames( "The nebula was worked out from M42_Red, M42_Red_2 and OIII; my_OIII and OIII2 stay. OIII: too near.", [ "M42_Red", "M42_Red_2", "OIII" ] ),
                 "The nebula was worked out from image 1, image 2 and image 3; my_OIII and OIII2 stay. image 3: too near." );
   assert.equal( R.MLRRunRecordNoNames( "Red, Red.", [ "Red" ] ), "image 1, image 1." );
   assert.equal( R.MLRRunRecordNoNames( "Found 1 source", [] ), "Found 1 source" );
   assert.ok( !("in" in JSON.parse( R.MLRRunRecordLine( R.MLRRunRecordSaid( "x", "status" ) ) )) );
   assert.deepEqual( Plain( R.MLRRunRecordState( { a: [ 1 ] } ) ), { e: "state", state: { a: [ 1 ] } } );
   const end = Plain( R.MLRRunRecordEnd( { outcome: "closed", state: { frames: [] }, counts: {} } ) );
   assert.ok( !("adjust" in end) && Array.isArray( end.state.frames ) );
} );

// ----------------------------------------------------------------------------
// detect: hand-made plan and result (quick)
// ----------------------------------------------------------------------------

function HandPlan()
{
   return {
      ready: true, warnings: [ "the telescope's central obstruction is not known" ],
      summary: { width: 2000, height: 1500, channelCount: 1, camera: null, train: "cdk20", focalRatio: 6.8, focalRatioFrom: "profile",
                 filter: { name: "Ha", id: "Ha", kind: "narrowband", lambdaNm: 656.28 }, pitchUm: 3.76, binning: 2, sImgUm: 7.52,
                 factor: 8, seeds: [ "saved cdk20 Ha K 1850" ], crop: null, vanes: [ 40, 129.5 ],
                 sources: { pixelSizeX: "keyword:XPIXSZ", filter: "keyword:FILTER", focalRatio: "profile" },
                 history: [ "ImageIntegration" ] }
   };
}

function HandResult()
{
   const L1 = { id: "L1", sourceId: "S1", surface: 1, accepted: true, acceptedBy: "firstPass", K: 1850.5, s: 0.1745, discRadius: 120.25,
                epsilon: 0.42, kappa: 0.01, edgeWidth: 2.5, z: 14.2, zFirstPass: 14.2, score: 210.5, nullScore: 12.1, maxOrder: 2,
                seed: "profile", patternCentre: { x: 1000.25, y: 750.5 }, copies: [ { dx: 12, dy: -3, weight: 0.4, sigma: 1 } ],
                vanes: { anglesDeg: [ 40.1, 129.6 ], width: 0.02, depth: 0.8, flank: 0.1, mode: "model", source: "profile" },
                perChannel: [ { channel: 0, accepted: true, amplitudes: new Float64Array( 3 ) } ], star: { x: 1000, y: 750 } };
   const L2 = { id: "L2", sourceId: "S2", accepted: false, forced: true, K: 900, s: 0.17, discRadius: 60, epsilon: 0, z: 3.2,
                patternCentre: { x: 300, y: 200 }, perChannel: [ { channel: 0, accepted: false } ], star: { x: 300, y: 200 } };
   const L3 = { id: "L3", sourceId: "S3", accepted: true, acceptedBy: "marked", marked: true, K: 1840, s: 0.175, discRadius: 118,
                epsilon: 0.4, z: 7, patternCentre: { x: 1600, y: 300 }, perChannel: [ { channel: 0, accepted: true } ], star: { x: 1600, y: 300 } };
   const L4 = { id: "L4", accepted: false, refused: "noSource", K: 1700, s: 0.17, discRadius: 110, epsilon: 0.4, z: 6.5,
                patternCentre: { x: 1800, y: 1300 }, perChannel: [ { channel: 0, accepted: false } ], star: { x: 1800, y: 1300 } };
   const ghost = { id: "G1", R0: 338.4, centre: { x: 1003, y: 748 }, epsilon: 0.42, edgeZ: 9.5, accepted: true, selected: true, forced: false,
                   surface: "filter", heightMm: 9.15, perChannel: [] };
   return {
      sources: [ { id: "S1", x: 1000, y: 750, sigma: 0.2, method: "star", inFrame: true, saturated: true, estimated: false, ghosts: [ ghost ],
                   lattices: [ L1 ] },
                 { id: "S2", x: 300, y: 200, sigma: 0.5, method: "star", inFrame: true, saturated: false, ghosts: [], lattices: [ L2 ] },
                 { id: "S3", x: 1600, y: 300, sigma: 2, method: "marks", inFrame: true, saturated: false, marked: true, ghosts: [],
                   lattices: [ L3 ] } ],
      lattices: [ L1, L2, L3 ], allLattices: [ L1, L2, L3, L4 ],
      noSource: [ { star: { x: 1800, y: 1300 }, K: 1700, discRadius: 110, z: 6.5, ratio: 41, confirmedBy: null } ],
      warnings: [ "a halo too bright to judge" ]
   };
}

/*
 * True when no string anywhere in v looks like a file path.
 */
function NoPath( v )
{
   return !/[A-Za-z]:[\\\/]|\/(Users|home|images)\//.test( JSON.stringify( v ) );
}

Test( "D339, D340: a detection's record holds what the search by edges saw at each star, and what became of the survey pictures; neither when there was none", () =>
{
   const plan = HandPlan();
   const result = Object.assign( {}, HandResult(), { located: { edgeSearch: [
      { star: { x: 10, y: 20 }, K: 7212, s: 0.126, discRadius: 440, centre: { x: 12, y: 18 }, ratio: 1.8, restRatio: 1.6, neighbour: 0.8, found: true,
        possible: true, stays: true, nullRatio: 2.5, accepted: true, z: 9 },
      { star: { x: 30, y: 40 }, found: false, possible: false, fitted: false, stays: false, accepted: false } ] } } );
   const d = JSON.parse( R.MLRRunRecordLine( R.MLRRunRecordDetect( { how: "first", ok: true, seconds: 3, plan, planOptions: { surveys: { tool: "" } },
                                                                     surveys: { state: "used", pictures: 4, left: 0.36, seconds: 31, note: "x" },
                                                                     found: R.MLRRunRecordFound( result, plan ) } ) ) );
   assert.equal( d.settings.surveys, true );
   assert.deepEqual( d.surveys, { state: "used", pictures: 4, left: 0.36, seconds: 31 } );
   assert.deepEqual( d.found.edgeSearch[0], { star: [ 10, 20 ], K: 7212, s: 0.126, discRadius: 440, centre: [ 12, 18 ], ratio: 1.8, restRatio: 1.6,
                                              neighbour: 0.8, found: true, stays: true, nullRatio: 2.5, accepted: true } );
   assert.deepEqual( d.found.edgeSearch[1], { star: [ 30, 40 ], found: false, stays: false, accepted: false } );
   const none = JSON.parse( R.MLRRunRecordLine( R.MLRRunRecordDetect( { how: "first", ok: true, plan, planOptions: {}, found: R.MLRRunRecordFound( HandResult(), plan ) } ) ) );
   assert.ok( !("surveys" in none) && !("surveys" in none.settings) && !("edgeSearch" in none.found) );
} );

Test( "runLogDetect: found names every source, lattice and ghost with design 7.34's fields; forced, marked and refused lattices are listed; failed and cancelled forms hold problems or cancelled and no found; no file path", () =>
{
   const plan = HandPlan();
   const result = HandResult();
   const found = R.MLRRunRecordFound( result, plan );
   const d = Plain( R.MLRRunRecordDetect( { how: "first", ok: true, seconds: 12.345, plan, timings: { plan: 0.1, pipeline: 11.2 },
                                            planOptions: { focalRatio: 6.8, obstruction: 0.42, trainId: "cdk20",
                                                           exclusion: { areas: [ [ 0, 0, 100, 100 ] ] }, nebulaRetry: false,
                                                           stacking: { source: "wbppLog", subs: 12, groups: [], perSub: [ { file: "D:/x.xisf" } ] } },
                                            found, kept: [ "S1 (1,0): kept" ] } ) );
   assert.equal( d.e, "detect" );
   assert.equal( d.how, "first" );
   assert.equal( d.ok, true );
   assert.deepEqual( d.found.sources.map( s => s.id ), [ "S1", "S2", "S3" ] );
   assert.deepEqual( d.found.lattices.map( L => L.id ), [ "L1", "L2", "L3", "L4" ] );
   const L1 = d.found.lattices[0];
   for ( const k of [ "id", "source", "surface", "accepted", "acceptedBy", "K", "s", "discRadius", "epsilon", "kappa", "edgeWidth", "z",
                      "zFirstPass", "score", "nullScore", "channelsAccepted", "seed", "maxOrder", "centre", "copies", "vanes" ] )
      assert.ok( k in L1, "lattice field " + k );
   assert.deepEqual( L1.centre, [ 1000.25, 750.5 ] );
   assert.deepEqual( L1.copies, [ [ 12, -3, 0.4 ] ] );
   assert.deepEqual( L1.vanes.anglesDeg, [ 40.1, 129.6 ] );
   assert.equal( L1.vanes.depth, 0.8 );
   assert.deepEqual( L1.channelsAccepted, [ 0 ] );
   assert.ok( d.found.lattices[1].forced === true && d.found.lattices[1].accepted === false, "the forced one" );
   assert.ok( d.found.lattices[2].marked === true, "the marked one" );
   assert.ok( d.found.lattices[3].accepted === false && d.found.lattices[3].refused === "noSource", "a refused lattice, accepted false" );
   const s1 = d.found.sources[0];
   for ( const k of [ "id", "x", "y", "sigma", "method", "inFrame", "saturated", "estimated" ] )
      assert.equal( s1[k], result.sources[0][k], "source field " + k );
   assert.deepEqual( d.found.ghosts, [ { id: "G1", source: "S1", R0: 338.4, centre: [ 1003, 748 ], epsilon: 0.42, edgeZ: 9.5,
                                         accepted: true, selected: true, forced: false, surface: "filter", heightMm: 9.15 } ] );
   assert.deepEqual( d.found.noSource, [ { star: [ 1800, 1300 ], K: 1700, discRadius: 110, z: 6.5, ratio: 41, state: "refused" } ] );
   assert.deepEqual( d.found.warnings, [ "the telescope's central obstruction is not known", "a halo too bright to judge" ] );
   assert.equal( d.settings.focalRatio, 6.8 );
   assert.equal( d.settings.focalRatioFrom, "profile" );
   assert.equal( d.settings.obstruction, 0.42 );
   assert.equal( d.settings.trainChosen, "cdk20" );
   assert.deepEqual( d.settings.exclude, { areas: [ [ 0, 0, 100, 100 ] ], auto: false } );
   assert.ok( d.settings.stacking.subs === 12 && !("perSub" in d.settings.stacking), "the stacking's numbers, no per-sub rows" );
   assert.deepEqual( d.plan.filter, { name: "Ha", id: "Ha", kind: "narrowband", lambdaNm: 656.28 } );
   assert.equal( d.plan.factor, 8 );
   assert.deepEqual( d.plan.from, plan.summary.sources );
   assert.ok( NoPath( d ), "no path: " + JSON.stringify( d ) );
   // the line holds no path either, and parses
   assert.ok( NoPath( JSON.parse( R.MLRRunRecordLine( R.MLRRunRecordDetect( { how: "again", ok: true, plan, found, seconds: 1 } ) ) ) ) );
   // a failed plan, a cancelled run
   const failed = Plain( R.MLRRunRecordDetect( { how: "again", ok: false, seconds: 0.4, problems: [ "the pixel size is not known" ],
                                                 plan: { ready: false, warnings: [], summary: {} }, planOptions: {} } ) );
   assert.deepEqual( failed.problems, [ "the pixel size is not known" ] );
   assert.ok( !("found" in failed) );
   const cancelled = Plain( R.MLRRunRecordDetect( { how: "first", ok: false, seconds: 3, cancelled: true, plan: null, planOptions: {} } ) );
   assert.equal( cancelled.cancelled, true );
   assert.ok( !("found" in cancelled) );
   assert.equal( cancelled.settings.obstruction, "auto" );
} );

Test( "runLogDetect (M11r): a replaced lattice's record carries its source; a lattice of no source has none (null left out), and the brief reads \"of S1 (replaced)\" and \"(no source; centre ...)\", never undefined", () =>
{
   const Reader = require( "../../tools/read-run-logs.js" );
   const plan = HandPlan();
   const result = HandResult();
   // a first fit of S1 that a later one replaced, and a candidate of no
   // source (as a located lattice not accepted is)
   const L0 = { id: "L1", sourceId: "S1", accepted: true, K: 1849, s: 0.1745, discRadius: 120, epsilon: 0.42, z: 12,
                patternCentre: { x: 1001, y: 751 }, perChannel: [ { channel: 0, accepted: true } ], star: { x: 1000, y: 750 } };
   const L5 = { id: "L1", accepted: false, K: 6844.63, s: 0.14, discRadius: 430.48, epsilon: 0.45, z: 1.78,
                patternCentre: { x: 1179.33, y: 2623.16 }, perChannel: [ { channel: 0, accepted: false } ] };
   result.allLattices = [ L0 ].concat( result.allLattices, [ L5 ] );
   const d = JSON.parse( R.MLRRunRecordLine( R.MLRRunRecordDetect( { how: "first", ok: true, seconds: 3, plan,
                                                                     found: R.MLRRunRecordFound( result, plan ) } ) ) );
   const replaced = d.found.lattices[0];
   assert.ok( replaced.used === false && replaced.source === "S1", JSON.stringify( replaced ) );
   const none = d.found.lattices[d.found.lattices.length - 1];
   assert.ok( !("source" in none) && none.used === false, JSON.stringify( none ) );
   const brief = Reader.Brief( { name: "mlr-test.jsonl", records: [ d ], bad: 0, start: null, end: null } );
   const lines = brief.split( "\n" ).filter( l => l.indexOf( "   lattice " ) === 0 );
   assert.equal( lines.length, 6, brief );
   assert.equal( lines[0].indexOf( "   lattice L1 of S1 (replaced): accepted;" ), 0, lines[0] );
   assert.equal( lines[1].indexOf( "   lattice L1 of S1: accepted;" ), 0, lines[1] );
   assert.equal( lines[4].indexOf( "   lattice L4 (no source; centre 1800, 1300): not accepted, refused noSource;" ), 0, lines[4] );
   assert.equal( lines[5].indexOf( "   lattice L1 (no source; centre 1179, 2623): not accepted;" ), 0, lines[5] );
   assert.ok( !/undefined|\bnull\b/.test( lines.join( "\n" ) ), lines.join( "\n" ) );
} );

// ----------------------------------------------------------------------------
// analysis, end, the name, the prune rule
// ----------------------------------------------------------------------------

function HandAnalysis( adjust )
{
   const scores = { left: 12.34, level: -5.67, body: 9.87, edge: 15.55, vane: 3.21, contrast: 0.456, structure: 0 };
   return {
      adjustKey: R.MLRAdjustToJSON( R.MLRAdjustWithoutFloor( adjust ) ), summary: [ "2 reflections: 1 suggested, 1 clipped." ],
      rows: [ { sourceId: "S1", key: "1,0", kind: "disc", label: "S1 (1,0)", verdict: "suggested", stale: false, scores,
                suggestion: { amount: 1.18, nudge: [ -3.06, 0.52 ] }, marks: { amount: "own edges" },
                vaneMeasured: { value: 0.83, error: 0.11, why: "measured", suggested: null, sectors: [ 1, 2 ] } },
              { sourceId: "S1", key: "0,2", kind: "disc", label: "S1 (0,2)", verdict: "clipped", stale: false, scores: { contrast: Infinity },
                suggestion: null, marks: {} } ]
   };
}

Test( "runLogAnalysis: a row per reflection with design 7.34's fields, equal to MLRAnalysisTable()'s; present though the table is null after the adjust moved; no sectors, tried or lines", () =>
{
   const a = R.MLRNewAdjust( {} );
   const an = HandAnalysis( a );
   const rec = Plain( R.MLRRunRecordAnalysis( { analysis: an, seconds: 0.52, applied: { set: 2, kept: 0, reflections: 1 } } ) );
   assert.equal( rec.e, "analysis" );
   assert.equal( rec.rows.length, 2 );
   const table = Plain( R.MLRAnalysisTable( an, a ) );
   for ( let i = 0; i < 2; ++i )
      for ( const k of [ "source", "key", "label", "verdict", "stale", "left", "level", "body", "edge", "vane", "contrast", "suggestion", "marks" ] )
         assert.deepEqual( rec.rows[i][k], table.rows[i][k], "row " + i + " " + k );
   assert.deepEqual( rec.rows[0].vaneMeasured, { value: 0.83, error: 0.11, why: "measured" } );
   assert.deepEqual( rec.applied, { set: 2, kept: 0, reflections: 1 } );
   assert.deepEqual( rec.summary, an.summary );
   // the adjust moved since: the table is null, the rows are still there
   const moved = R.MLRNewAdjust( { latticeAmount: 0.8 } );
   assert.equal( R.MLRAnalysisTable( an, moved ), null );
   assert.equal( Plain( R.MLRRunRecordAnalysis( { analysis: an, seconds: 0.5 } ) ).rows.length, 2 );
   const text = R.MLRRunRecordLine( R.MLRRunRecordAnalysis( { analysis: an, seconds: 0.5 } ) );
   assert.ok( !/"sectors"|"tried"|"lines"/.test( text ), text );
   // a cancelled Analyse
   const c = Plain( R.MLRRunRecordAnalysis( { analysis: null, seconds: 2, cancelled: true } ) );
   assert.ok( c.cancelled === true && !("rows" in c) );
} );

Test( "runLogEnd: end.adjust equals JSON.parse( MLRAdjustToJSON( adjust ) ) through the line; counts add up; the render times per kind", () =>
{
   const adjust = R.MLRNewAdjust( { latticeAmount: 0.7, floor: { area: [ 10, 10, 200, 200 ], offset: 0.2 }, marked: [ MARK ],
                                    reflections: { S1: { "1,0": { amount: 1.2, by: { amount: "suggested" } }, "0,1": { rim: 0.3, by: { edges: "hand" } } } } } );
   const counts = { start: 1, detect: 1, change: 4, analysis: 1, action: 2, apply: 1, end: 1 };
   const rec = R.MLRRunRecordEnd( { outcome: "applied", seconds: 412.6, adjust, analysisCurrent: false,
                                    display: { view: "After", preset: "Auto", stretch: 25, outlines: true, opacity: 50, presets: { Auto: 2 } },
                                    latency: [ { kind: "adjust", seconds: 0.1, draft: true }, { kind: "adjust", seconds: 0.3, draft: true },
                                               { kind: "adjust", seconds: 0.2, draft: true }, { kind: "display", seconds: 0.05, draft: false } ],
                                    counts } );
   const back = JSON.parse( R.MLRRunRecordLine( Object.assign( { t: 412.6 }, rec ) ) );
   assert.deepEqual( back.adjust, JSON.parse( R.MLRAdjustToJSON( adjust ) ) );
   assert.equal( R.MLRAdjustToJSON( R.MLRNewAdjust( back.adjust ) ), R.MLRAdjustToJSON( adjust ), "reads back as the icon's form" );
   assert.equal( Object.values( back.counts ).reduce( ( s, v ) => s + v, 0 ), 11 );
   assert.equal( back.analysisCurrent, false );
   assert.deepEqual( back.latency, { "adjust draft": { count: 3, median: 0.2, longest: 0.3 }, display: { count: 1, median: 0.05, longest: 0.05 } } );
   assert.equal( back.outcome, "applied" );
} );

Test( "runLogName: mlr-YYYYMMDD-HHMMSS-<id>.jsonl, the id cut and cleaned, -2 and -3; later times sort later", () =>
{
   const when = { year: 2026, month: 12, day: 4, hours: 21, minutes: 39, seconds: 5 };
   assert.equal( R.MLRRunLogFileName( when, "master_SII", [] ), "mlr-20261204-213905-master_SII.jsonl" );
   const long = "A".repeat( 60 );
   assert.equal( R.MLRRunLogFileName( when, long, [] ), "mlr-20261204-213905-" + "A".repeat( 40 ) + ".jsonl" );
   assert.equal( R.MLRRunLogFileName( when, "M42 SII-final.v2", [] ), "mlr-20261204-213905-M42_SII_final_v2.jsonl" );
   const one = [ "mlr-20261204-213905-master_SII.jsonl" ];
   assert.equal( R.MLRRunLogFileName( when, "master_SII", one ), "mlr-20261204-213905-master_SII-2.jsonl" );
   assert.equal( R.MLRRunLogFileName( when, "master_SII", one.concat( [ "MLR-20261204-213905-MASTER_SII-2.JSONL" ] ) ),
                 "mlr-20261204-213905-master_SII-3.jsonl", "names compared without case" );
   const names = [ { year: 2026, month: 12, day: 4, hours: 21, minutes: 39, seconds: 6 }, { year: 2026, month: 12, day: 5, hours: 1, minutes: 0, seconds: 0 },
                   { year: 2027, month: 1, day: 1, hours: 0, minutes: 0, seconds: 0 } ].map( w => R.MLRRunLogFileName( w, "zz", [] ) );
   const all = [ R.MLRRunLogFileName( when, "zz", [] ) ].concat( names );
   assert.deepEqual( all.slice().sort(), all );
} );

Test( "runLogPrune: 150 files nothing; 230 files the 30 oldest; 60 files of 25 MB the oldest until under 20 MB; other files never", () =>
{
   const keepFiles = Define( "MLR_RUNLOG_KEEP_FILES" );
   const keepBytes = Define( "MLR_RUNLOG_KEEP_BYTES" );
   assert.equal( keepFiles, 200 );
   assert.equal( keepBytes, 20971520 );
   const Files = ( n, size ) => Array.from( { length: n }, ( _, i ) =>
      ( { name: "mlr-2026" + String( 1001 + Math.floor( i/50 ) ).slice( 1 ) + "-" + String( 100000 + i ).slice( 1 ) + "-img.jsonl", size } ) );
   assert.deepEqual( Plain( R.MLRRunLogPrune( Files( 150, 1000 ), keepFiles, keepBytes ) ), [] );
   const f230 = Files( 230, 1000 );
   const p230 = Plain( R.MLRRunLogPrune( f230.slice().reverse(), keepFiles, keepBytes ) );
   assert.deepEqual( p230, f230.slice( 0, 30 ).map( f => f.name ), "the 30 oldest, oldest first" );
   const f60 = Files( 60, Math.round( 25*1048576/60 ) );
   const p60 = Plain( R.MLRRunLogPrune( f60, keepFiles, keepBytes ) );
   const left = f60.filter( f => p60.indexOf( f.name ) < 0 );
   assert.ok( left.reduce( ( s, f ) => s + f.size, 0 ) <= keepBytes, "under 20 MB" );
   assert.ok( left.reduce( ( s, f ) => s + f.size, 0 ) + f60[0].size > keepBytes, "no more than needed" );
   assert.deepEqual( p60, f60.slice( 0, p60.length ).map( f => f.name ), "the oldest" );
   const others = [ { name: "notes.txt", size: 9e9 }, { name: "mlr-old.json", size: 9e9 }, { name: "mlr-20200101-000000-x.jsonl.bak", size: 9e9 } ];
   assert.deepEqual( Plain( R.MLRRunLogPrune( others.concat( Files( 230, 1000 ) ), keepFiles, keepBytes ) ).filter( n => !/^mlr-.*\.jsonl$/.test( n ) ), [] );
} );

// ----------------------------------------------------------------------------
// The fit record (D330)
// ----------------------------------------------------------------------------

/*
 * HandResult()'s first pattern with light in it and a stack fitted by Fit
 * edges: (1,0) and (0,1) drawn so, (-1,0) measured but not, the others not
 * measured; two reflections around the star.
 */
function HandFit()
{
   const result = HandResult();
   const L = Object.assign( result.lattices[0], { copies: undefined, perChannel: [ { channel: 0, accepted: true, amplitudes: Float64Array.from( [ 1.25e-5, 0, 7.5e-6 ] ) } ],
                                                  patternCentre: { x: 1012, y: 747 } } );
   result.lattices = [ L ];
   result.sources = result.sources.slice( 0, 1 );
   result.sources[0].ghosts[0].perChannel = [ { channel: 0, radius: 338.4, edgeWidth: 4, amplitude: 2e-5, accepted: true } ];
   const nine = x => [ x, -1.5, 0.01, -0.01 ].concat( new Array( 14 ).fill( 0 ).map( ( v, k ) => (k%7 === 0) ? 1 : 0.05 ) );
   const donut = ( R, amount ) => ( { at: [ 1001, 752 ], R, hole: [ 0.4, 0.05, 0, 0 ], outer: [ 1, 0.05 ], fringe: 0, amounts: [ amount ], sigma: 1e-6,
                                      light: new Array( 14 ).fill( 0 ).map( ( v, k ) => (k%7 === 0) ? 1 : 0 ) } );
   const stack = { copies: [ [ 0, 0, 1 ] ], hole: [ 0.43, 0.03, 0.01, 0 ], outer: [ 1.02, 0.02 ], orders: [ "1,0", "0,1" ],
                   edges: { centre: [ 0.1, 0 ], channel: 0, amounts: { "1,0": 1.2e-5 }, around: [ 200, 500 ],
                            ghosts: { G333: donut( 333, 2.5e-5 ), G410: donut( 410, 5e-6 ) },
                            orders: { "1,0": nine( 2 ), "0,1": nine( -3 ), "-1,0": nine( 1 ) } } };
   const adjust = R.MLRNewAdjust( { stacks: { S1: stack }, discScale: 1.02, floor: { area: [ 10, 20, 210, 220 ] },
                                    reflections: { S1: { "1,0": { amount: 1.2, by: { amount: "hand" } }, G410: { amount: 0.5, by: { amount: "hand" } } } } } );
   const run = { found: true, starless: true, stack: JSON.parse( R.MLRAdjustToJSON( adjust ) ).stacks.S1,
                 rows: [ { order: "1,0", gain: 812.4, sigma: 0.0912, ticked: true }, { order: "0,1", gain: 95.2, sigma: 0.21, ticked: true },
                         { order: "-1,0", gain: 3.2, sigma: NaN, ticked: false } ] };
   return { result, adjust, run };
}

Test( "runLogFit (D330): one line holds every reflection as fitted and as applied, with how well it is known; numbers only: no name, path or place; a fit loaded from elsewhere has no measure of this session", () =>
{
   const { result, adjust, run } = HandFit();
   const plan = HandPlan();
   plan.metadata = { focalLengthMm: 3454, apertureMm: 508, filterName: "Somebody's 5 nm Ha", object: "M42" };
   plan.filter = { id: "Ha", name: "Somebody's 5 nm Ha", kind: "narrowband", lambdaNm: 656.28, bandwidthNm: 5 };
   const o = { version: "1.0.0+abc1234", result, plan, adjust, width: 2000, height: 1500, channels: 1, edges: { S1: run }, others: 3, left: 0.1163 };
   const line = R.MLRRunRecordLine( R.MLRRunRecordFit( o ) );
   const r = JSON.parse( line );
   assert.equal( r.e, "fitRecord" );
   assert.ok( NoPath( r ) && !/Somebody|M42|cdk20|"id"|"name"|"area"/.test( line ), line );
   assert.deepEqual( r.optics, { focalRatio: 6.8, focalRatioFrom: "profile", focalMm: 3454, apertureMm: 508, pitchUm: 3.76, binning: 2, sImgUm: 7.52,
                                 obstruction: "auto", vanes: [ 40, 129.5 ], filter: "Ha", lambdaNm: 656.28, bandNm: 5 } );
   assert.deepEqual( r.controls, { discScale: 1.02 } );
   assert.deepEqual( r.others, { images: 3, left: 0.12 } );
   assert.equal( r.patterns.length, 1 );
   const p = r.patterns[0];
   assert.equal( p.source, "S1" );
   assert.deepEqual( p.star, [ 0.5, 0.5 ] );
   assert.deepEqual( p.centre, [ 0.1, -0.025 ] );
   assert.deepEqual( p.light, [ [ 1.25e-5, 0, 7.5e-6 ] ] );
   assert.ok( p.stack.edges.orders === undefined && p.stack.edges.ghosts === undefined && p.stack.edges.amounts["1,0"] === 1.2e-5 && p.stack.starless === true );
   // the classes with light: (1,0) and (2,0)
   assert.deepEqual( p.reflections.map( q => q.o ).sort(), [ "-1,0", "-2,0", "0,-1", "0,-2", "0,1", "0,2", "1,0", "2,0" ] );
   const Of = k => p.reflections.find( q => q.o === k );
   assert.ok( Math.abs( Of( "1,0" ).at[0] - (12 + 1850.5*0.1745/Math.sqrt( 1 - 0.1745**2 ))/120.25 ) < 0.1, "its place: " + Of( "1,0" ).at );
   assert.deepEqual( [ Of( "1,0" ).drawn, Of( "1,0" ).gain, Of( "1,0" ).error, Of( "1,0" ).fit.length ], [ true, 812, 0.091, 18 ] );
   assert.deepEqual( Of( "1,0" ).set, { amount: 1.2, by: { amount: "hand" } } );
   assert.ok( Of( "-1,0" ).drawn === false && Of( "-1,0" ).fit.length === 18 && Of( "-1,0" ).error === undefined );
   assert.ok( Of( "2,0" ).fit === undefined && Of( "2,0" ).set === undefined );
   assert.deepEqual( r.around.map( q => [ q.R, q.light[0], q.error, q.drawn ] ), [ [ 333, 2.5e-5, 0.04, true ], [ 410, 5e-6, 0.2, true ] ] );
   assert.deepEqual( r.around[1].set, { amount: 0.5, by: { amount: "hand" } } );
   assert.ok( line.length < 5000, line.length + " bytes" );

   // off the frame: not listed
   const near = JSON.parse( R.MLRRunRecordLine( R.MLRRunRecordFit( Object.assign( {}, o, { width: 1100 } ) ) ) );
   assert.ok( !near.patterns[0].reflections.some( q => q.o === "1,0" || q.o === "2,0" ) && near.patterns[0].reflections.some( q => q.o === "0,1" ) );
   // other numbers since (loaded settings): the fit without this session's measure
   const other = JSON.parse( JSON.stringify( run ) );
   other.stack.edges.orders["1,0"][0] = 5;
   const q = JSON.parse( R.MLRRunRecordLine( R.MLRRunRecordFit( Object.assign( {}, o, { edges: { S1: other } } ) ) ) ).patterns[0].reflections.find( x => x.o === "1,0" );
   assert.ok( q.fit.length === 18 && q.error === undefined && q.gain === undefined );
   // without Fit edges: the detection's own reflection around the star
   const plain = JSON.parse( R.MLRRunRecordLine( R.MLRRunRecordFit( { version: "", result, plan: null, adjust: R.MLRNewAdjust( {} ), width: 2000, height: 1500 } ) ) );
   assert.ok( plain.patterns[0].stack === undefined && plain.patterns[0].reflections.every( x => !("drawn" in x) && !("fit" in x) ) );
   assert.deepEqual( plain.around.map( x => [ x.R, x.light[0], x.drawn, "fit" in x ] ), [ [ 338.4, 2e-5, true, false ] ] );
   assert.ok( !("controls" in plain) && !("others" in plain) );
} );

// ----------------------------------------------------------------------------
// The fitted scene (slow)
// ----------------------------------------------------------------------------

let s_fitted = null;

/*
 * A large annulus zero order with vanes (tests/node/MLRCentre.test.js's
 * donut entry), planned and fitted as the session does.
 */
function Fitted()
{
   if ( s_fitted !== null )
      return s_fitted;
   const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;
   const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
   const entry = { name: "donut", scene: "ghostDonut", options: {},
                   keywords: [ [ "XPIXSZ", "60.16" ], [ "YPIXSZ", "60.16" ], [ "XBINNING", "16" ], [ "YBINNING", "16" ], [ "FILTER", "'Ha'" ] ],
                   plan: { factor: 2, pipeline: { lengthScale: 16, vanes: { anglesDeg: [ 40.8, 130.65 ] },
                                                  fitOptions: { obstructionFromProfile: false } } } };
   const scene = S.MLRStandardScene( entry.scene, entry.options );
   const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount, keywords: T.MLRTestKeywords( entry ),
                   properties: [], history: [] };
   const planOptions = T.MLRTestPlanOptions( entry, scene );
   const plan = T.MLRPlanRun( input, Object.assign( {}, planOptions, { outputs: { corrected: false, mask: null, grid: false } } ) );
   const maps = R.MLRBuildMaps( scene.composite, scene.width, scene.height, plan.pipeline.factor );
   const result = R.MLRRunPipeline( scene.composite, scene.width, scene.height, Object.assign( {}, plan.pipeline, { maps } ) );
   s_fitted = { T, scene, plan, planOptions, result, input, maps };
   return s_fitted;
}

Test( "runLogDetect (fitted scene): found equals the reports' values for every source, lattice and ghost; a failed plan holds its problems", () =>
{
   const f = Fitted();
   const found = Plain( R.MLRRunRecordFound( f.result, f.plan ) );
   assert.ok( found.sources.length > 0 && found.lattices.length > 0, JSON.stringify( found ).slice( 0, 400 ) );
   f.result.sources.forEach( ( s, i ) =>
   {
      const rep = Plain( R.MLRSourceReport( s ) );
      for ( const k of [ "id", "x", "y", "sigma", "method", "inFrame", "saturated", "estimated" ] )
         assert.deepEqual( found.sources[i][k], rep[k], "source " + s.id + " " + k );
   } );
   f.result.allLattices.forEach( ( L, i ) =>
   {
      const q = found.lattices[i];
      for ( const k of [ "id", "K", "s", "discRadius", "epsilon", "z", "score", "maxOrder" ] )
         assert.deepEqual( q[k], Plain( L[k] ), "lattice " + L.id + " " + k );
      assert.equal( q.accepted, L.accepted === true );
      assert.equal( q.used, f.result.lattices.indexOf( L ) >= 0 );
   } );
   assert.equal( found.lattices.filter( q => q.used ).length, f.result.lattices.length );
   let g = 0;
   for ( const s of f.result.sources )
      for ( const gh of (s.ghosts || []) )
      {
         const rep = Plain( R.MLRGhostReport( gh ) );
         const q = found.ghosts[g++];
         assert.ok( q.id === rep.id && q.R0 === rep.R0 && q.centre[0] === rep.cx && q.centre[1] === rep.cy && q.accepted === rep.accepted,
                    JSON.stringify( q ) );
      }
   assert.equal( found.ghosts.length, g );
   assert.ok( g > 0, "the scene's zero order" );
   const d = JSON.parse( R.MLRRunRecordLine( R.MLRRunRecordDetect( { how: "first", ok: true, seconds: 1, plan: f.plan, planOptions: f.planOptions,
                                                                      timings: {}, found: R.MLRRunRecordFound( f.result, f.plan ) } ) ) );
   assert.ok( NoPath( d ) );
   assert.equal( d.plan.filter.name, "Ha" );
   const bad = f.T.MLRPlanRun( Object.assign( {}, f.input, { keywords: [] } ), {} );
   assert.ok( !bad.ready );
   const failed = Plain( R.MLRRunRecordDetect( { how: "again", ok: false, seconds: 0.1, problems: bad.problems, plan: bad, planOptions: {} } ) );
   assert.ok( failed.problems.length > 0 && !("found" in failed) );
}, { slow: true } );

Test( "runLogAnalysis (fitted scene): the rows equal MLRAnalysisTable()'s, a vane measure among them; after the adjust moved the rows stay", () =>
{
   const f = Fitted();
   const adjust = R.MLRNewAdjust( {} );
   const an = R.MLRAnalyseReflections( f.maps, f.result, adjust, { ref: R.MLRPipelineReferenceChannel( f.result.sources ) } );
   const rec = Plain( R.MLRRunRecordAnalysis( { analysis: an, seconds: 1 } ) );
   const table = Plain( R.MLRAnalysisTable( an, adjust ) );
   assert.equal( rec.rows.length, an.rows.length );
   assert.equal( rec.rows.length, table.rows.length );
   assert.ok( rec.rows.some( r => r.vaneMeasured !== undefined ), "a vane measure" );
   rec.rows.forEach( ( r, i ) =>
   {
      for ( const k of [ "source", "key", "verdict", "left", "level", "contrast", "suggestion" ] )
         assert.deepEqual( r[k], table.rows[i][k], r.key + " " + k );
      if ( table.rows[i].edgesMeasured !== undefined )
         assert.equal( r.edgesMeasured.state, table.rows[i].edgesMeasured.state );
   } );
   const moved = R.MLRApplySuggestions( R.MLRNewAdjust( { latticeAmount: 0.9 } ), an ).adjust;
   assert.equal( R.MLRAnalysisTable( an, moved ), null );
   assert.equal( Plain( R.MLRRunRecordAnalysis( { analysis: an, seconds: 1 } ) ).rows.length, an.rows.length );
   const text = R.MLRRunRecordLine( R.MLRRunRecordAnalysis( { analysis: an, seconds: 1 } ) );
   assert.ok( !/"sectors"|"tried"|"lines"/.test( text ) );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRRunRecord.test.js - Released 2026-12-04
// ----------------------------------------------------------------------------
