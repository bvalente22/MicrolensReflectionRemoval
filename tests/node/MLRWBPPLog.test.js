// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRWBPPLog.test.js - Released 2026-12-01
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
 * Milestone M11c (design 7.25, 9.1): the stacking log. The log is
 * tests/node/fixtures/wbpp-two-filters.log, invented (no real names, folders
 * or numbers): HA, 7 frames of which 6 are integrated, 4 as the reference
 * and 2 turned by a half turn; OIII, 3 frames, the reference among them.
 * Every path holds the planted folder word QXPLANTEDQX and every file name
 * the planted target word QXTARGETQX. The image's history is written here.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const Q = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPlan.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;

const LOG = fs.readFileSync( path.join( ROOT, "tests", "node", "fixtures", "wbpp-two-filters.log" ), "utf8" );
const PLANTED = [ "QXPLANTEDQX", "QXTARGETQX" ];

const REG = "Z:/QXPLANTEDQX/Astro/Session/registered/";
const HA_FILES = [ 1, 2, 3, 4, 5, 6 ].map( k => REG + "QXTARGETQX_HA_600.00s_" + String( k ).padStart( 4, "0" ) + "_c_r.xisf" );
const HA_WEIGHTS = [ 1.0, 0.8, 0.9, 0.7, 0.5, 0.6 ];

/*
 * An ImageIntegration history as PixInsight writes it: a text cell as
 * element content, a number or a flag as a value attribute; line breaks
 * between the tags (one master has them, another none); weightRK not the
 * first column of imageData.
 */
function HistoryXML( files, weights, options )
{
   const o = options || {};
   const esc = s => s.replace( /&/g, "&amp;" ).replace( /</g, "&lt;" );
   const nl = o.compact ? "" : "\n   ";
   let x = '<?xml version="1.0"?><history><instance class="ImageIntegration" id="ii">' + nl +
           '<parameter id="combination" value="Average"/>' + nl + '<table id="images" rows="' + files.length + '">';
   for ( const f of files )
      x += nl + (o.pathFirst ?
                 '<tr><td id="path">' + esc( f ) + '</td><td id="enabled" value="true"/><td id="drizzlePath"></td></tr>' :
                 '<tr><td id="enabled" value="true"/>' + nl + '<td id="path">' + esc( f ) + '</td>' + nl +
                 '<td id="drizzlePath"></td><td id="localNormalizationDataPath">' + esc( f.replace( /\.xisf$/, ".xnml" ) ) +
                 '</td></tr>');
   x += '</table>';
   if ( weights !== null )
   {
      x += nl + '<table id="imageData" rows="' + weights.length + '">';
      for ( const w of weights )
         x += nl + '<tr><td id="scaleRK" value="1.000000"/><td id="locationRK" value="0.002000"/><td id="weightRK" value="' +
              w.toFixed( 6 ) + '"/></tr>';
      x += '</table>';
   }
   x += '</instance>';
   if ( o.distortion )
      x += '<instance class="StarAlignment" id="sa"><parameter id="distortionCorrection" value="true"/></instance>';
   return x + '</history>';
}

function Master()
{
   return { files: HA_FILES, weights: HA_WEIGHTS, filter: "HA" };
}

function Stacking( text )
{
   const r = Q.MLRStackingFromLog( (text !== undefined) ? text : LOG, Master() );
   assert.ok( r.ok, "the fixture's HA integration matches: " + r.reason );
   return r.stacking;
}

function NoPlanted( text, what )
{
   for ( const w of PLANTED )
      assert.ok( String( text ).indexOf( w ) < 0, what + " holds the planted word " + w );
}

// ----------------------------------------------------------------------------

Test( "wbppParse: versions, the two registrations, the local normalization and the two integrations, whole blocks", () =>
{
   const log = Q.MLRWBPPLogParse( LOG );
   assert.equal( log.versions.wbpp, "2.9.1" );
   assert.equal( log.versions.core, "1.9.3" );
   assert.deepEqual( Array.from( log.groups, g => g.kind + ":" + g.filter ),
                     [ "registration:HA", "registration:OIII", "normalization:HA", "integration:HA", "integration:OIII" ] );
   assert.equal( log.problems.length, 0, "no problems: " + log.problems.join( "; " ) );
   const ha = log.groups[0];
   assert.equal( ha.blocks.length, 7 );
   assert.ok( ha.blocks.every( b => b.whole ), "every HA block is whole" );
   assert.equal( ha.referenceName, "qxtargetqx_oiii_300.00s_0003_c", "a base name, lower case" );
   assert.equal( ha.settings["SA.distortionCorrection"], "false" );
   assert.equal( ha.blocks[0].outName, "qxtargetqx_ha_600.00s_0001_c_r", "the registered file, not the drizzle data" );
   assert.equal( ha.blocks[4].H.length, 9 );
   Near( ha.blocks[0].tx, 12.5, 1e-9, "translation_x with its sign" );
   assert.equal( ha.blocks[0].projection, "Homographic Projection" );
   assert.equal( ha.blocks[0].interpolation, "Lanczos-3" );
   const ln = log.groups[2];
   assert.equal( ln.settings["LN.scale"], "1024" );
   assert.equal( ln.subs.length, 7 );
   const ii = log.groups[3];
   assert.equal( ii.images.length, 6 );
   assert.ok( ii.images.every( q => q.enabled && q.drizzle && q.normalization ) );
   assert.deepEqual( Array.from( ii.weights, w => w.weight ), HA_WEIGHTS );
   assert.equal( ii.rejected.length, 6 );
   assert.equal( ii.excluded, 1 );
   Near( ii.totalRejected, 105000/36e6, 2e-5, "the rejection total" );
   assert.equal( ii.summary["Weighting mode"], "PSF Scale SNR" );
   assert.equal( ii.summary["Pixel rejection"], "Linear fit clipping" );
} );

