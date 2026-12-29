// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRNoSource.test.js - Released 2026-12-03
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
 * A pattern needs a source (milestone M11k, design 7.7 "A pattern needs a
 * source", D170 to D174; design 9.1's revision 8.18 table): a star fit's
 * lattice whose star fails the flux check, with no other qualifying star, no
 * bright border candidate and no patch of star removal within reach, is
 * refused (refused "noSource"), stays a candidate and is not subtracted;
 * the switch needSource; the lines; [Remove anyway]'s order; Add star's
 * warning. noSourceNever is MLRNoSourceNever.test.js; noSourceNulls is
 * tools/nebula-nulls.js (by name).
 *
 * The scene is obstructedVanes at its scale of 8 with the option
 * faintSource (R37's: the star at 0.03 of its light, the reflections at 15
 * times theirs; truth K 807.8 px), planned as tests/pi/scenes.json plans
 * obstructedVanes. "Hard" marks a test that fails with needSource false.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;

const ENTRY = JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" ) ).scenes
              .find( e => e.name === "obstructedVanes" );
const FAINT = { star: 0.03, gain: 15 };
// noSourceRefused's runs: no blind search; M11i (design 7.29): without the
// retry's third step, which fits the pattern about the star once more and
// is refused too (MLRPlaneRetry.test.js, planeRefused)
// (D339: nor the search by edges, for the same reason)
const REFUSED = { blindFits: 0, discSkyRetry: false, edgeSearch: false };

const s_scenes = new Map();
const s_runs = new Map();

function Scene( faint )
{
   const key = JSON.stringify( faint );
   if ( !s_scenes.has( key ) )
      s_scenes.set( key, S.MLRStandardScene( "obstructedVanes", { faintSource: faint } ) );
   return s_scenes.get( key );
}

/*
 * The plan of the obstructedVanes entry for a scene, its pipeline options
 * with extra merged; noRatio: the focal ratio left out.
 */
function Plan( scene, extra, noRatio )
{
   const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                   keywords: T.MLRTestKeywords( ENTRY ), properties: [], history: [] };
   const po = Object.assign( T.MLRTestPlanOptions( ENTRY, scene ), { outputs: { corrected: true, mask: null, grid: false } } );
   if ( noRatio === true )
      delete po.focalRatio;
   po.pipeline = Object.assign( {}, po.pipeline || {}, extra || {} );
   return T.MLRPlanRun( input, po );
}

/*
 * The pipeline on a faintSource scene (cached by key): { scene, options,
 * result, seconds }.
 */
function Run( key, faint, extra, noRatio, channels )
{
   if ( !s_runs.has( key ) )
   {
      const scene = Scene( faint );
      const plan = Plan( scene, extra, noRatio );
      const data = channels || scene.composite;
      const options = Object.assign( {}, plan.pipeline, { maps: P.MLRBuildMaps( data, scene.width, scene.height, plan.pipeline.factor ) } );
      const t = process.hrtime.bigint();
      const result = P.MLRRunPipeline( data, scene.width, scene.height, options );
      s_runs.set( key, { scene, options, result, data, seconds: Number( process.hrtime.bigint() - t )/1e9 } );
   }
   return s_runs.get( key );
}

const Refused = r => r.result.allLattices.filter( L => L.refused === "noSource" );
const F = ( x, d ) => (typeof x === "number" && x === x) ? x.toFixed( d === undefined ? 2 : d ) : "-";

function SameArray( a, b )
{
   if ( a.length !== b.length )
      return false;
   for ( let i = 0; i < a.length; ++i )
      if ( !Object.is( a[i], b[i] ) )
         return false;
   return true;
}

/*
 * A located result's sources and lattices as text, every number in full:
 * two runs that give the same text are the same to the last bit.
 */
