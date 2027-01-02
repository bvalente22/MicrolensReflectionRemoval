// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRCentre.test.js - Released 2026-12-03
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
 * The centre reflection of a marked or forced pattern (milestone M11m,
 * design 7.31, revision 8.20, D182 to D186, D193; the tests of 9.1): the
 * lattice's own zero order forced with a marked pattern, the ghost fit on
 * the [Remove anyway] path, the fallback disc at the pattern's middle, the
 * box "Centre reflection" (adjust.centre), and the switches centreForced,
 * forcedGhostFit and centreFallback.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const Q = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRReflections.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const { LEVELS, EXTRA_SCENES } = require( "../../tools/check-regression.js" );

const KEYWORDS = [ [ "XPIXSZ", "60.16" ], [ "YPIXSZ", "60.16" ], [ "XBINNING", "16" ], [ "YBINNING", "16" ], [ "FILTER", "'Ha'" ] ];
const OFF = { centreForced: false, forcedGhostFit: false, centreFallback: false };

// The fixtures: entries as tests/pi/scenes.json writes them
const ENTRIES = {
   // the zero order 100 % brighter at its rim (test 4 refuses it; design
   // 9.1 named 30 %, see the design's As built (M11m))
   rim: { name: "rim", scene: "obstructed", options: { zeroRim: 1 }, keywords: KEYWORDS,
          plan: { factor: 2, pipeline: { lengthScale: 8 } } },
   // the zero order at 1 % of its brightness (edge about 1 sigma)
   faint: { name: "faint", scene: "obstructed", options: { zeroGain: 0.01 }, keywords: KEYWORDS,
            plan: { factor: 2, pipeline: { lengthScale: 8 } } },
   // a large annulus zero order, fainter at its rim (gradient -0.4)
   donut: { name: "donut", scene: "ghostDonut", options: {}, keywords: KEYWORDS,
            plan: { factor: 2, pipeline: { lengthScale: 16, vanes: { anglesDeg: [ 40.8, 130.65 ] },
                                           fitOptions: { obstructionFromProfile: false } } } },
   // a lattice under acceptance with a zero order (tools/check-regression.js)
   forced: EXTRA_SCENES.find( e => e.name === "faintSourceZero" )
};

const s_cache = {};

/*
 * A fixture detected as the session does: { entry, scene, plan, maps,
 * options, result, report (the detection's, JSON), offer (the candidate
 * [Remove anyway] takes) }.
 */
function Detect( key )
{
   if ( s_cache[key] === undefined )
   {
      const entry = ENTRIES[key];
      const scene = S.MLRStandardScene( entry.scene, entry.options );
      const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                      keywords: T.MLRTestKeywords( entry ), properties: [], history: [] };
      const plan = T.MLRPlanRun( input, Object.assign( T.MLRTestPlanOptions( entry, scene ),
                                                     { outputs: { corrected: false, mask: null, grid: false } } ) );
      const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, plan.pipeline.factor );
      const options = Object.assign( {}, plan.pipeline, { maps } );
      const result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, options );
      P.MLRPipelineKeepBase( result );
      s_cache[key] = { entry, scene, plan, maps, options, result, report: JSON.stringify( result.report ),
                       offer: P.MLRPipelineOfferCandidate( result ) };
   }
   return s_cache[key];
}

/*
 * The image position of order (m,n) of a lattice, moved by (dx, dy).
 */
function At( L, m, n, dx, dy )
{
   const g = P.MLRLatticeGeometry( L );
   const st = P.MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
   const p = P.MLROrderPosition( m, n, g, st.a0, st.b0 );
   return [ L.star.x + p.x + dx, L.star.y + p.y + dy, 0 ];
}

/*
 * The marks of the dialog on the detected pattern: orders (1,0) and (-1,0),
 * each 0.1 disc radii off its centre.
 */
function Marks( d )
{
   const src = d.result.markedBase.sources[0];
   const L = src.lattices[0];
   const e = 0.1*L.discRadius;
   return [ { marks: [ At( L, 1, 0, e, 0 ), At( L, -1, 0, -e, 0 ) ], star: [ src.x, src.y ], starBy: "auto", fit: null } ];
}

/*
 * MLRPipelineApplyMarked() under an adjust spec and extra options; returns
 * the adjust.
 */