Test( "wbppTraps: CR LF, no time stamps, a block cut short, a log with no registration (WBPP's cache), a log with no integration", () =>
{
   // CR LF and lines without time stamps parse the same
   const crlf = Stacking( LOG.replace( /\n/g, "\r\n" ) );
   const plain = Stacking( LOG.replace( /^\[[^\]]*\] ?/gm, "" ) );
   const base = Stacking();
   assert.equal( Q.MLRStackingToJSON( crlf ), Q.MLRStackingToJSON( base ), "CR LF" );
   assert.equal( Q.MLRStackingToJSON( plain ), Q.MLRStackingToJSON( base ), "no time stamps" );
   // a block cut short (no "Registration successful."): named, and the match refuses
   let k = 0;
   const cut = LOG.replace( /Registration successful\./g, m => (++k === 5) ? "" : m );
   const log = Q.MLRWBPPLogParse( cut );
   assert.ok( log.groups[0].blocks.some( b => !b.whole ), "the cut block is not whole" );
   const r = Q.MLRStackingFromLog( cut, Master() );
   assert.ok( !r.ok && /no registration for 1 of the 6 subs/.test( r.reason ), r.reason );
   // a missing field
   const noRms = Q.MLRWBPPLogParse( LOG.replace( "delta_RMS     :  0.388 px", "" ) );
   assert.ok( noRms.problems.some( p => /lacks rms/.test( p ) ), noRms.problems.join( "; " ) );
   // WBPP reused its cache: integrations and no registration blocks
   const cached = LOG.split( "\n" ).filter( l => !/Loading target file|Registration successful/.test( l ) ).join( "\n" );
   const c = Q.MLRStackingFromLog( cached, Master() );
   assert.ok( !c.ok && /reused earlier results/.test( c.reason ), c.reason );
   // not a WBPP log
   const none = Q.MLRStackingFromLog( "PixInsight Core 1.9.3\nnothing else\n", Master() );
   assert.ok( !none.ok && /no integration found/.test( none.reason ), none.reason );
   assert.ok( !Q.MLRStackingFromLog( "", Master() ).ok, "an empty text" );
} );

/*
 * The log with the registered file k of the HA run written beside one of its
 * name that was there before, as StarAlignment says it (PixInsight 1.9.6, the
 * lines as it printed them; the integration then names the new file).
 */
function Renamed( numbers )
{
   let text = LOG;
   for ( const k of numbers )
   {
      const was = HA_FILES[k - 1];
      const now = was.replace( ".xisf", "_1.xisf" );
      assert.ok( text.includes( "Writing output file: " + was ) );
      text = text.split( was ).join( now )
                 .replace( "Writing output file: " + now, "Writing output file: " + was + "\n[2026-01-10 20:00:00] * File already exists, writing to: " + now )
                 .replace( "Writing output file: " + was.replace( ".xisf", ".xdrz" ), "Writing output file: " + now.replace( ".xisf", ".xdrz" ) );
   }
   return { text, files: HA_FILES.map( ( f, k ) => numbers.includes( k + 1 ) ? f.replace( ".xisf", "_1.xisf" ) : f ) };
}

Test( "registered before (D476): a file that StarAlignment wrote under another name, as one of its name was there, is the one the integration names", () =>
{
   const whole = Q.MLRStackingFromLog( LOG, Master() );
   const { text, files } = Renamed( [ 2, 5 ] );
   const log = Q.MLRWBPPLogParse( text );
   assert.deepEqual( Array.from( log.groups[0].blocks, b => b.renamed === true ).slice( 0, 6 ), [ false, true, false, false, true, false ] );
   assert.equal( log.groups[0].blocks[1].outName, "qxtargetqx_ha_600.00s_0002_c_r_1" );
   const r = Q.MLRStackingFromLog( text, Object.assign( Master(), { files } ) );
   assert.ok( r.ok, r.reason );
   assert.equal( r.stacking.unknown, 0 );
   assert.equal( JSON.stringify( r.stacking ), JSON.stringify( whole.stacking ), "the same numbers as with no file there before" );
   assert.deepEqual( Array.from( r.exposures, e => e.registered ), files, "the exposures are the new files" );
   assert.deepEqual( Array.from( r.exposures, e => e.calibrated ), Array.from( whole.exposures, e => e.calibrated ) );
   assert.equal( r.facts.renamed, 2 );
   // two nights with files of the same name: the second is written beside the first
   const same = LOG.split( "0002_c.xisf" ).join( "0001_c.xisf" ).split( HA_FILES[1] ).join( HA_FILES[0].replace( ".xisf", "_1.xisf" ) )
                   .replace( "Writing output file: " + HA_FILES[0].replace( ".xisf", "_1.xisf" ), "Writing output file: " + HA_FILES[0] +
                             "\n* File already exists, writing to: " + HA_FILES[0].replace( ".xisf", "_1.xisf" ) );
   const two = Q.MLRStackingFromLog( same, Object.assign( Master(), { files: HA_FILES.map( ( f, k ) => (k === 1) ? HA_FILES[0].replace( ".xisf", "_1.xisf" ) : f ) } ) );
   assert.ok( two.ok, two.reason );
   assert.deepEqual( Array.from( two.stacking.perSub, p => p.tx ), Array.from( whole.stacking.perSub, p => p.tx ), "each with its own registration" );
} );

/*
 * The log without the HA registrations of the numbers, as after WBPP took them
 * from its cache; said: with the line WBPP writes for each.
 */
function FromCache( numbers, said )
{
   const lines = LOG.split( /\r?\n/ );
   const out = [];
   let skip = false;
   for ( const line of lines )
   {
      const m = /\* Loading target file: (.*_HA_600\.00s_(\d+)_c\.xisf)/.exec( line );
      if ( m !== null )
      {
         skip = numbers.includes( Number( m[2] ) );
         if ( skip && said )
            out.push( "StarAlignment: cache " + m[1] + " --> " + HA_FILES[Number( m[2] ) - 1] );
      }
      else if ( /\* (Loading target file|End )/.test( line ) )
         skip = false;
      if ( !skip )
         out.push( line );
   }
   return out.join( "\n" );
}