function Located( located )
{
   const Lat = L => [ L.K, L.s, L.discRadius, L.epsilon, L.z, L.score, L.nullScore, L.sumZ, L.patternCentre.x, L.patternCentre.y,
                      L.accepted, (L.star !== undefined && L.star !== null) ? [ L.star.x, L.star.y ] : null ];
   return JSON.stringify( {
      sources: located.sources.map( s => [ s.id, s.method, s.x, s.y, s.sigma, s.note, s.lattices.map( Lat ) ] ),
      lattices: located.lattices.map( Lat ),
      candidates: located.candidates.map( c => [ c.kind, c.x, c.y, c.accepted, c.rejected || null, c.z ] ),
      ghosts: (located.ghostSources || []).map( g => [ g.x, g.y ] ) } );
}

// ----------------------------------------------------------------------------
// Quick: the switch, the lines and the order on made-up results
// ----------------------------------------------------------------------------

Test( "needSource: true by default; MLRRegressionOptions( \"m11j\" ) and every older level set it false below the caller's own", () =>
{
   assert.equal( P.MLRRegressionOptions( "m11j", {} ).needSource, false );
   assert.equal( P.MLRRegressionOptions( "m11j", { needSource: true } ).needSource, true, "the caller's own" );
   for ( const level of [ "m8", "m9", "m9b", "m10c", "m10d", "m10e", "m10e1", "m11b", "m11c", "m11d", "m11e", "m11f", "m11g", "m11h" ] )
      assert.equal( P.MLRRegressionOptions( level, {} ).needSource, false, level );
   // m11j names M11j's commit: M11j's own switches stay on
   const o = P.MLRRegressionOptions( "m11j", {} );
   assert.equal( o.markedVaneFew, undefined, "markedVaneFew at its default" );
   assert.equal( o.markedDiscSky, undefined, "markedDiscSky at its default" );
   assert.equal( o.nebulaRetry, undefined, "the M11g switches at their defaults" );
   assert.equal( P.MLRRegressionOptions( "m11h", {} ).markedVaneFew, false, "m11h is older than M11j" );
} );

/*
 * A made-up result with one refused pattern about the star (3803, 203), the
 * Blue master's numbers, and an unrefused candidate of lower z elsewhere.
 */
function MadeUp()
{
   const e = { star: { x: 3802.97, y: 202.52 }, ratio: 10.946, reflected: 3914.53, starFlux: 357.61, K: 14150.5, discRadius: 1020.25,
               centre: { x: 3633.68, y: 209.02 }, z: 7.2387, nullRatio: 9.516, radius: 620.6,
               others: [ { x: 3870.8, y: 739.6, ratio: 21.202 } ], limit: 2, confirmedBy: null };
   const refused = { star: { x: 3802.97, y: 202.52 }, patternCentre: e.centre, K: e.K, discRadius: e.discRadius, z: e.z, accepted: false,
                     refused: "noSource", noSource: { star: e.star, ratio: e.ratio, reflected: e.reflected, starFlux: e.starFlux },
                     perChannel: [ { accepted: true } ], score: 0.465, nullScore: 0.0489, sumZ: 325,
                     acceptance: { z: true, nullRatio: true, sum: true } };
   const second = Object.assign( {}, refused, { refused: undefined, noSource: undefined, K: 7075, z: 3.1, acceptance: { z: false } } );
   const other = { star: { x: 1430.7, y: 2476.5 }, patternCentre: { x: 1350, y: 2500 }, K: 7140.6, discRadius: 520, z: 6.10,
                   accepted: false, perChannel: [ { accepted: false } ], score: 0.2, nullScore: 0.102, sumZ: 80,
                   acceptance: { z: true, nullRatio: false, sum: true } };
   return { result: { sources: [], lattices: [], allLattices: [ refused, second, other ], located: { noSource: [ e ] }, noSource: [ e ] },
            e, refused, second, other };
}