function Apply( d, spec, extra )
{
   const adjust = P.MLRNewAdjust( spec );
   P.MLRPipelineApplyMarked( d.scene.composite, d.scene.width, d.scene.height, d.result, adjust,
                             Object.assign( {}, d.options, extra || {} ) );
   return adjust;
}

/*
 * The removal as the preview renders it: { plan, channels }.
 */
function Remove( d, adjust, extra )
{
   const plan = P.MLRPipelineRemovalPlan( d.result.sources, d.result.lattices, d.scene.width, d.scene.height, d.scene.channelCount,
                                          Object.assign( {}, d.options, extra || {}, { adjust } ) );
   const removed = P.MLRApplyRemoval( d.scene.composite, d.scene.width, d.scene.height, plan, { skyModels: d.result.located.skyModels } );
   return { plan, channels: removed.channels };
}

function Own( src )
{
   return (src.ghosts || []).find( g => g.ownZero === true ) || null;
}

/*
 * The edge step of a circle in channel 0 (MLRGhostEdgeStep(), stage B),
 * the star's core left out: polarity +1 the outer edge, -1 the hole's.
 */
function Step( d, channel, circle, polarity, src )
{
   const ls = d.plan.pipeline.lengthScale;
   return P.MLRGhostEdgeStep( channel, d.scene.width, d.scene.height, circle,
                              { band: 40/ls, lengthScale: ls, polarity, excludeCore: { x: src.x, y: src.y, r: (src.rCore || 0) + 2 } } ).step;
}

function SameArrays( a, b )
{
   if ( a.length !== b.length )
      return false;
   for ( let c = 0; c < a.length; ++c )
      for ( let k = 0; k < a[c].length; ++k )
         if ( a[c][k] !== b[c][k] && !(a[c][k] !== a[c][k] && b[c][k] !== b[c][k]) )
            return false;
   return true;
}

// ----------------------------------------------------------------------------

Test( "centreMarked (hard: centreForced): the zero order test 4 refuses is forced and removed with the marked pattern, a row of the Reflections list; with the switch off \"measured, not removed\"", () =>
{
   const d = Detect( "rim" );
   const g0 = Own( d.result.markedBase.sources[0] );
   assert.ok( g0 !== null && g0.tests.flat === false && !P.MLRAdjustGhostSelected( g0, P.MLRNewAdjust( {} ) ),
              "the detection measures the zero order and refuses it" );
   const marked = Marks( d );

   let adjust = Apply( d, { marked }, OFF );
   let src = d.result.sources.find( s => s.marked === true );
   let g = Own( src );
   assert.ok( g === null || (!P.MLRAdjustGhostSelected( g, adjust ) && g.centreReflection === undefined), "switch off: not removed" );
   assert.ok( g === null || g.note === "measured, not removed", "switch off: " + (g && g.note) );
   assert.equal( P.MLRCentreStatusText( src, adjust ), "" );

   adjust = Apply( d, { marked } );
   src = d.result.sources.find( s => s.marked === true );
   g = Own( src );
   assert.ok( g !== null && g.centreReflection === "measured" && g.forced === true && g.selected === true, "forced" );
   assert.ok( P.MLRAdjustGhostSelected( g, adjust ) && g.perChannel[0].amplitude > 0, "removed" );
   assert.ok( Math.abs( g.R0 - src.lattices[0].discRadius ) <= 0.1*src.lattices[0].discRadius, "the lattice's surface" );
   const r = Remove( d, adjust );
   assert.ok( r.plan.ghosts.some( q => q.ghost.ownZero === true && q.perChannel[0].amplitude > 0 ), "in the removal plan" );
   const items = Q.MLRReflItems( r.plan, d.result, adjust, 0 );
   const row = items.find( it => it.kind === "ghost" && it.key === P.MLRAdjustGhostKey( g ) );
   assert.ok( row !== undefined && row.key.charAt( 0 ) === "G", "its row in the Reflections list" );
   assert.ok( /^centre reflection removed \(edge [0-9.]+ sigma\)$/.test( P.MLRCentreStatusText( src, adjust ) ), P.MLRCentreStatusText( src, adjust ) );
   const lines = P.MLRCentreReportLines( d.result, adjust );
   assert.ok( lines.length === 1 && lines[0].indexOf( "measured (edge" ) > 0 && lines[0].indexOf( "removed with the marked pattern" ) > 0, lines[0] );
   assert.ok( JSON.stringify( d.result.report ).indexOf( "\"centreReflection\":\"measured\"" ) > 0, "in the report" );
}, { slow: true } );