Test( "a few from an earlier run (D477): the log is used when the subs it knows hold nine tenths of the weight, with their shares, and says how many it does not know", () =>
{
   const whole = Q.MLRStackingFromLog( LOG, Master() );
   // the weights of the log and of the image, the fifth a light one
   const light = [ 1.0, 0.8, 0.9, 0.7, 0.1, 0.6 ];
   const Light = t =>
   {
      const at = t.indexOf( "Normalized image weights:" );
      const head = t.slice( 0, at );
      return head + t.slice( at ).replace( /^((?:\[[^\]]*\] )?\s*)0\.5(0*)\s*$/m, "$10.1$2" );
   };
   const master = Object.assign( Master(), { weights: light } );
   const all = Q.MLRStackingFromLog( Light( LOG ), master );
   assert.ok( all.ok, all.reason );
   const r = Q.MLRStackingFromLog( Light( FromCache( [ 5 ], true ) ), master );
   assert.ok( r.ok && r.ofImage, r.reason );
   assert.equal( r.stacking.subs, 6 );
   assert.equal( r.stacking.unknown, 1 );
   assert.equal( r.stacking.perSub.length, 5 );
   assert.equal( r.exposures.length, 5 );
   assert.deepEqual( Array.from( r.exposures, e => e.weight ), light.filter( ( w, k ) => k !== 4 ), "each with its own weight" );
   assert.equal( r.stacking.groups.reduce( ( s, g ) => s + g.count, 0 ), 5 );
   Near( r.stacking.groups.reduce( ( s, g ) => s + g.share, 0 ), 1, 1e-9, "the shares are of the known" );
   assert.deepEqual( JSON.parse( JSON.stringify( r.stacking.key ) ), JSON.parse( JSON.stringify( all.stacking.key ) ), "the image's key is of all its weights" );
   Near( r.stacking.effectiveSubs, all.stacking.effectiveSubs, 1e-9 );
   assert.ok( /6 subs, .*the log does not say how 1 of them was registered/.test( Q.MLRStackingReport( r.stacking, null )[0] ), Q.MLRStackingReport( r.stacking, null )[0] );
   assert.ok( !/does not say/.test( Q.MLRStackingReport( whole.stacking, null )[0] ) );
   assert.equal( Q.MLRStackingFromJSON( Q.MLRStackingToJSON( r.stacking ) ).unknown, 1, "an icon keeps it" );
   // more than a tenth of the weight: refused, and the reason names the log as the right one
   for ( const said of [ true, false ] )
   {
      const q = Q.MLRStackingFromLog( FromCache( [ 1, 2 ], said ), Master() );
      assert.ok( !q.ok && q.ofImage );
      assert.ok( /the log is of this image, but it holds no registration for 2 of the 6 subs/.test( q.reason ), q.reason );
      assert.equal( /WBPP took them from an earlier run/.test( q.reason ), said, q.reason );
      assert.deepEqual( JSON.parse( JSON.stringify( q.facts ) ),
                        { wbpp: "2.9.1", core: "1.9.3", blocks: whole.facts.blocks - 2, whole: whole.facts.blocks - 2, renamed: 0, reused: said ? 2 : 0, lacks: {}, subs: 6, unknown: 2 } );
      NoPlanted( JSON.stringify( q.facts ) + q.reason, "the facts" );
   }
   // what a block lacks is counted by its field
   const cut = Q.MLRStackingFromLog( LOG.replace( "delta_RMS     :  0.388 px", "" ), Master() );
   assert.deepEqual( JSON.parse( JSON.stringify( cut.facts.lacks ) ), { rms: 1 } );
   // another image's log is said to be one
   const other = Q.MLRStackingFromLog( LOG, Object.assign( Master(), { files: HA_FILES.slice( 0, 5 ) } ) );
   assert.ok( !other.ok && !other.ofImage );
} );

Test( "wbppWords (D460): WBPP 3.1.2 of PixInsight 1.9.5 names no \"Script\" and no RANSAC iterations: its log is read all the same", () =>
{
   const older = LOG.replace( "Weighted Batch Preprocessing Script 2.9.1", "Weighted Batch Preprocessing 3.1.2" )
                    .replace( /(\d+) star pair matches in \d+ RANSAC iterations.*/g, "$1 star pair matches." );
   assert.ok( !/RANSAC iterations/.test( older ) && / star pair matches\.\r?\n/.test( older ), "the log has the other words" );
   const log = Q.MLRWBPPLogParse( older );
   assert.equal( log.versions.wbpp, "3.1.2" );
   assert.equal( log.problems.length, 0, "no problems: " + log.problems.join( "; " ) );
   assert.ok( log.groups[0].blocks.every( b => b.whole && b.matches > 0 && b.ransac === undefined ), "whole blocks without the iterations" );
   // what the tool takes from it is the same but for the version
   const Same = s => JSON.stringify( Object.assign( {}, s, { versions: null, wbpp: null } ) );
   assert.equal( Same( Stacking( older ) ), Same( Stacking() ) );
} );