Test( "noSourceLines (made up): the sentence with the star's whole-pixel position and the ratio to two figures; Remove anyway's sentence only when the refused pattern is the offer; none when found again, by the user's source, or with no refusal", () =>
{
   const m = MadeUp();
   const r = m.result;
   // the order: the unrefused candidate first, whatever its z
   assert.equal( P.MLRPipelineOfferCandidate( r ), m.other, "the unrefused candidate of lower z is the offer" );
   let lines = P.MLRNoSourceStatusLines( r, m.other );
   assert.deepEqual( Array.from( lines ), [ "Found a pattern about the star at (3803, 203), but that star is too faint to cause it " +
                                            "(the pattern would hold 11 times the star's light): not removed." ] );
   assert.equal( P.MLRPipelineCandidateNeed( m.other ), "its score is 2.0 times the turned pattern's; 3 is needed",
                 "the failed test named (z 6.1 passed)" );
   assert.equal( P.MLRPipelineCandidateNeed( Object.assign( {}, m.other, { z: 3.4, acceptance: { z: false } } ) ),
                 "6 or more is needed to accept it" );
   assert.equal( P.MLRPipelineCandidateNeed( Object.assign( {}, m.other, { sumZ: 4.2, acceptance: { z: true, nullRatio: true, sum: false } } ) ),
                 "its reflections add up to 4.2 sigma; 5 is needed" );
   // alone (the second lattice about the same star goes with it)
   r.allLattices = [ m.refused, m.second ];
   assert.equal( P.MLRPipelineOfferCandidate( r ), m.refused, "alone, the refused pattern (before the second lattice of its star)" );
   lines = P.MLRNoSourceStatusLines( r, P.MLRPipelineOfferCandidate( r ) );
   assert.ok( lines.length === 1 && / If you can see it in the image, enable it in the list of sources, or use Manual lattice.$/.test( lines[0] ), lines[0] );
   // the console's line
   const line = P.MLRNoSourceReportLine( m.e, "refused" );
   assert.equal( line, "Pattern not removed (no source): fitted about the star at (3803.0, 202.5); K 14150.5 px, disc 1020.3 px, " +
                       "z 7.24, 9.5 times its null. It would hold 3914.5 against the star's 357.6 (ratio 10.9, limit 2). No other " +
                       "star within 621 px qualifies (1 more failed: (3870.8, 739.6), ratio 21.2)." );
   // removed at the user's request: a source at its star
   r.sources = [ { id: "S1", x: m.e.star.x, y: m.e.star.y, lattices: [ m.refused ] } ];
   assert.equal( P.MLRNoSourceState( r, m.e ), "user" );
   assert.equal( P.MLRNoSourceStatusLines( r, null ).length, 0, "no line once removed at the user's request" );
   assert.ok( /Removed at your request\.$/.test( P.MLRNoSourceReportLine( m.e, "user" ) ) );
   r.sources = [];
   // found again without a star
   m.e.confirmedBy = { source: "S1", lattice: "L1", K: 14000, z: 8 };
   m.refused.noSource.confirmedBy = m.e.confirmedBy;
   assert.equal( P.MLRNoSourceStatusLines( r, null ).length, 0, "no line when found again" );
   assert.equal( P.MLRPipelineOfferCandidate( r ), null, "a pattern found again is not offered, nor a fit about its star" );
   assert.ok( /Found again without a star: S1, K 14000\.0 px, z 8\.00, removed\.$/.test( P.MLRNoSourceReportLine( m.e, "found" ) ) );
   // no refusal
   assert.equal( P.MLRNoSourceStatusLines( { located: { noSource: [] }, sources: [] }, null ).length, 0 );
   assert.equal( P.MLRNoSourceStatusLines( { located: null }, null ).length, 0 );
   // ratios to two figures; Add star's warning
   assert.deepEqual( [ 10.946, 41.4, 4.05, 0.0589 ].map( P.MLRNoSourceRatioText ), [ "11", "41", "4.0", "0.059" ] );
   assert.equal( P.MLRAddedStarWarning( { x: 9413.2, y: 3041.4 }, { ratio: 39.2, wouldFail: true } ),
                 "The star you added at (9413, 3041) is too faint to cause the pattern found about it (it would hold 39 times the " +
                 "star's light). Check the preview before Apply." );
   assert.equal( P.MLRAddedStarWarning( { x: 1, y: 2 }, { ratio: 0.5, wouldFail: false } ), "" );
   assert.equal( P.MLRAddedStarWarning( { x: 1, y: 2 }, null ), "" );
} );