Test( "centreRemoveAnyway (hard: forcedGhostFit): [Remove anyway] gives the forced source its ghost fit, the zero order among the ghosts and removed; with the switch off ghosts is empty", () =>
{
   const d = Detect( "forced" );
   const offer = d.offer;
   assert.ok( offer !== null, "an offer" );
   const forced = [ [ offer.star.x, offer.star.y ] ];

   let adjust = Apply( d, { forced }, OFF );
   let src = d.result.sources.find( s => s.forcedByUser === true );
   assert.ok( src !== undefined && (src.ghosts || []).length === 0, "switch off: no ghosts" );

   adjust = Apply( d, { forced } );
   src = d.result.sources.find( s => s.forcedByUser === true );
   assert.ok( src.ghosts.length > 0, "ghosts" );
   const g = Own( src );
   assert.ok( g !== null && g.forced === true && P.MLRAdjustGhostSelected( g, adjust ) && g.perChannel[0].amplitude > 0, "the zero order removed" );
   assert.ok( src.lattices[0].forced === true, "the lattice [Remove anyway] picked" );
   const r = Remove( d, adjust );
   assert.ok( r.plan.ghosts.some( q => q.ghost === g || (q.ghost.ownZero === true && q.perChannel[0].amplitude > 0) ), "in the removal plan" );
   const lines = P.MLRCentreReportLines( d.result, adjust );
   assert.ok( lines.some( l => l.indexOf( "removed with the pattern removed at your request" ) > 0 ), JSON.stringify( lines ) );

   // idempotent: a second call re-uses the fit
   const before = JSON.stringify( d.result.report );
   const again = P.MLRPipelineApplyCentre( d.scene.composite, d.scene.width, d.scene.height, d.result, adjust, d.options );
   assert.equal( again.fitted, 0 );
   assert.equal( JSON.stringify( d.result.report ), before );
}, { slow: true } );