Test( "wbppMatch: the image's files and weights pick the HA integration; another list, order or weights are refused with the reason", () =>
{
   const log = Q.MLRWBPPLogParse( LOG );
   const m = Q.MLRWBPPLogMatch( log, Master() );
   assert.ok( m.ok, m.reason );
   assert.equal( m.integration.filter, "HA" );
   assert.equal( m.registration.length, 6 );
   // Windows separators and another drive in the history: base names match
   const win = Q.MLRWBPPLogMatch( log, Object.assign( Master(), { files: HA_FILES.map( f => f.replace( "Z:/", "C:\\" ).replace( /\//g, "\\" ) ) } ) );
   assert.ok( win.ok, win.reason );
   // five of the six files: refused, naming the HA list
   const short = Q.MLRWBPPLogMatch( log, Object.assign( Master(), { files: HA_FILES.slice( 0, 5 ), weights: HA_WEIGHTS.slice( 0, 5 ) } ) );
   assert.ok( !short.ok && /none of its lists holds this image's 5 files \(its HA list has 6 files\)/.test( short.reason ), short.reason );
   // another order
   const swapped = HA_FILES.slice();
   [ swapped[0], swapped[1] ] = [ swapped[1], swapped[0] ];
   assert.ok( !Q.MLRWBPPLogMatch( log, Object.assign( Master(), { files: swapped } ) ).ok, "another order" );
   // weights of another run
   const w = HA_WEIGHTS.slice();
   w[2] += 1e-4;
   const other = Q.MLRWBPPLogMatch( log, Object.assign( Master(), { weights: w } ) );
   assert.ok( !other.ok && /weights differ/.test( other.reason ), other.reason );
   // within the history's five decimals
   const near = HA_WEIGHTS.map( v => v + 9e-6 );
   assert.ok( Q.MLRWBPPLogMatch( log, Object.assign( Master(), { weights: near } ) ).ok, "within 1.5e-5" );
   // no integration history
   const empty = Q.MLRWBPPLogMatch( log, { files: [], weights: [], filter: "HA" } );
   assert.ok( !empty.ok && /names no integrated files/.test( empty.reason ), empty.reason );
} );

Test( "wbppSummary: counts and shares by weight, the residual rotation, the registration's words, the reference, LN, the rejection, the key", () =>
{
   const s = Stacking();
   assert.equal( s.source, "wbppLog" );
   assert.equal( s.subs, 6 );
   assert.equal( s.excluded, 1 );
   assert.ok( s.mixed );
   const g0 = s.groups.find( g => g.turn === 0 );
   const g1 = s.groups.find( g => g.turn === 180 );
   assert.equal( g0.count, 4 );
   assert.equal( g1.count, 2 );
   Near( g0.share, 3.4/4.5, 1e-9, "the share as the image, by weight" );
   Near( g1.share, 1.1/4.5, 1e-9, "the share turned, by weight" );
   // the residuals about a half turn are small; the weighted sd of all
   const rot = [ 0.10, -0.05, 0.20, 0.00, -0.17, -0.25 ];
   const sw = HA_WEIGHTS.reduce( ( a, b ) => a + b, 0 );
   const mean = rot.reduce( ( a, r, k ) => a + HA_WEIGHTS[k]*r, 0 )/sw;
   const sd = Math.sqrt( rot.reduce( ( a, r, k ) => a + HA_WEIGHTS[k]*(r - mean)*(r - mean), 0 )/sw );
   Near( s.rotationSd, sd, 1e-4, "rotationSd" );
   assert.ok( !s.turned );
   assert.equal( s.registration, "projective" );
   assert.equal( s.reference, "otherFilter", "the reference is an OIII sub" );
   assert.ok( s.localNormalization.used );
   assert.equal( s.localNormalization.scale, 1024 );
   assert.ok( s.drizzleData );
   assert.equal( s.weighting, "PSF Scale SNR" );
   Near( s.effectiveSubs, sw*sw/HA_WEIGHTS.reduce( ( a, w ) => a + w*w, 0 ), 1e-9, "effective subs" );
   assert.equal( s.rejection.method, "Linear fit clipping" );
   assert.equal( s.rejection.low, 5 );
   assert.equal( s.rejection.high, 3.5 );
   assert.deepEqual( JSON.parse( JSON.stringify( s.key ) ), JSON.parse( JSON.stringify( Q.MLRStackingKey( HA_WEIGHTS ) ) ) );
   assert.equal( s.perSub.length, 6 );
   // the registration's other two words
   const dist = Stacking( LOG.replace( /SA\.distortionCorrection = false;/g, "SA.distortionCorrection = true;" ) );
   assert.equal( dist.registration, "distortion" );
   const rigid = Stacking( LOG.replace( /SA\.rigidTransformations = false;/g, "SA.rigidTransformations = true;" ) );
   assert.equal( rigid.registration, "rigid" );
   // the report
   const lines = Q.MLRStackingReport( s, null );
   assert.ok( /^Stacking \(WBPP log\): 6 subs, 1 left out by weight; weights 0\.50 to 1\.00 \(PSF Scale SNR\)/.test( lines[0] ), lines[0] );
   assert.ok( /projective, no distortion correction; rms 0\.40 px; reference: a sub of another filter/.test( lines[1] ), lines[1] );
   assert.ok( /4 subs as the image, 2 turned by 180 degrees \(shares 0\.76 : 0\.24 by weight\)/.test( lines[2] ), lines[2] );
   assert.ok( /Local normalization at 1024 px\. Rejection: Linear fit clipping 5\.0 \/ 3\.5, 0\.3 % of pixels/.test( lines[3] ), lines[3] );
   // the smear about a lattice: rotationSd (radians) times the rings' distances
   const smear = Q.MLRStackingSmear( s, { K: 2000, s: 0.17, maxOrder: 2 } );
   assert.ok( smear.first > 0 && smear.outer > smear.first, JSON.stringify( smear ) );
   assert.ok( /smeared along the tangent/.test( Q.MLRStackingReport( s, { K: 2000, s: 0.17, maxOrder: 2 } )[2] ) );
} );

Test( "stackingVanes (D292): vanes that do not show in a master of both ways up get the log's reason; none for one group, drawn vanes or a filled pupil", () =>
{
   const s = Stacking();
   const L = { epsilon: 0.4, vanes: null };
   assert.equal( Q.MLRStackingVaneText( s, L ), " The stacking log has 4 frames as this image and 2 turned by 180°: their reflections " +
                 "do not line up, so the shadows blur each other. Find stacked reflections (under Adjust Individual Reflections) can draw them in each one." );
   assert.equal( Q.MLRStackingVaneText( Q.MLRStackingFromJSON( Q.MLRStackingToJSON( s ) ), L ), Q.MLRStackingVaneText( s, L ), "from an icon" );
   NoPlanted( Q.MLRStackingVaneText( s, L ), "the sentence" );
   assert.equal( Q.MLRStackingVaneText( Object.assign( {}, s, { mixed: false, groups: s.groups.slice( 0, 1 ) } ), L ), "" );
   assert.equal( Q.MLRStackingVaneText( s, { epsilon: 0.4, vanes: { anglesDeg: [ 40, 130 ] } } ), "" );
   assert.equal( Q.MLRStackingVaneText( s, { epsilon: 0, vanes: null } ), "" );
   assert.equal( Q.MLRStackingVaneText( null, L ), "" );
   assert.equal( Q.MLRStackingVaneText( undefined, undefined ), "" );
} );

Test( "wbppPrivacy: no planted folder or target word in the stacking, its JSON, the report, the flags, a refusal or the problems", () =>
{
   const s = Stacking();
   NoPlanted( JSON.stringify( s ), "the stacking (with perSub)" );
   NoPlanted( Q.MLRStackingToJSON( s ), "the icon's JSON" );
   NoPlanted( Q.MLRStackingReport( s, { K: 2000, s: 0.17, maxOrder: 2 } ).join( "\n" ), "the report" );
   NoPlanted( JSON.stringify( P.MLRImageFlags( { stacking: s, history: [ "ImageIntegration" ] } ) ), "the flags" );
   const short = Q.MLRStackingFromLog( LOG, Object.assign( Master(), { files: HA_FILES.slice( 0, 5 ) } ) );
   NoPlanted( short.reason, "a refusal" );
   const cut = Q.MLRStackingFromLog( LOG.replace( "delta_RMS     :  0.388 px", "" ), Master() );
   NoPlanted( cut.reason + cut.problems.join( "\n" ), "the problems" );
   NoPlanted( Q.MLRStackingFromLog( LOG, Object.assign( Master(), { weights: HA_WEIGHTS.map( w => w/2 ) } ) ).reason, "a refusal" );
} );

Test( "exposures (D431): the files of the weighted subs with their matrices, weights, sides and turns; beside the stacking, never in it", () =>
{
   const r = Q.MLRStackingFromLog( LOG, Master() );
   assert.ok( r.ok, r.reason );
   const list = Array.from( r.exposures );
   assert.equal( list.length, HA_FILES.length );
   assert.deepEqual( list.map( e => e.registered ), HA_FILES );
   assert.deepEqual( list.map( e => e.calibrated ), HA_FILES.map( f => f.replace( "/registered/", "/calibrated/" ).replace( "_c_r.", "_c." ) ) );
   assert.deepEqual( list.map( e => e.weight ), HA_WEIGHTS );
   Near( list[0].matrix[2], 12.5, 1e-9 );
   Near( list[0].rotation, 0.1, 0.001 );
   r.stacking.perSub.forEach( ( s, k ) => assert.equal( s.turn, list[k].turn, "side of " + k ) );
   assert.ok( list.every( e => Math.abs( e.rotation ) < 5 ) && list.some( e => e.turn === 180 ) );
   const text = JSON.stringify( r.stacking );
   assert.ok( !/calibrated|registered\//.test( text ), "no path in the stacking" );
   NoPlanted( text, "the stacking" );
} );

Test( "stackingJSON: a round trip keeps every field but perSub; what is not a stacking is null; the report reads it", () =>
{
   const s = Stacking();
   const text = Q.MLRStackingToJSON( s );
   assert.ok( !/perSub/.test( text ) );
   const back = Q.MLRStackingFromJSON( text );
   assert.ok( back !== null );
   assert.equal( back.perSub.length, 0 );
   assert.equal( Q.MLRStackingToJSON( back ), text, "the same text again" );
   for ( const bad of [ "", "{", "null", "[]", '{"source":"other"}', text.replace( '"registration":"projective"', '"registration":"bent"' ),
                        text.replace( /"key":\{[^}]*\}/, '"key":null' ) ] )
      assert.equal( Q.MLRStackingFromJSON( bad ), null, "refused: " + bad.slice( 0, 40 ) );
   // numbers that were NaN come back as null; the report still reads them
   const thin = Object.assign( {}, s, { rotationSd: NaN, rejection: { method: "", low: NaN, high: NaN, share: NaN },
                                        localNormalization: { used: false, scale: NaN } } );
   const again = Q.MLRStackingFromJSON( Q.MLRStackingToJSON( thin ) );
   const lines = Q.MLRStackingReport( again, { K: 2000, s: 0.17, maxOrder: 2 } );
   assert.ok( /No local normalization\. Rejection: not given\./.test( lines[3] ), lines[3] );
   assert.ok( !/smeared/.test( lines[2] ), "no smear without a rotation spread" );
} );

Test( "stackingFlags: the log first (mixed, counts and shares by weight, the words); warped from a distortion registration and never cleared; turned", () =>
{
   const s = Stacking();
   const f = P.MLRImageFlags( { stacking: s, history: [ "ImageIntegration", "StarAlignment" ],
                                subHeaders: [ { PIERSIDE: "East" }, { PIERSIDE: "East" } ] } );
   assert.equal( f.mixedOrientations, true );
   assert.deepEqual( Array.from( f.orientationCounts ), [ 4, 2 ] );
   Near( f.orientationShares[0], 3.4/4.5, 1e-9, "larger share first" );
   assert.equal( f.registrationKnown, "projective" );
   assert.ok( !f.warped );
   assert.equal( f.from.mixedOrientations, "the stacking log (6 registrations)", "the log before the subs' headers" );
   assert.ok( f.warnings.some( w => /\(4 : 2 subs, shares 0\.76 : 0\.24 by weight, from the stacking log\)/.test( w ) ),
              f.warnings.join( "; " ) );
   // one orientation
   const one = Stacking( LOG.replace( /rotation      :   179\.\d\d deg/g, "rotation      :   0.00 deg" ) );
   assert.ok( one.mixed, "the matrices decide, not the rotation line" );
   const single = Object.assign( {}, s, { groups: [ { turn: 0, count: 6, share: 1, rotation: 0, rotationSd: 0.1 } ], mixed: false } );
   const f1 = P.MLRImageFlags( { stacking: single, history: [ "ImageIntegration" ] } );
   assert.equal( f1.mixedOrientations, false );
   assert.ok( !f1.warnings.some( w => /sky orientations/.test( w ) ), f1.warnings.join( "; " ) );
   // distortion: warped; a projective log never clears the history's warped
   const fd = P.MLRImageFlags( { stacking: Object.assign( {}, s, { registration: "distortion" } ), history: [ "ImageIntegration" ] } );
   assert.ok( fd.warped && /stacking log/.test( fd.from.warped ) );
   const fh = P.MLRImageFlags( { stacking: s, history: [ "ImageIntegration", "StarAlignment" ],
                                 historyDetail: [ { id: "StarAlignment", parameters: { distortionCorrection: "true" } } ] } );
   assert.ok( fh.warped && /history/.test( fh.from.warped ), "the history's warped stands" );
   // the camera turned between runs
   const ft = P.MLRImageFlags( { stacking: Object.assign( {}, s, { turned: true, rotationMax: 12.3 } ), history: [ "ImageIntegration" ] } );
   assert.ok( ft.warnings.some( w => /turned by up to 12\.3 degrees between subs/.test( w ) ), ft.warnings.join( "; " ) );
   // without a log: as before, and a WBPP master whose subs cannot be read says what to do
   const f0 = P.MLRImageFlags( { history: [ "ImageIntegration" ],
                                 historyDetail: Q.MLRHistoryDetailFromXML( HistoryXML( HA_FILES, HA_WEIGHTS ) ) } );
   assert.equal( f0.mixedOrientations, null );
   assert.ok( f0.orientationShares === undefined, "no shares field without a log or weights" );
   assert.ok( f0.warnings.some( w => /not known: read the WBPP log to tell/.test( w ) ), f0.warnings.join( "; " ) );
} );

Test( "stackingKey: the plan uses a stacking only on the image whose history has its key, else warns and drops it", () =>
{
   const s = Stacking();
   const input = xml => ( { width: 100, height: 80, channelCount: 1, history: [ "ImageIntegration" ],
                            historyDetail: Q.MLRHistoryDetailFromXML( xml ), fileName: "m.xisf", subHeaders: [],
                            keywords: [ { name: "XPIXSZ", value: "3.76" } ] } );
   const ok = Q.MLRPlanRun( input( HistoryXML( HA_FILES, HA_WEIGHTS ) ), { pitchUm: 3.76, stacking: s } );
   assert.ok( ok.pipeline.stacking === s, "used" );
   assert.ok( !ok.warnings.some( w => /stacking log/.test( w ) ) );
   const w = HA_WEIGHTS.slice();
   w[5] = 0.61;
   const other = Q.MLRPlanRun( input( HistoryXML( HA_FILES, w ) ), { pitchUm: 3.76, stacking: s } );
   assert.ok( other.pipeline.stacking === undefined, "not used on another image" );
   assert.ok( other.warnings.some( x => /the stacking log's numbers are of another image: not used/.test( x ) ), other.warnings.join( "; " ) );
   const none = Q.MLRPlanRun( input( HistoryXML( HA_FILES, null ) ), { pitchUm: 3.76, stacking: s } );
   assert.ok( none.pipeline.stacking === undefined, "an image with no weights in its history" );
   // the key survives the icon's JSON
   const back = Q.MLRStackingFromJSON( Q.MLRStackingToJSON( s ) );
   assert.ok( Q.MLRPlanRun( input( HistoryXML( HA_FILES, HA_WEIGHTS ) ), { pitchUm: 3.76, stacking: back } ).pipeline.stacking === back );
   // the level m11b leaves the stacking out
   assert.equal( P.MLRRegressionOptions( "m11b", { stacking: s } ).stacking, null );
} );

Test( "historyCells and historyInputs: text cells as element content, flags as attributes, columns by their ids, line breaks or none; the weights", () =>
{
   for ( const options of [ {}, { compact: true }, { pathFirst: true } ] )
   {
      const d = Q.MLRHistoryDetailFromXML( HistoryXML( HA_FILES, HA_WEIGHTS, options ) );
      assert.deepEqual( Array.from( Q.MLRHistoryIntegrationFiles( d ) ), HA_FILES, JSON.stringify( options ) );
      const inputs = Q.MLRHistoryIntegrationInputs( d );
      assert.deepEqual( Array.from( inputs.files ), HA_FILES );
      assert.deepEqual( Array.from( inputs.weights ), HA_WEIGHTS );
      assert.deepEqual( Array.from( d[0].columns.images ).slice( 0, 2 ), options.pathFirst ? [ "path", "enabled" ] : [ "enabled", "path" ] );
   }
   // an entity in a path; a disabled row
   const xml = HistoryXML( [ REG + "a&b_0001_c_r.xisf", REG + "c_0002_c_r.xisf" ], [ 1, 0.5 ] )
                  .replace( '<td id="enabled" value="true"/>\n   <td id="path">Z:/QXPLANTEDQX/Astro/Session/registered/c_',
                            '<td id="enabled" value="false"/>\n   <td id="path">Z:/QXPLANTEDQX/Astro/Session/registered/c_' );
   const d = Q.MLRHistoryDetailFromXML( xml );
   assert.deepEqual( Array.from( Q.MLRHistoryIntegrationFiles( d ) ), [ REG + "a&b_0001_c_r.xisf" ] );
   // no imageData: no weights
   assert.equal( Q.MLRHistoryIntegrationInputs( Q.MLRHistoryDetailFromXML( HistoryXML( HA_FILES, null ) ) ).weights.length, 0 );
   assert.equal( Q.MLRHistoryIntegrationInputs( [] ).files.length, 0 );
} );

Test( "skyOrientationShares: the subs' headers with their weights give shares by weight; one header without a weight gives none", () =>
{
   const h = [ { PIERSIDE: "East", ROTATOR: "10", weight: 1 }, { PIERSIDE: "East", ROTATOR: "11", weight: 0.5 },
               { PIERSIDE: "West", ROTATOR: "10", weight: 0.25 } ];
   const o = P.MLRSkyOrientations( h );
   assert.deepEqual( Array.from( o.counts ), [ 2, 1 ] );
   Near( o.shares[0], 1.5/1.75, 1e-12, "the larger group's share" );
   Near( o.shares[1], 0.25/1.75, 1e-12, "the other's" );
   const f = P.MLRImageFlags( { history: [ "ImageIntegration" ], subHeaders: h } );
   assert.equal( f.mixedOrientations, true );
   Near( f.orientationShares[1], 0.25/1.75, 1e-12, "the flags carry the shares" );
   const partial = P.MLRSkyOrientations( h.map( ( q, k ) => (k === 1) ? { PIERSIDE: "East", ROTATOR: "11" } : q ) );
   assert.equal( partial.shares, null );
   const f2 = P.MLRImageFlags( { history: [ "ImageIntegration" ], subHeaders: h.map( q => ( { PIERSIDE: q.PIERSIDE, ROTATOR: q.ROTATOR } ) ) } );
   assert.ok( f2.orientationShares === undefined, "counts only, as before" );
} );

Test( "copiesShares: the copies trial's message names the shares expected by integration weight", () =>
{
   const report = { accepted: true, label: "metadata", separation: 120, sharesFrom: "weight", expectedShares: [ 0.68, 0.32 ] };
   const text = P.MLRCopiesMessage( report, [ { weight: 0.66 }, { weight: 0.34 } ], true );
   assert.ok( /shares 0\.66 : 0\.34; 0\.68 : 0\.32 expected by integration weight\)/.test( text ), text );
   const counts = P.MLRCopiesMessage( { accepted: true, label: "metadata", separation: 120 }, [ { weight: 0.66 }, { weight: 0.34 } ], true );
   assert.ok( !/expected/.test( counts ), "by counts: the M11b text" );
} );

Test( "stackingPipeline (tiltedCoreless): one orientation and a projective registration change nothing but the report's lines", () =>
{
   const scene = S.MLRSyntheticScene( S.MLRSyntheticSceneSpec( "tiltedCoreless", {} ) );
   const f = scene.scale;
   const o = {
      lengthScale: f, factor: 2, pitchUm: 3.76, sImgUm: 3.76*f, focalRatio: 7.94, obstruction: 0.45,
      vanes: { anglesDeg: [ 40.8, 130.65 ] }, fitOptions: { obstructionFromProfile: false }, fitGhost: false
   };
   const single = Object.assign( {}, Stacking(), { groups: [ { turn: 0, count: 6, share: 1, rotation: 0, rotationSd: 0.2 } ],
                                                   mixed: false } );
   const a = P.MLRRunPipeline( scene.composite, scene.width, scene.height, o );
   const b = P.MLRRunPipeline( scene.composite, scene.width, scene.height, Object.assign( {}, o, { stacking: single } ) );
   assert.equal( a.stackingReport.length, 0, "no log, no lines" );
   assert.ok( b.stackingReport.length >= 4 && /^Stacking \(WBPP log\)/.test( b.stackingReport[0] ), b.stackingReport.join( "\n" ) );
   assert.ok( a.corrected !== null && b.corrected !== null );
   let diff = 0;
   for ( let c = 0; c < a.corrected.length; ++c )
      for ( let k = 0; k < a.corrected[c].length; ++k )
         if ( a.corrected[c][k] !== b.corrected[c][k] )
            ++diff;
   assert.equal( diff, 0, "the corrected image is the same bit for bit" );
   assert.equal( JSON.stringify( a.report ), JSON.stringify( b.report ), "the same sources and fits" );
}, { slow: true } );

Test( "the history of an opened master (D298): PixInsight's text of the initial processing wraps the steps in a ProcessContainer; the integration is found all the same, and a container among the steps is seen through", () =>
{
   const inside = HistoryXML( HA_FILES, HA_WEIGHTS );
   const plain = Q.MLRHistoryIntegrationInputs( Q.MLRHistoryDetailFromXML( inside ) );
   assert.ok( plain.files.length > 0 && plain.weights.length > 0 );
   const wrapped = "<?xml version=\"1.0\"?><instance class=\"ProcessContainer\" id=\"ProcessContainer_instance\">" +
                   "<instance class=\"PixelMath\" version=\"256\"><parameter id=\"expression\" value=\"$T\"/></instance>" +
                   "<instance class=\"ProcessContainer\">" + inside + "</instance></instance>";
   const d = Q.MLRHistoryDetailFromXML( wrapped );
   assert.equal( d[0].id, "PixelMath" );
   assert.equal( d[0].parameters.expression, "$T" );
   assert.ok( d.every( q => q.id !== "ProcessContainer" ) );
   assert.equal( JSON.stringify( Q.MLRHistoryIntegrationInputs( d ) ), JSON.stringify( plain ) );
} );

const PROCESS_LOG = fs.readFileSync( path.join( ROOT, "tests", "node", "fixtures", "wbpp-process-log.txt" ), "utf8" );

/*
 * The FITS history of a master, as ImageIntegration writes it.
 */
function HistoryKeywords( weights, name )
{
   return [ { name: "HISTORY", value: "", comment: (name || "ImageIntegration") + ".numberOfImages: " + weights.length } ]
          .concat( weights.map( ( w, k ) => ( { name: "HISTORY", value: "", comment: "ImageIntegration.imageWeights_" + k + ": " + w.toExponential( 5 ) } ) ) );
}

Test( "processLog (D361): WBPP's process log is told from its log, matched by the master's name and number of frames, or by filter, exposure and number", () =>
{
   const M = o => Object.assign( { files: [], weights: [], frames: 6, filter: "H", exposureS: 600, name: "", width: 3000, height: 2000 }, o );
   const Read = o => Q.MLRStackingFromLog( PROCESS_LOG, M( o ) );
   const r = Read( {} );
   assert.ok( r.ok && r.stacking === null, "accepted without orientations: " + r.reason );
   assert.deepEqual( JSON.parse( JSON.stringify( r.processLog ) ),
                     { source: "wbppProcessLog", subs: 6, leftOut: 2, registered: 6, nights: 2, localNormalization: true, rejection: "Winsorized Sigma Clipping" } );
   const text = Q.MLRProcessLogText( r.processLog );
   assert.ok( /6 exposures of 2 nights, 2 left out; local normalization; rejection: Winsorized/.test( text ), text );
   NoPlanted( JSON.stringify( r ) + text, "the process log's result" );
   // the name of the file, whatever the image's filter is called, cropped or drizzled
   for ( const name of [ "masterLight_BIN-1_3000x2000_EXPOSURE-600.00s_FILTER-H_mono.xisf", "Z:/QXPLANTEDQX/masterLight_BIN-1_3000x2000_EXPOSURE-600.00s_FILTER-H_mono_autocrop.xisf",
                         "masterLight_BIN-1_3000x2000_EXPOSURE-600.00s_FILTER-H_mono_drizzle_1x_autocrop.xisf" ] )
      assert.ok( Read( { name, filter: "", exposureS: 0, frames: 0 } ).ok, name );
   assert.ok( Read( { filter: "Ha" } ).ok, "Ha is H" );
   assert.equal( Read( { filter: "Red", exposureS: 60, frames: 12 } ).processLog.subs, 12, "a fast integration" );
   assert.equal( Read( { exposureS: 60, frames: 5 } ).processLog.subs, 5, "the other exposure of the same filter" );
   // refused, with the reason
   for ( const [ o, reason ] of [ [ { filter: "OIII" }, /of other images: it has H 600 s with 6 exposures, H 60 s with 5 exposures.*\(OIII 600 s\)/ ],
                                  [ { frames: 9 }, /another run: it has H 600 s with 6 exposures, and this image was made of 9/ ],
                                  [ { frames: 0 }, /does not say which/ ], [ { exposureS: 0, frames: 0 }, /does not say which/ ] ] )
   {
      const q = Read( o );
      assert.ok( !q.ok && q.processLog === null && reason.test( q.reason ), JSON.stringify( o ) + ": " + q.reason );
      NoPlanted( q.reason, "the reason" );
   }
   for ( const other of [ "nothing of the kind", PROCESS_LOG.replace( /INTEGRATION/g, "SOMETHING" ) ] )
      assert.ok( /is this a WBPP log/.test( Q.MLRStackingFromLog( other, M( {} ) ).reason ) );
   // (the text as the window has it)
   assert.ok( Q.MLRStackingFromLog( PROCESS_LOG.replace( /^(\*{5,} )(.*)( \*{5,})$/gm, "<b>$1<i>$2</i>$3</b>" ), M( {} ) ).ok, "with its bold and italic marks" );
} );

Test( "older masters (D361): the weights in the FITS history tie WBPP's log to an image whose history names no files, and give the plan the same key", () =>
{
   const input = { historyDetail: [], keywords: HistoryKeywords( HA_WEIGHTS ) };
   const i = Q.MLRImageIntegrationInputs( input );
   assert.deepEqual( [ i.files.length, i.frames, Array.from( i.weights ).join() ], [ 0, 6, HA_WEIGHTS.join() ] );
   const r = Q.MLRStackingFromLog( LOG, { files: i.files, weights: i.weights, filter: "HA" } );
   assert.ok( r.ok, r.reason );
   assert.equal( JSON.stringify( r.stacking ), JSON.stringify( Stacking() ), "the same as with the files' names" );
   const other = HA_WEIGHTS.slice();
   other[3] += 0.01;
   assert.ok( /another integration/.test( Q.MLRStackingFromLog( LOG, { files: [], weights: other, filter: "HA" } ).reason ) );
   assert.ok( /names no integrated files/.test( Q.MLRStackingFromLog( LOG, { files: [], weights: [ 1, 1, 1, 1, 1, 1 ], filter: "HA" } ).reason ), "equal weights say nothing" );
   // the processing history comes first; a drizzled master has the number only; a list with holes is none
   const h = Q.MLRHistoryDetailFromXML( HistoryXML( HA_FILES, HA_WEIGHTS ) );
   assert.equal( Q.MLRImageIntegrationInputs( { historyDetail: h, keywords: HistoryKeywords( [ 1, 2, 3 ] ) } ).weights.length, 6 );
   assert.equal( Q.MLRKeywordIntegrationInputs( HistoryKeywords( [ 1, 1 ], "DrizzleIntegration" ).slice( 0, 1 ) ).frames, 2 );
   assert.equal( Q.MLRKeywordIntegrationInputs( input.keywords.filter( ( k, n ) => n !== 3 ) ).weights.length, 0 );
   // the plan takes the numbers for this image, and for no other
   const plan = w => Q.MLRPlanRun( { width: 3000, height: 2000, channelCount: 1, colour: false, properties: [], history: [], historyDetail: [],
                                     keywords: [ { name: "XPIXSZ", value: "3.76" }, { name: "FOCALLEN", value: "2000" } ].concat( HistoryKeywords( w ) ) }, { stacking: r.stacking } );
   assert.ok( plan( HA_WEIGHTS ).pipeline.stacking !== undefined );
   assert.ok( plan( other ).pipeline.stacking === undefined );
} );

Test( "filter names of one letter (D362): H, O, S and N are the narrowband lines", () =>
{
   for ( const [ name, id ] of [ [ "H", "Ha" ], [ "O", "OIII" ], [ "S", "SII" ], [ "N", "NII" ], [ "o 3nm", "OIII" ], [ "R", "R" ], [ "B", "B" ] ] )
      assert.equal( Q.MLRLookupFilter( name, null ).id, id, name );
} );

// ----------------------------------------------------------------------------
// EOF MLRWBPPLog.test.js - Released 2026-12-01
// ----------------------------------------------------------------------------