// ----------------------------------------------------------------------------
// The scenes of design 9.1's revision 8.18 table
// ----------------------------------------------------------------------------

Test( "noSourceRefused (hard): faintSource 0.03 / 15, no blind search: the star fit's lattice passes z, the turned null and the sum, its star fails the flux check; nothing accepted, no source, the image unchanged, the pattern in allLattices refused and still in the working maps. needSource false: a source without a star, the pattern removed", () =>
{
   const on = Run( "refused", FAINT, REFUSED );
   const r = on.result;
   const refused = Refused( on );
   assert.ok( refused.length >= 1, "a refused lattice" );
   const L = refused[0];
   assert.ok( L.acceptance.z && L.acceptance.nullRatio && L.acceptance.sum, "the three lattice tests pass" );
   assert.equal( L.accepted, false );
   assert.ok( L.noSource.ratio > 2, "the flux check fails: " + L.noSource.ratio );
   assert.equal( r.lattices.length, 0, "nothing accepted" );
   assert.equal( r.sources.length, 0, "no source" );
   assert.equal( r.removal.changed, 0, "no pixel changed" );
   assert.ok( SameArray( r.corrected[0], on.data[0] ), "the corrected image equals the input" );
   assert.equal( r.located.noSourceTested, 1, "the rule's test evaluated once" );
   assert.equal( r.noSource.length, 1 );
   const e = r.noSource[0];
   const star = on.scene.truth.star;
   assert.ok( Math.hypot( e.star.x - star.x, e.star.y - star.y ) <= 2, "the entry names the star: " + F( e.star.x, 1 ) + ", " + F( e.star.y, 1 ) );
   assert.equal( e.K, L.K );
   assert.equal( e.confirmedBy, null );
   const cand = r.located.candidates.find( c => c.refused === "noSource" );
   assert.ok( cand !== undefined && cand.rejected === "flux", "the candidate's record: rejected flux, refused noSource" );
   // not subtracted: the working maps are the maps
   assert.ok( SameArray( r.located.work.mean[0], r.located.maps.mean[0] ), "the working maps still hold the pattern" );
   // needSource false: M11j's source without a star
   const off = Run( "refused-off", FAINT, Object.assign( { needSource: false }, REFUSED ) );
   assert.equal( off.result.sources.length, 1, "with needSource false: one source" );
   assert.ok( /failed the flux check/.test( off.result.sources[0].note ), off.result.sources[0].note );
   assert.equal( off.result.lattices[0].K, L.K, "the same lattice" );
   assert.ok( off.result.removal.changed > 0, "with needSource false the pattern is removed" );
   console.log( "      K " + F( L.K, 1 ) + " (truth 807.8), z " + F( L.z ) + ", " + F( L.score/L.nullScore ) + " times its null, flux ratio " +
                F( e.ratio, 3 ) + "; needSource false: " + off.result.removal.changed + " px changed; " + F( on.seconds, 1 ) + " s and " +
                F( off.seconds, 1 ) + " s" );
}, { slow: true } );