Test( "centreFallback (hard: centreFallback): with the zero order's own component set aside, the lattice's own disc at the pattern's middle; its steps near the drawn ones, the gradient's sign right, the outer line down by half", () =>
{
   const d = Detect( "donut" );
   const id = d.result.markedBase.sources[0].id;
   const spec = { centre: { [id]: 1 } };

   let adjust = Apply( d, spec, Object.assign( {}, { centreSetAside: true, centreFallback: false } ) );
   let src = d.result.sources.find( s => s.id === id );
   assert.equal( P.MLRCentreGhost( src ), null, "switch off: no centre reflection" );

   adjust = Apply( d, spec, { centreSetAside: true } );
   src = d.result.sources.find( s => s.id === id );
   const L = src.lattices[0];
   const g = P.MLRCentreGhost( src );
   assert.ok( g !== null && g.centreReflection === "fallback" && g.forced === true && P.MLRAdjustGhostSelected( g, adjust ), "the fallback, removed" );
   assert.ok( Math.abs( g.R0 - L.discRadius ) < 1e-9 && Math.abs( g.centre.x - L.patternCentre.x ) < 1e-9 &&
              Math.abs( g.centre.y - L.patternCentre.y ) < 1e-9, "the lattice's own disc at the pattern's middle" );

   const t = d.scene.truth.components.find( c => c.part === "zero" );
   const A = t.amplitude[0];
   const gR = t.gradient;
   const rimDrawn = A*(1 + gR/2);
   const holeDrawn = A*(1 - gR/2);
   const pc = g.perChannel[0];
   // the hole's step within 15 % (design 9.1); the outer step within 30 %
   // and the outer line down by 0.45 or more: the fitted disc radius is
   // 0.33 px (5 px at full size) short of the drawn zero order's (As built
   // (M11m)); with the drawn geometry both steps fall within 4 %
   assert.ok( Math.abs( pc.holeStep/holeDrawn - 1 ) <= 0.15, "hole step " + pc.holeStep + " drawn " + holeDrawn );
   assert.ok( Math.abs( pc.edgeStep/rimDrawn - 1 ) <= 0.30, "outer step " + pc.edgeStep + " drawn " + rimDrawn );
   assert.ok( g.gradient < 0 && gR < 0, "the gradient's sign: " + g.gradient );

   const r = Remove( d, adjust );
   const circle = { cx: t.centre.x, cy: t.centre.y, R: t.R0[0], edgeWidth: pc.edgeWidth };
   const before = Step( d, d.scene.composite[0], circle, 1, src );
   const after = Step( d, r.channels[0], circle, 1, src );
   assert.ok( before > 0 && Math.abs( after ) <= 0.55*before, "the outer line " + before + " -> " + after );
   const hole = Object.assign( {}, circle, { R: t.holeRadius[0] } );
   const hb = Step( d, d.scene.composite[0], hole, -1, src );
   const ha = Step( d, r.channels[0], hole, -1, src );
   assert.ok( Math.abs( ha ) <= 0.5*Math.abs( hb ), "the hole's line " + hb + " -> " + ha );
   assert.ok( /measured on the pattern's own disc/.test( P.MLRCentreStatusText( src, adjust ) ) );
}, { slow: true } );

Test( "centreFaint: a zero order at 1 sigma is listed \"not measured\" and not removed; with adjust.centre 1 drawn at the brightest class's amplitude", () =>
{
   const d = Detect( "faint" );
   const marked = Marks( d );
   let adjust = Apply( d, { marked }, { centreSetAside: true } );
   let src = d.result.sources.find( s => s.marked === true );
   const g = P.MLRCentreGhost( src );
   assert.ok( g !== null && g.centreReflection === "faint" && g.note === "not measured", "faint: " + (g && g.note) );
   assert.ok( g.edgeZ < 3, "under MLR_CENTRE_MIN_Z: " + g.edgeZ );
   assert.ok( !P.MLRAdjustGhostSelected( g, adjust ), "not removed" );
   assert.ok( /too faint to measure/.test( P.MLRCentreStatusText( src, adjust ) ) );
   const nominal = g.centreNominal[0];
   const top = Math.max( ...src.lattices[0].perChannel.find( p => p.channel === 0 ).amplitudes );
   assert.ok( nominal > 0 && Math.abs( nominal - top ) <= 1e-12*top, "the brightest class: " + nominal + " " + top );
   const without = Remove( d, adjust );

   adjust = Apply( d, { marked, centre: { [src.id]: 1 } }, { centreSetAside: true } );
   src = d.result.sources.find( s => s.marked === true );
   const g1 = P.MLRCentreGhost( src );
   assert.ok( P.MLRAdjustGhostSelected( g1, adjust ) && P.MLRAdjustCentreNominal( g1, adjust ), "ticked: drawn" );
   const withBox = Remove( d, adjust );
   const e = withBox.plan.ghosts.find( q => q.ghost.ownZero === true );
   assert.ok( e !== undefined && e.perChannel[0].amplitude === nominal, "at the nominal amplitude" );
   let most = 0;
   for ( let k = 0; k < without.channels[0].length; ++k )
      most = Math.max( most, without.channels[0][k] - withBox.channels[0][k] );
   assert.ok( most > 0.9*nominal && most < 1.1*nominal, "drawn flat at " + nominal + ": " + most );
   assert.ok( /drawn like the pattern's reflections/.test( P.MLRCentreStatusText( src, adjust ) ) );
}, { slow: true } );

Test( "centreBox: an accepted lattice whose zero order test 4 refuses: adjust.centre absent as M11l, 1 forced and removed, 0 on a marked lattice not removed; the JSON round-trips and an empty map is not written", () =>
{
   const d = Detect( "rim" );
   const id = d.result.markedBase.sources[0].id;

   let adjust = Apply( d, {} );
   assert.equal( JSON.stringify( d.result.report ), d.report, "absent: the detection" );
   let src = d.result.sources.find( s => s.id === id );
   assert.ok( !P.MLRCentreBoxShown( src, adjust ), "the box shows the automatic rule: unticked" );

   adjust = Apply( d, { centre: { [id]: 1 } } );
   src = d.result.sources.find( s => s.id === id );
   let g = P.MLRCentreGhost( src );
   assert.ok( g !== null && g.forced === true && P.MLRAdjustGhostSelected( g, adjust ) && g.perChannel[0].amplitude > 0, "1: removed" );
   assert.ok( P.MLRCentreBoxShown( src, adjust ) );
   const lines = P.MLRCentreReportLines( d.result, adjust );
   assert.ok( lines.length === 1 && /the box ticked$/.test( lines[0] ), lines[0] );

   adjust = Apply( d, {} );
   assert.equal( JSON.stringify( d.result.report ), d.report, "back to absent: the detection's ghosts" );

   const marked = Marks( d );
   adjust = Apply( d, { marked, centre: { [id]: 0 } } );
   src = d.result.sources.find( s => s.marked === true );
   g = Own( src );
   assert.ok( g !== null && !P.MLRAdjustGhostSelected( g, adjust ), "0: not removed" );
   assert.ok( !Remove( d, adjust ).plan.ghosts.some( q => q.ghost.ownZero === true ), "not in the removal plan" );
   assert.ok( /left in the image/.test( P.MLRCentreStatusText( src, adjust ) ) );
   assert.ok( !P.MLRCentreBoxShown( src, adjust ) );

   const a = P.MLRNewAdjust( { centre: { S2: 1, S1: 0 } } );
   const json = P.MLRAdjustToJSON( a );
   assert.ok( json.indexOf( "\"centre\":{\"S1\":0,\"S2\":1}" ) > 0, json );
   assert.equal( P.MLRAdjustToJSON( P.MLRNewAdjust( JSON.parse( json ) ) ), json );
   assert.equal( P.MLRAdjustToJSON( P.MLRNewAdjust( {} ) ).indexOf( "centre" ), -1, "an empty map is not written" );
   const b = P.MLRAdjustSetCentre( a, "S1", 1 );
   assert.equal( P.MLRAdjustCentre( b, "S1" ), 1 );
   assert.equal( P.MLRAdjustCentre( a, "S1" ), 0, "a new adjust" );
   const cleared = P.MLRAdjustSetCentre( P.MLRAdjustSetCentre( b, "S1", undefined ), "S2", null );
   assert.equal( P.MLRAdjustToJSON( cleared ).indexOf( "centre" ), -1, "cleared" );
   assert.throws( () => P.MLRNewAdjust( { centre: { S1: 2 } } ) );
}, { slow: true } );

Test( "centreGhostEdges: adjust.ghostEdges for the source decides, whatever the box says", () =>
{
   const d = Detect( "rim" );
   const marked = Marks( d );
   let adjust = Apply( d, { marked } );
   const src = d.result.sources.find( s => s.marked === true );
   const g = Own( src );
   assert.ok( g !== null && P.MLRAdjustGhostSelected( g, adjust ) );
   const other = g.R0*0.5;
   adjust = P.MLRNewAdjust( { marked, centre: { [src.id]: 1 }, ghostEdges: { [src.id]: [ other ] } } );
   assert.ok( !P.MLRAdjustGhostSelected( g, adjust ), "without the radius, the box 1: not removed" );
   assert.ok( !Remove( d, adjust ).plan.ghosts.some( q => q.ghost === g ) );
   adjust = P.MLRNewAdjust( { marked, centre: { [src.id]: 0 }, ghostEdges: { [src.id]: [ g.R0 ] } } );
   assert.ok( P.MLRAdjustGhostSelected( g, adjust ), "with the radius, the box 0: removed" );
   const e = Remove( d, adjust ).plan.ghosts.find( q => q.ghost === g );
   assert.ok( e !== undefined && e.perChannel[0].amplitude > 0 );
   assert.ok( !/left in the image/.test( P.MLRCentreStatusText( src, adjust ) ) );
}, { slow: true } );

Test( "centreOff: the marked and forced cases with the three switches false are those of MLRRegressionOptions( \"m11l\" ): no centre reflection, no forced ghost fit", () =>
{
   for ( const key of [ "rim", "forced" ] )
   {
      const d = Detect( key );
      let spec;
      if ( key === "forced" )
      {
         spec = { forced: [ [ d.offer.star.x, d.offer.star.y ] ] };
      }
      else
         spec = { marked: Marks( d ) };
      let adjust = Apply( d, spec, OFF );
      const report = JSON.stringify( d.result.report );
      const corrected = Remove( d, adjust ).channels;
      assert.equal( report.indexOf( "centreReflection" ), -1, key );
      assert.ok( d.result.sources.every( s => P.MLRCentreGhost( s ) === null ), key );
      const options = P.MLRRegressionOptions( "m11l", Object.assign( {}, d.options ) );
      adjust = P.MLRNewAdjust( spec );
      P.MLRPipelineApplyMarked( d.scene.composite, d.scene.width, d.scene.height, d.result, adjust, options );
      assert.equal( JSON.stringify( d.result.report ), report, key + ": the report" );
      assert.ok( SameArrays( Remove( d, adjust, options ).channels, corrected ), key + ": the pixels" );
      assert.equal( P.MLRCentreReportLines( d.result, adjust ).length, 0 );
   }
}, { slow: true } );

Test( "centreCached: the marked pattern's centre reflection is fitted once; twenty slider renders do not refit; the box's fit is kept", () =>
{
   const d = Detect( "rim" );
   const marked = Marks( d );
   const counters = P.MLRCentreCounters();
   d.result.markedCache = {};
   const g0 = counters.ghostFits;
   Apply( d, { marked } );
   assert.equal( counters.ghostFits - g0, 1, "one ghost fit" );
   const g1 = counters.ghostFits;
   for ( let i = 0; i < 20; ++i )
      Remove( d, P.MLRNewAdjust( { marked, latticeAmount: 0.5 + 0.05*i, ghostAmount: 1 + 0.02*i } ) );
   assert.equal( counters.ghostFits, g1, "the renders do not refit" );

   const id = d.result.markedBase.sources[0].id;
   Apply( d, {} );
   const f0 = counters.fits;
   assert.ok( P.MLRPipelineCentreNeedsFit( d.result, P.MLRNewAdjust( { centre: { [id]: 1 } } ), d.options ) );
   Apply( d, { centre: { [id]: 1 } } );
   assert.equal( counters.fits - f0, 1, "the box: one fit" );
   Apply( d, {} );
   assert.ok( !P.MLRPipelineCentreNeedsFit( d.result, P.MLRNewAdjust( { centre: { [id]: 1 } } ), d.options ), "kept" );
   Apply( d, { centre: { [id]: 1 } } );
   assert.equal( counters.fits - f0, 1, "ticked again: no fit" );
   Apply( d, {} );
}, { slow: true } );

// M11r (D240): the three switches every level before M11r sets; M11s
// (D253): and costModel "frame"; M11t (D257): and fitOptions'
// nullOwnWeights and needChannel false, last
const M11R_OFF = { manualSizes: false, manualGhost: false, profileVanes: false, costModel: "frame",
                   fitOptions: { fitTurn: false, reflectionEvidence: false, vanesFromProfile: false, vanesBeside: false, nullOwnWeights: false, needChannel: false }, sizeTries: false, brightScan: false, edgeSearch: false, jointFollows: false, sameSurfaces: false, ghostLevel: false, ghostPair: false, markedEvidence: false };

Test( "regressionM11l: MLRRegressionOptions( \"m11l\" ) (commit f2754ec) sets centreForced, forcedGhostFit and centreFallback false below the caller's own, as every older level does; check-regression's m11l level has a marked and a forced scene", () =>
{
   // (M11o, design 7.32, D204, and M11p, D212: and the analysis's
   // edgeSuggestions and fineEdges, last)
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11l" ) ),
                 JSON.stringify( Object.assign( {}, OFF, { analysis: { fineEdges: false, edgeSuggestions: false } }, M11R_OFF ) ) );
   assert.equal( P.MLRRegressionOptions( "m11l", { centreForced: true } ).centreForced, true );
   const o = { factor: 2 };
   const r = P.MLRRegressionOptions( "m11l", o );
   assert.ok( r !== o && o.centreForced === undefined, "a copy" );
   for ( const level of [ "m9", "m10c", "m11b", "m11d", "m11g", "m11i", "m11k" ] )
   {
      const q = P.MLRRegressionOptions( level );
      assert.ok( q.centreForced === false && q.forcedGhostFit === false && q.centreFallback === false, level );
   }
   assert.equal( LEVELS.m11l.rev, "f2754ec" );
   assert.ok( LEVELS.m11l.marked === true && LEVELS.m11l.forced === true );
} );

// ----------------------------------------------------------------------------
// EOF MLRCentre.test.js - Released 2026-12-03