Test( "noSourceBlind: the same scene with the blind search: the star fit's lattice refused; the blind search accepts the pattern as a source without a star, K within 10 % of the refused one's, confirmedBy set, no refusal line", () =>
{
   const b = Run( "blind", FAINT, {} );
   const r = b.result;
   assert.equal( r.noSource.length, 1, "refused" );
   const e = r.noSource[0];
   assert.equal( r.sources.length, 1, "one source" );
   const src = r.sources[0];
   assert.ok( src.method !== "star", "a source without a star: " + src.method );
   const L = src.lattices[0];
   assert.ok( L.accepted && Math.abs( L.K/e.K - 1 ) <= 0.10, "K " + F( L.K, 1 ) + " against " + F( e.K, 1 ) );
   assert.ok( e.confirmedBy !== null && e.confirmedBy.source === src.id, "confirmedBy: " + JSON.stringify( e.confirmedBy ) );
   const offer = P.MLRPipelineOfferCandidate( r );
   assert.equal( P.MLRNoSourceStatusLines( r, offer ).length, 0, "no refusal line" );
   assert.ok( offer === null || P.MLRNoSourceAbout( r, offer ) === null, "the refused pattern is not offered" );
   assert.ok( /Found again without a star/.test( P.MLRNoSourceReportLine( e, P.MLRNoSourceState( r, e ) ) ) );
   console.log( "      refused K " + F( e.K, 1 ) + " z " + F( e.z ) + "; blind K " + F( L.K, 1 ) + " (" + F( 100*(L.K/807.8 - 1), 1 ) + " % from the truth) z " +
                F( L.z ) + ", source (" + F( src.x, 0 ) + ", " + F( src.y, 0 ) + "), " + r.removal.changed + " px; " + F( b.seconds, 1 ) + " s" );
}, { slow: true } );

Test( "noSourceLines: on noSourceRefused's result the status line names the star and the ratio, and says how to have it removed (it is the offer); the console's line; Add star's warning is not there", () =>
{
   const on = Run( "refused", FAINT, REFUSED );
   const r = on.result;
   const offer = P.MLRPipelineOfferCandidate( r );
   assert.ok( P.MLRNoSourceAbout( r, offer ) === r.noSource[0], "the refused pattern is the offer (no other candidate)" );
   const lines = P.MLRNoSourceStatusLines( r, offer );
   const e = r.noSource[0];
   assert.equal( lines.length, 1 );
   assert.equal( lines[0], "Found a pattern about the star at (" + e.star.x.toFixed( 0 ) + ", " + e.star.y.toFixed( 0 ) + "), but that star " +
                           "is too faint to cause it (the pattern would hold " + P.MLRNoSourceRatioText( e.ratio ) + " times the star's " +
                           "light): not removed. If you can see it in the image, enable it in the list of sources, or use Manual lattice." );
   const text = P.MLRNoSourceReportLine( e, P.MLRNoSourceState( r, e ) );
   assert.ok( /^Pattern not removed \(no source\): fitted about the star at/.test( text ), text );
   console.log( "      " + lines[0] + "\n      " + text );
}, { slow: true } );

Test( "noSourceCandidate: [Remove anyway] at the star removes the refused pattern from every channel; the offer is a lower unrefused candidate when there is one, else the refused pattern; Add star on the star is accepted as D73 with fluxCheck.wouldFail and its warning", () =>
{
   const on = Run( "refused", FAINT, REFUSED );
   const r = on.result;
   const W = on.scene.width;
   const H = on.scene.height;
   const e = r.noSource[0];
   const L = Refused( on ).reduce( ( p, q ) => (p === null || q.z > p.z) ? q : p, null );
   assert.equal( P.MLRPipelineOfferCandidate( r ), L, "alone: the refused pattern" );
   // an unrefused candidate of lower z elsewhere is offered first
   const other = Object.assign( {}, L, { refused: undefined, noSource: undefined, z: L.z - 20, star: { x: L.star.x + 200, y: L.star.y } } );
   r.allLattices.push( other );
   assert.equal( P.MLRPipelineOfferCandidate( r ), other, "an unrefused candidate of lower z first" );
   r.allLattices.pop();
   // [Remove anyway]
   const wanted = P.MLRPipelineApplyForced( r, P.MLRNewAdjust( { forced: [ [ L.star.x, L.star.y ] ] } ), W, H );
   assert.ok( wanted.length === 1 && wanted[0] === L, "the refused lattice is forced" );
   assert.equal( r.sources.length, 1 );
   const plan = P.MLRPipelineRemovalPlan( r.sources, r.lattices, W, H, 1, on.options );
   const removed = P.MLRApplyRemoval( on.data, W, H, plan, { skyModels: r.located.skyModels } );
   assert.ok( removed.changed > 0, "the pattern removed" );
   assert.equal( P.MLRNoSourceState( r, e ), "user" );
   assert.equal( P.MLRNoSourceStatusLines( r, P.MLRPipelineOfferCandidate( r ) ).length, 0, "no refusal line once removed" );
   P.MLRPipelineApplyForced( r, P.MLRNewAdjust( {} ), W, H );
   assert.equal( r.sources.length, 0, "Do not remove: back to the refusal" );
   assert.equal( P.MLRNoSourceStatusLines( r, P.MLRPipelineOfferCandidate( r ) ).length, 1 );
   // Add star on its star (D73: the flux check is reported, not a veto)
   P.MLRPipelineKeepBase( r );
   const a = P.MLRPipelineApplyMarked( on.data, W, H, r, P.MLRNewAdjust( { added: [ [ e.star.x, e.star.y ] ] } ), on.options );
   const info = a.added[0];
   assert.equal( info.status, "accepted", info.message );
   const src = r.sources.find( s => s.added === true );
   assert.ok( src !== undefined && src.fluxCheck.wouldFail === true, "fluxCheck.wouldFail" );
   assert.ok( /^The star you added at \(\d+, \d+\) is too faint to cause the pattern found about it \(it would hold [0-9.]+ times the star's light\)\. Check the preview before Apply\.$/.test( info.warning ), info.warning );
   assert.equal( P.MLRNoSourceState( r, e ), "user", "the added star's source stands at the refused star" );
   P.MLRPipelineApplyMarked( on.data, W, H, r, P.MLRNewAdjust( {} ), on.options );
   assert.equal( r.sources.length, 0, "the result as the detection left it" );
   console.log( "      forced: " + removed.changed + " px; added: K " + F( src.lattices[0].K, 1 ) + ", flux ratio " + F( src.fluxCheck.ratio, 2 ) +
                "; " + info.warning );
}, { slow: true } );

/*
 * MLRLocateSources() on a faintSource scene with a detection of our own:
 * stage 0 as the pipeline runs it, then add( candidates ) changes the list.
 */
function LocateWith( key, add, needSource )
{
   const k = key + "|" + needSource;
   if ( !s_runs.has( k ) )
   {
      const scene = Scene( FAINT );
      const plan = Plan( scene, { blindFits: 0 } );
      const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, plan.pipeline.factor );
      const stage0 = P.MLRPipelineStageZero( scene.composite, scene.width, scene.height, maps, plan.pipeline, false );
      const detection = Object.assign( {}, stage0.detection, { candidates: add( stage0.detection.candidates.slice() ) } );
      const located = P.MLRLocateSources( scene.composite, scene.width, scene.height,
                                          Object.assign( {}, plan.pipeline, { maps, imageFlags: stage0.flags, detection, needSource } ) );
      s_runs.set( k, { scene, located } );
   }
   return s_runs.get( k );
}

Test( "noSourceBorder: a bright border candidate within reach of the pattern centre keeps today's path (a source without a star, bit for bit as with needSource false); the same candidate outside the reach does not", () =>
{
   const e0 = Run( "refused", FAINT, REFUSED ).result.noSource[0];
   const reach = e0.radius + 2*2;
   const Border = ( dx, dy ) => list =>
   {
      const c = list[list.length - 1];
      return list.concat( [ Object.assign( {}, c, { x: e0.centre.x + dx, y: e0.centre.y + dy, atBorder: true, saturatedArea: 50,
                                                    flux: 1e3 } ) ] );
   };
   const near = LocateWith( "border-near", Border( 0.6*reach, 0 ), true ).located;
   const nearOff = LocateWith( "border-near", Border( 0.6*reach, 0 ), false ).located;
   assert.equal( near.noSourceTested, 1, "the rule's test evaluated" );
   assert.equal( near.noSource.length, 0, "not refused" );
   assert.equal( near.noSourceHidden.length, 1 );
   assert.equal( near.noSourceHidden[0].border.length, 1, "hidden by the border candidate" );
   assert.equal( near.sources.length, 1, "a source without a star" );
   assert.ok( /failed the flux check/.test( near.sources[0].note ) );
   assert.equal( Located( near ), Located( nearOff ), "bit for bit as with needSource false" );
   assert.ok( SameArray( near.work.mean[0], nearOff.work.mean[0] ), "the working maps" );
   const far = LocateWith( "border-far", Border( 0, -(reach + 40) ), true ).located;
   assert.equal( far.noSource.length, 1, "outside the reach: refused" );
   assert.equal( far.sources.filter( s => s.centreSeed !== "edge" ).length, 0, "no star fit's source" );
   console.log( "      reach " + F( reach, 1 ) + " px; near: " + near.sources[0].method + " at (" + F( near.sources[0].x, 0 ) + ", " +
                F( near.sources[0].y, 0 ) + "); far: refused, " + far.sources.length + " source(s) of the edge stage" );
}, { slow: true } );

/*
 * faintSource with a patch of star removal planted beside the pattern
 * centre: the scene's own star light at 0.5 of the full star, moved to
 * (150, 410) (39 px from the pattern centre, within reach), its core within
 * 4 px replaced by a flat value (0.3 of the median at 5 px).
 */
function PatchChannels()
{
   const scene = Scene( FAINT );
   const W = scene.width;
   const H = scene.height;
   const st = scene.layers.star[0];
   const sx = Math.round( scene.truth.star.x );
   const sy = Math.round( scene.truth.star.y );
   const px = 150;
   const py = 410;
   const rc = 4;
   const img = Float32Array.from( scene.composite[0] );
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         const xs = x - (px - sx);
         const ys = y - (py - sy);
         if ( xs >= 0 && ys >= 0 && xs < W && ys < H )
            img[y*W + x] += 0.5/FAINT.star*st[ys*W + xs];
      }
   const ring = [];
   for ( let y = py - rc - 2; y <= py + rc + 2; ++y )
      for ( let x = px - rc - 2; x <= px + rc + 2; ++x )
         if ( Math.abs( Math.hypot( x - px, y - py ) - (rc + 1) ) < 0.7 )
            ring.push( img[y*W + x] );
   ring.sort( ( a, b ) => a - b );
   const v = 0.3*ring[ring.length >> 1];
   for ( let y = py - rc; y <= py + rc; ++y )
      for ( let x = px - rc; x <= px + rc; ++x )
         if ( Math.hypot( x - px, y - py ) <= rc )
            img[y*W + x] = v;
   return [ img ];
}

Test( "noSourcePatch: a patch of star removal within reach (a star fitted before it, the patch's own fit not reached) keeps today's path: a source without a star, bit for bit as with needSource false", () =>
{
   const channels = PatchChannels();
   const on = Run( "patch", FAINT, { blindFits: 0 }, false, channels );
   const off = Run( "patch-off", FAINT, { blindFits: 0, needSource: false }, false, channels );
   const r = on.result;
   assert.equal( r.located.noSourceTested, 1, "the rule's test evaluated" );
   assert.equal( r.noSource.length, 0, "not refused" );
   assert.equal( r.located.noSourceHidden.length, 1 );
   assert.ok( r.located.noSourceHidden[0].patch.length === 1 && r.located.noSourceHidden[0].border.length === 0, "hidden by the patch" );
   assert.equal( r.sources.length, 1, "a source without a star" );
   assert.ok( SameArray( r.corrected[0], off.result.corrected[0] ), "the corrected image bit for bit" );
   assert.equal( JSON.stringify( r.report ), JSON.stringify( off.result.report ), "the report" );
   assert.equal( Located( r.located ), Located( off.result.located ) );
   const p = r.located.noSourceHidden[0].patch[0];
   console.log( "      patch at (" + F( p.x, 0 ) + ", " + F( p.y, 0 ) + "); source " + r.sources[0].method + " (" + F( r.sources[0].x, 0 ) + ", " +
                F( r.sources[0].y, 0 ) + "), " + r.removal.changed + " px" );
}, { slow: true } );

Test( "noSourceAssociation: tiltWide at tiltBound 0.015: the star fails by the association radius; the rule's test is not evaluated and the source is as with needSource false", () =>
{
   const sc = S.MLRStandardScene( "tiltWide", {} );
   const f = sc.scale;
   const o = { lengthScale: f, factor: 2, pitchUm: 3.76, focalRatio: sc.truth.instrument.focalRatio,
               obstruction: sc.truth.instrument.obstruction, sImgUm: 7.52*f, s: 0.65628/3.76,
               outputs: { corrected: true, mask: null }, fitDistortion: false, vanes: { anglesDeg: [ 40.0, 129.5 ] },
               tiltBound: 0.015, fitGhost: false };
   const on = P.MLRRunPipeline( sc.composite, sc.width, sc.height, o );
   const off = P.MLRRunPipeline( sc.composite, sc.width, sc.height, Object.assign( {}, o, { needSource: false } ) );
   assert.equal( on.located.noSourceTested, 0, "not evaluated" );
   assert.ok( on.located.candidates.some( c => c.rejected === "association" ), "the star fails by the association radius" );
   assert.equal( on.noSource.length, 0 );
   assert.equal( Located( on.located ), Located( off.located ), "the source as with needSource false" );
   assert.ok( SameArray( on.corrected[0], off.corrected[0] ) );
   console.log( "      source " + on.sources[0].method + " (" + on.sources[0].note + ")" );
}, { slow: true } );

Test( "noSourceRetry: faintSource at f/8.5, the plan without a ratio, discSizeRetry on, no blind search: the retry's accepted fit about the star is refused too, its options taken back; nothing accepted, the step listed as not accepted", () =>
{
   const x = Run( "retry", Object.assign( {}, FAINT, { focalRatio: 8.5 } ), { blindFits: 0, discSizeRetry: true, sizeTries: false }, true );
   const r = x.result;
   assert.ok( !(r.located.context.focalRatio > 0), "no focal ratio" );
   assert.ok( r.retry !== undefined && r.retry !== null, "the retry ran" );
   const steps = r.retry.steps.filter( s => s.refused === "noSource" );
   assert.ok( steps.length >= 1, "a retry step refused: " + JSON.stringify( r.retry.steps ) );
   assert.ok( steps.every( s => s.accepted === false ), "listed as not accepted" );
   assert.equal( r.retry.accepted, false );
   assert.equal( r.sources.length, 0, "nothing accepted" );
   assert.equal( r.removal.changed, 0 );
   assert.equal( r.located.context.exclusion, undefined, "no area left in the context" );
   const fo = r.located.context.fitOptions || {};
   assert.ok( fo.focalRatio === undefined && fo.discSizeAssumed === undefined, "the second disc size taken back" );
   assert.equal( r.noSource.length, 1, "one entry for the star" );
   assert.ok( r.located.noSourceTested >= 2, "the first pass and the retry" );
   const best = Refused( x ).reduce( ( p, q ) => (p === null || q.z > p.z) ? q : p, null );
   assert.equal( r.noSource[0].z, best.z, "the entry carries the stronger fit's numbers" );
   // D371: found by the sizes tried in the search itself, it is refused too,
   // and the size it had is forgotten
   const y = Run( "retryTries", Object.assign( {}, FAINT, { focalRatio: 8.5 } ), { blindFits: 0 }, true ).result;
   assert.ok( y.located.sizeSearch.length >= 1 && y.sources.length === 0 && y.removal.changed === 0, JSON.stringify( y.located.sizeSearch ) );
   assert.ok( y.noSource.length === 1 && (y.located.context.fitOptions || {}).focalRatio === undefined, "the size taken back" );
   console.log( "      steps " + JSON.stringify( r.retry.steps.map( s => [ s.step, s.discPerK, +s.z.toFixed( 2 ), s.accepted, s.refused || null ] ) ) +
                "; entry K " + F( r.noSource[0].K, 1 ) + " z " + F( r.noSource[0].z ) + "; " + F( x.seconds, 1 ) + " s" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRNoSource.test.js - Released 2026-12-03
