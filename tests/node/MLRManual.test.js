// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRManual.test.js - Released 2026-12-04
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
 * The manual lattice (milestone M11r; design 7.35, D227 to D244; 9.1's
 * revision 8.24 table): the rings from distances and sizes, the starting
 * sizes and the key steps, the entry and back, the drawn ghost's match
 * (quick), and the fits of rules 3 on the synthetic scenes (slow).
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const SPEC = JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" ) );

// a hand-made narrowband geometry (design 9.1: K 9000, f/8, s 0.179)
const K0 = 9000;
const N0 = 8;
const S0 = 0.179;
const R0 = K0/(2*N0);
const STAR = { x: 3000, y: 2000 };

/*
 * A reflection of ring k along an axis (dir [ 1, 0 ], ...) or a diagonal
 * ([ 1, 1 ], ...) of the hand-made pattern about c (the star unless given),
 * its drawn size R0 times f.
 */
function Refl( k, dir, f, c, o )
{
   const q = (dir[0] !== 0 && dir[1] !== 0) ? 2*k*k : k*k;
   const r = K0*P.MLRMarksT( q, (o && o.s > 0) ? o.s : S0 );
   const n = Math.hypot( dir[0], dir[1] );
   const at = c || STAR;
   return { x: at.x + r*dir[0]/n, y: at.y + r*dir[1]/n, R: R0*((f > 0) ? f : 1), ring: 0 };
}

function Ctx( o )
{
   return Object.assign( { centre: STAR, s: S0, sRange: [ 0.10, 0.27 ], pitchUm: 3.76, focalRatio: N0 }, o || {} );
}

// ----------------------------------------------------------------------------

Test( "manualRings: one reflection in ring 1 or ring 2, (1,0) with (2,0), (1,1) alone, rings 2 and 3 only, sizes +/-15 %, the middle 0.15 R off; a set ring is held; off-axis and on-star reflections are refused; one broadband reflection in ring 2 with no focal ratio is unsure", () =>
{
   const Rings = ( list, o ) => P.MLRManualRings( list, Ctx( o ) ).rings.join( "," );
   assert.equal( Rings( [ Refl( 1, [ 1, 0 ] ) ] ), "1" );
   assert.equal( Rings( [ Refl( 2, [ 0, -1 ] ) ] ), "2" );
   assert.equal( Rings( [ Refl( 1, [ 1, 0 ], 1.15 ), Refl( 2, [ 1, 0 ], 0.85 ) ] ), "1,2" );
   assert.equal( Rings( [ Refl( 1, [ 1, 1 ] ) ] ), "1" );
   assert.equal( Rings( [ Refl( 2, [ -1, 0 ], 0.85 ), Refl( 3, [ 0, 1 ], 1.15 ) ] ), "2,3" );
   assert.equal( Rings( [ Refl( 2, [ -1, 0 ], 1.15 ), Refl( 3, [ 0, 1 ], 0.85 ) ] ), "2,3" );
   // the middle 0.15 R from the star (the reference point is the star)
   const c = { x: STAR.x + 0.15*R0*0.6, y: STAR.y - 0.15*R0*0.8 };
   assert.equal( Rings( [ Refl( 1, [ 1, 0 ], 1, c ), Refl( 1, [ 0, 1 ], 1, c ) ] ), "1,1" );
   assert.equal( Rings( [ Refl( 2, [ 1, 0 ], 1, c ), Refl( 1, [ 0, -1 ], 1, c ) ] ), "2,1" );
   // a set ring is held (here against the sizes)
   const held = Refl( 1, [ 1, 0 ] );
   held.ring = 2;
   const r = P.MLRManualRings( [ held ], Ctx() );
   assert.equal( r.rings.join( "," ), "2" );
   assert.ok( Math.abs( r.K - K0*P.MLRMarksT( 1, S0 )/P.MLRMarksT( 4, S0 ) ) < 1e-6, "K as ring 2 " + r.K );
   // 20 degrees off an axis; on the star
   const a = 20*Math.PI/180;
   const d = K0*P.MLRMarksT( 1, S0 );
   const off = { x: STAR.x + d*Math.cos( a ), y: STAR.y + d*Math.sin( a ), R: R0, ring: 0 };
   const on = { x: STAR.x, y: STAR.y, R: R0, ring: 0 };
   const ro = P.MLRManualRings( [ Refl( 1, [ 1, 0 ] ), off, on ], Ctx() );
   assert.equal( JSON.stringify( ro.problems ), "[null,\"offAxis\",\"offAxis\"]" );
   assert.equal( ro.rings.join( "," ), "1,0,0" );
   // broadband, one reflection in ring 2, no focal ratio: unsure
   const bb = P.MLRManualRings( [ Refl( 2, [ 1, 0 ] ) ], Ctx( { s: 0, focalRatio: 0 } ) );
   assert.ok( bb.unsure === true, JSON.stringify( bb ) );
   // narrowband with the focal ratio: sure, and the size ratio about 1
   const nb = P.MLRManualRings( [ Refl( 1, [ 1, 0 ] ), Refl( 1, [ 0, 1 ] ) ], Ctx() );
   assert.ok( nb.unsure === false && Math.abs( nb.sizeRatio - 1 ) < 1e-9 && Math.abs( nb.K/K0 - 1 ) < 1e-9, JSON.stringify( nb ) );
} );

Test( "manualGhostScale (quick): a ghost drawn at 0.5, 1 and 2 times the reflections' size changes nothing of the rings (the ghost never enters them)", () =>
{
   const list = [ Refl( 1, [ 1, 0 ], 1.1 ), Refl( 2, [ 0, 1 ], 0.9 ) ];
   const a = JSON.stringify( P.MLRManualRings( list, Ctx() ) );
   for ( const f of [ 0.5, 1, 2 ] )
   {
      const entry = P.MLRManualEntry( { star: STAR, reflections: list, ghost: { x: STAR.x, y: STAR.y, R: f*R0, hole: 0 },
                                        optic: "reflector", vanes: true } );
      const back = P.MLRManualFromEntry( entry, null, null );
      assert.equal( JSON.stringify( P.MLRManualRings( back.reflections, Ctx() ) ), a, "ghost " + f );
   }
} );

Test( "manualStart: the first reflection's size from the click's distance as ring 1, with and without a focal ratio, at most the distance / 2.2; a second takes the first's; the ghost the reflections' mean, else a sixth of the star's distance to the edge; a refractor has no hole", () =>
{
   const click = Refl( 1, [ 1, 0 ] );
   const base = { click, star: STAR, reflections: [], optic: "reflector", hole: 0, s: S0, sRange: [ 0.10, 0.27 ], pitchUm: 3.76,
                  focalRatio: N0, width: 6000, height: 4000 };
   const a = P.MLRManualStartSize( "reflection", base );
   assert.ok( Math.abs( a.R/R0 - 1 ) < 1e-9 && Math.abs( a.hole/a.R - 0.45 ) < 1e-9, JSON.stringify( a ) );
   const b = P.MLRManualStartSize( "reflection", Object.assign( {}, base, { focalRatio: 0 } ) );
   const dist = K0*P.MLRMarksT( 1, S0 );
   assert.ok( Math.abs( b.R - Math.min( 0.075*K0, dist/2.2 ) ) < 1e-6, JSON.stringify( b ) );
   // a fast focal ratio: held to the distance / 2.2
   const c = P.MLRManualStartSize( "reflection", Object.assign( {}, base, { focalRatio: 2 } ) );
   assert.ok( Math.abs( c.R - dist/2.2 ) < 1e-6, JSON.stringify( c ) );
   // the profile's hole
   assert.ok( Math.abs( P.MLRManualStartSize( "reflection", Object.assign( {}, base, { hole: 0.39 } ) ).hole/R0 - 0.39 ) < 1e-9 );
   // a second: the first's size and hole ratio
   const d = P.MLRManualStartSize( "reflection", Object.assign( {}, base, { reflections: [ { R: 300, hole: 120 } ] } ) );
   assert.equal( JSON.stringify( d ), JSON.stringify( { R: 300, hole: 120 } ) );
   // a refractor
   assert.equal( P.MLRManualStartSize( "reflection", Object.assign( {}, base, { optic: "refractor" } ) ).hole, 0 );
   // the ghost: the reflections' mean; none: a sixth of the distance to the edge, at least 20
   assert.equal( P.MLRManualStartSize( "ghost", Object.assign( {}, base, { reflections: [ { R: 300, hole: 0 }, { R: 400, hole: 0 } ] } ) ).R, 350 );
   assert.ok( Math.abs( P.MLRManualStartSize( "ghost", base ).R - 1999.5/6 ) < 1e-9 );
   assert.equal( P.MLRManualStartSize( "ghost", Object.assign( {}, base, { star: { x: 30, y: 2000 } } ) ).R, 20 );
} );

Test( "manualStep: 2 % and at least 1 px; Ctrl 1 px; hole over size kept; the hole within 0.10 to 0.70 R; a refractor's hole stays 0; the size within 4 px and a third of the diagonal", () =>
{
   const ctx = { width: 6000, height: 4000 };
   assert.equal( P.MLRManualStep( { R: 4, hole: 0 }, "size", 1, false, ctx ).R, 5 );
   assert.equal( P.MLRManualStep( { R: 4, hole: 0 }, "size", -1, false, ctx ).R, 4 );
   assert.equal( P.MLRManualStep( { R: 58, hole: 0 }, "size", 1, false, ctx ).R, 59 );
   assert.equal( P.MLRManualStep( { R: 570, hole: 0 }, "size", 1, false, ctx ).R, 581 );
   assert.equal( P.MLRManualStep( { R: 570, hole: 0 }, "size", -1, false, ctx ).R, 559 );
   assert.equal( P.MLRManualStep( { R: 570, hole: 0 }, "size", 1, true, ctx ).R, 571 );
   const h = P.MLRManualStep( { R: 500, hole: 200 }, "size", 1, false, ctx );
   assert.ok( h.R === 510 && Math.abs( h.hole/h.R - 0.4 ) < 1e-12, JSON.stringify( h ) );
   assert.equal( P.MLRManualStep( { R: 500, hole: 200 }, "hole", 1, false, ctx ).hole, 210 );
   assert.equal( P.MLRManualStep( { R: 500, hole: 200 }, "hole", -1, true, ctx ).hole, 199 );
   assert.equal( P.MLRManualStep( { R: 500, hole: 348 }, "hole", 1, false, ctx ).hole, 350 );
   assert.equal( P.MLRManualStep( { R: 500, hole: 52 }, "hole", -1, false, ctx ).hole, 50 );
   assert.equal( P.MLRManualStep( { R: 500, hole: 0 }, "hole", 1, false, ctx ).hole, 0 );
   assert.ok( Math.abs( P.MLRManualStep( { R: 2403, hole: 0 }, "size", 1, false, ctx ).R - Math.hypot( 6000, 4000 )/3 ) < 1e-9 );
} );

Test( "manualEntry: reflections and a ghost to an entry, through the adjust's JSON and back, exactly; an old entry gives circles at the fitted size and no ghost; an adjust with no entry of rules 3 writes no new field", () =>
{
   const state = { star: { x: 1530.5, y: 2565.5 }, starBy: "click",
                   reflections: [ { x: 3170.25, y: 2594, R: 271.5, hole: 118, ring: 1, ringBy: "auto" },
                                  { x: 1452, y: 876.75, R: 265, hole: 115.5, ring: 2, ringBy: "user" } ],
                   ghost: { x: 1531, y: 2566, R: 270, hole: 0 }, optic: "reflector", vanes: true, middle: null };
   const entry = P.MLRManualEntry( state );
   assert.equal( entry.rules, 3 );
   const a = P.MLRNewAdjust( { marked: [ entry ] } );
   const back = P.MLRAdjustFromJSON( P.MLRAdjustToJSON( a ) );
   const e2 = back.marked[0];
   const s2 = P.MLRManualFromEntry( e2, null, null );
   assert.equal( JSON.stringify( s2 ), JSON.stringify( state ) );
   // a refractor, no ghost, a middle, a placed star
   const st3 = Object.assign( {}, state, { optic: "refractor", vanes: false, ghost: null, middle: { x: 2300, y: 1700 }, starBy: "placed",
                                           reflections: state.reflections.map( q => Object.assign( {}, q, { hole: 0 } ) ) } );
   const e3 = P.MLRAdjustFromJSON( P.MLRAdjustToJSON( P.MLRNewAdjust( { marked: [ P.MLRManualEntry( st3 ) ] } ) ) ).marked[0];
   assert.equal( JSON.stringify( P.MLRManualFromEntry( e3, null, null ) ), JSON.stringify( st3 ) );
   // an old entry (rules 2): circles at the fitted size, its rings, no ghost
   const old = { marks: [ [ 3170, 2594, 0 ], [ 1452, 876, 2 ] ], star: [ 1530.5, 2565.5 ], starBy: "click", fit: null, rules: 2 };
   const c = P.MLRManualFromEntry( old, { R: 270, epsilon: 0.44, labels: [ [ 1, 0 ], [ 0, -2 ] ] }, { optic: "reflector" } );
   assert.ok( c.ghost === null && c.reflections.length === 2 && c.reflections[0].R === 270 &&
              Math.abs( c.reflections[0].hole - 0.44*270 ) < 1e-9, JSON.stringify( c ) );
   assert.equal( c.reflections.map( q => q.ring + q.ringBy ).join( "," ), "1auto,2user" );
   // no new field in an old adjust's JSON
   const text = P.MLRAdjustToJSON( P.MLRNewAdjust( { marked: [ old ] } ) );
   for ( const k of [ "sizes", "ringBy", "optic", "vanes", "ghost" ] )
      assert.ok( text.indexOf( "\"" + k + "\"" ) < 0, k + " in " + text );
   // a bad entry of rules 3 is refused
   assert.throws( () => P.MLRNewAdjust( { marked: [ Object.assign( {}, entry, { sizes: [ [ 10, 12 ], [ 20, 1 ] ] } ) ] } ) );
} );

Test( "manualGhostMatch: an edge 0.1 R and 5 % from the drawn ghost matches; one 0.4 R off or 30 % larger does not; of two that match, the higher z", () =>
{
   const drawn = { x: 1000, y: 800, R: 200 };
   const near = { cx: 1000 + 20, cy: 800, R0: 210, z: 9 };
   const far = { cx: 1000, cy: 800 + 80, R0: 200, z: 40 };
   const big = { cx: 1000, cy: 800, R0: 260, z: 40 };
   const near2 = { cx: 1000, cy: 800 - 10, R0: 195, z: 15 };
   assert.equal( P.MLRManualGhostMatch( [ near ], drawn ), near );
   assert.equal( P.MLRManualGhostMatch( [ far ], drawn ), null );
   assert.equal( P.MLRManualGhostMatch( [ big ], drawn ), null );
   assert.equal( P.MLRManualGhostMatch( [ near, far, big, near2 ], drawn ), near2 );
   assert.equal( P.MLRManualGhostMatch( [ near ], null ), null );
} );

Test( "manualHole: the drawn hole held to 0.30 to 0.60 and free over that range; the profile's value kept with the fit's own range", () =>
{
   const h = P.MLRManualHole( [ [ 300, 100 ], [ 280, 100 ] ], 0.39 );
   assert.ok( Math.abs( h.obstruction - (100/300 + 100/280)/2 ) < 1e-12 && JSON.stringify( h.range ) === "[0.3,0.6]", JSON.stringify( h ) );
   assert.equal( P.MLRManualHole( [ [ 300, 30 ] ], 0 ).obstruction, 0.30 );
   assert.equal( P.MLRManualHole( [ [ 300, 270 ] ], 0 ).obstruction, 0.60 );
   const p = P.MLRManualHole( [ [ 300, 117 ], [ 200, 78 ] ], 0.39 );
   assert.ok( p.fromProfile === true && p.range === null && p.obstruction === 0.39, JSON.stringify( p ) );
} );

Test( "MLRManualStarts: with sSize the starts within 20 % in s, never fewer than three", () =>
{
   const starts = [ 0.10, 0.12, 0.14, 0.16, 0.18, 0.20, 0.22, 0.24, 0.26 ].map( s => ( { K: 1000, s } ) );
   assert.equal( P.MLRManualStarts( starts, 0.18 ).map( q => q.s ).join( "," ), "0.16,0.18,0.2" );
   assert.equal( P.MLRManualStarts( starts, 0.40 ).map( q => q.s ).join( "," ), "0.22,0.24,0.26" );
   assert.equal( P.MLRManualStarts( starts, 0 ).length, 9 );
} );

Test( "the level m11p: manualSizes, manualGhost and profileVanes false at it and every older level; the caller's own kept", () =>
{
   for ( const level of [ "m11p", "m11o", "m11c", "m9" ] )
   {
      const o = P.MLRRegressionOptions( level, {} );
      assert.ok( o.manualSizes === false && o.manualGhost === false && o.profileVanes === false, level );
   }
   assert.equal( P.MLRRegressionOptions( "m11p", { manualGhost: true } ).manualGhost, true );
   assert.equal( P.MLRRegressionOptions( "m11p", {} ).analysis, undefined );
   assert.equal( P.MLRRegressionOptions( "m11o", {} ).analysis.fineEdges, false );
} );

// ----------------------------------------------------------------------------
// the fits (slow)

const s_cache = {};

/*
 * The detection of a scene of tests/pi/scenes.json as the dialog runs it;
 * sceneName: another standard scene drawn with that entry's keywords and
 * plan (the null scene with the window's).
 */
function Detect( name, planExtra, sceneName )
{
   const key = name + JSON.stringify( planExtra || {} ) + (sceneName || "");
   if ( s_cache[key] === undefined )
   {
      const entry = SPEC.scenes.find( e => e.name === name );
      const scene = S.MLRStandardScene( sceneName || entry.name, entry.options );
      const input = { width: scene.width, height: scene.height, channelCount: scene.channelCount,
                      keywords: T.MLRTestKeywords( entry ), properties: [], history: [] };
      const plan = T.MLRPlanRun( input, Object.assign( T.MLRTestPlanOptions( entry, scene ),
                                                     { outputs: { corrected: false, mask: null, grid: false } } ) );
      const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, plan.pipeline.factor );
      const result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, Object.assign( {}, plan.pipeline, { maps }, planExtra || {} ) );
      P.MLRPipelineKeepBase( result );
      s_cache[key] = { scene, plan, maps, result, report: JSON.stringify( result.report ), extra: planExtra || {} };
   }
   return s_cache[key];
}

function At( L, m, n, dx, dy )
{
   const g = P.MLRLatticeGeometry( L );
   const st = P.MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
   const p = P.MLROrderPosition( m, n, g, st.a0, st.b0 );
   return { x: L.star.x + p.x + dx, y: L.star.y + p.y + dy };
}

function Apply( d, marked, extra )
{
   return P.MLRPipelineApplyMarked( d.scene.composite, d.scene.width, d.scene.height, d.result, P.MLRNewAdjust( { marked } ),
                                    Object.assign( {}, d.plan.pipeline, { maps: d.maps }, d.extra, extra || {} ) );
}

/*
 * A manual entry on lattice L0: reflections at the orders given, moved by
 * a fraction e of the disc radius, drawn f times the disc's size and with
 * the hole given (as a fraction of the drawn size); the star at src.
 */
function Manual( L0, src, orders, e, f, o )
{
   const q = o || {};
   const R = f*L0.discRadius;
   const hole = (q.hole !== undefined) ? q.hole : L0.epsilon;
   const sg = e*L0.discRadius;
   const reflections = orders.map( ( mn, i ) =>
   {
      const p = At( L0, mn[0], mn[1], (i % 2 === 0) ? sg : -sg, (i % 2 === 0) ? -sg : sg );
      return { x: p.x, y: p.y, R, hole: hole*R, ring: 0, ringBy: "auto" };
   } );
   return P.MLRManualEntry( { star: { x: src.x, y: src.y }, starBy: "click", reflections, ghost: q.ghost || null,
                              optic: q.optic || "reflector", vanes: q.vanes !== false, middle: null } );
}

Test( "manualFit: obstructedVanes, the star and (1,0), (0,-1) drawn 0.03 R off, sizes +10 %: K within 0.5 %, centre within 2 px, disc within 2 %; forced, marked, the source replaced; the report's manual line", () =>
{
   const d = Detect( "obstructedVanes" );
   const L0 = d.result.lattices[0];
   const src = d.result.sources[0];
   const entry = Manual( L0, src, [ [ 1, 0 ], [ 0, -1 ] ], 0.03, 1.10 );
   const r = Apply( d, [ entry ] );
   assert.equal( r.entries[0].status, "fitted", JSON.stringify( r ) );
   assert.equal( d.result.sources.length, 1, "the source replaced" );
   const L = d.result.sources[0].lattices[0];
   assert.ok( L.marked === true && L.forced === true, "marked and forced" );
   assert.ok( Math.abs( L.K/L0.K - 1 ) < 0.005, "K " + L.K + " against " + L0.K );
   assert.ok( Math.hypot( L.patternCentre.x - L0.patternCentre.x, L.patternCentre.y - L0.patternCentre.y ) < 2, "centre" );
   assert.ok( Math.abs( L.discRadius/L0.discRadius - 1 ) < 0.02, "disc " + L.discRadius + " against " + L0.discRadius );
   const m = L.markedReport.manual;
   assert.ok( m !== undefined && m.rings.join( "," ) === "1,1" && m.optic === "reflector", JSON.stringify( m ) );
   // the fingerprint keeps rules 3 and the drawn sizes
   const w = r.adjust.marked[0];
   assert.ok( w.rules === 3 && w.sizes.length === 2 && w.fit !== null, JSON.stringify( w ) );
   // no entry: the detection back
   Apply( d, [] );
   assert.equal( JSON.stringify( d.result.report ), d.report );
}, { slow: true } );

Test( "manualOptic: obstructedVanes drawn as a reflector with the hole 0.10 small: the hole within 0.03 and the vanes found; window drawn as a refractor: no annulus", () =>
{
   const d = Detect( "obstructedVanes" );
   const L0 = d.result.lattices[0];
   const src = d.result.sources[0];
   const r = Apply( d, [ Manual( L0, src, [ [ 1, 0 ], [ 0, -1 ] ], 0.03, 1.0, { hole: L0.epsilon - 0.10 } ) ] );
   assert.equal( r.entries[0].status, "fitted", JSON.stringify( r ) );
   const L = d.result.sources[0].lattices[0];
   assert.ok( Math.abs( L.epsilon - L0.epsilon ) < 0.03, "hole " + L.epsilon + " against " + L0.epsilon );
   assert.ok( L.vanes !== null && L.vanes !== undefined && (L.vanes.anglesDeg || []).length > 0, "vanes " + JSON.stringify( L.vanes ) );
   Apply( d, [] );
   const w = Detect( "window" );
   const W0 = w.result.lattices[0];
   const ws = w.result.sources[0];
   const rw = Apply( w, [ Manual( W0, ws, [ [ 1, 0 ], [ -1, 0 ] ], 0.03, 1.0, { optic: "refractor", hole: 0, vanes: false } ) ] );
   assert.equal( rw.entries[0].status, "fitted", JSON.stringify( rw ) );
   const LW = w.result.sources[0].lattices[0];
   assert.ok( !(LW.epsilon > 0), "no annulus: " + LW.epsilon );
   Apply( w, [] );
}, { slow: true } );

Test( "manualGhostRemoved: windowGhost with its ghost drawn 10 % large: the drawn ghost is matched, removed at its radius, the status line names it; manualGhost false ignores it", () =>
{
   const d = Detect( "windowGhost" );
   const L0 = d.result.lattices[0];
   const src = d.result.sources[0];
   const g0 = (src.ghosts || []).find( g => g.accepted !== false ) || (src.ghosts || [])[0];
   assert.ok( g0 !== undefined, "the scene's ghost" );
   const ghost = { x: g0.centre.x, y: g0.centre.y, R: 1.10*g0.R0, hole: 0 };
   const entry = Manual( L0, src, [ [ 1, 0 ], [ -1, 0 ] ], 0.03, 1.05, { ghost, optic: "refractor", hole: 0, vanes: false } );
   const r = Apply( d, [ entry ] );
   assert.equal( r.entries[0].status, "fitted", JSON.stringify( r ) );
   const s = d.result.sources[0];
   const m = s.lattices[0].markedReport.manual;
   assert.ok( m.ghost !== null && m.ghost.matched === true, JSON.stringify( m.ghost ) );
   const dg = (s.ghosts || []).find( g => g.drawnGhost === true );
   assert.ok( dg !== undefined, "a ghost from the drawn one: " + JSON.stringify( (s.ghosts || []).map( g => [ g.R0, g.drawnGhost ] ) ) );
   assert.ok( Math.abs( dg.R0/g0.R0 - 1 ) < 0.05, "at its radius: " + dg.R0 + " against " + g0.R0 );
   const line = P.MLRCentreStatusText( s, r.adjust );
   assert.ok( /drawn by hand/.test( line ), line );
   // manualGhost false: no drawn ghost
   const r2 = Apply( d, [ entry ], { manualGhost: false } );
   assert.equal( r2.entries[0].status, "fitted" );
   assert.ok( !(d.result.sources[0].ghosts || []).some( g => g.drawnGhost === true ), "manualGhost false" );
   Apply( d, [] );
   assert.equal( JSON.stringify( d.result.report ), d.report );
}, { slow: true } );

Test( "manualBroadband: window (OSC), the star and one reflection (1,0) drawn 0.03 R off, size +10 %: fitted, K within 2 %, at most 5 starts scored, no channel the detection did not accept", () =>
{
   const d = Detect( "window" );
   const L0 = d.result.lattices[0];
   const src = d.result.sources[0];
   const r = Apply( d, [ Manual( L0, src, [ [ 1, 0 ] ], 0.03, 1.10, { optic: "refractor", hole: 0, vanes: false } ) ] );
   assert.equal( r.entries[0].status, "fitted", JSON.stringify( r ) );
   const L = d.result.sources[0].lattices[0];
   assert.ok( Math.abs( L.K/L0.K - 1 ) < 0.02, "K " + L.K + " against " + L0.K );
   assert.ok( L.markedReport.start.starts <= 5, "starts " + L.markedReport.start.starts );
   const own = L0.channelsAccepted || [ 0, 1, 2 ];
   assert.ok( (L.channelsAccepted || []).every( c => own.indexOf( c ) >= 0 ), "channels " + JSON.stringify( L.channelsAccepted ) +
              " against " + JSON.stringify( own ) );
   Apply( d, [] );
   assert.equal( JSON.stringify( d.result.report ), d.report );
}, { slow: true } );

Test( "manualNull: the null scene (the window's star, nothing planted), the star and two circles where the window's reflections lie, with and without a drawn ghost: weak, scoring under the turned pattern (the guard keeps a weak fit that stays at its marks: design 7.35, As built); the drawn ghost not measured", () =>
{
   const w = Detect( "window" );
   const W0 = w.result.lattices[0];
   const d = Detect( "window", undefined, "null" );
   const st = d.scene.truth.star;
   const o = { optic: "refractor", hole: 0, vanes: false };
   const r = Apply( d, [ Manual( W0, { x: st.x, y: st.y }, [ [ 1, 0 ], [ -1, 0 ] ], 0.03, 1.0, o ) ] );
   assert.equal( r.entries[0].status, "fitted", JSON.stringify( r.entries ) );
   const s = d.result.sources.find( q => q.marked === true );
   const L = s.lattices[0];
   assert.ok( L.markedReport.weak === true && L.markedReport.ratio < 1, "kept " + L.markedReport.kept + ", weak " +
              L.markedReport.weak + ", ratio " + L.markedReport.ratio );
   const ghost = { x: st.x, y: st.y, R: W0.discRadius, hole: 0 };
   const r2 = Apply( d, [ Manual( W0, { x: st.x, y: st.y }, [ [ 1, 0 ], [ -1, 0 ] ], 0.03, 1.0, Object.assign( { ghost }, o ) ) ] );
   const s2 = d.result.sources.find( q => q.marked === true );
   assert.ok( s2.lattices[0].markedReport.weak === true && s2.lattices[0].markedReport.ratio < 1, "with the ghost" );
   const line = P.MLRCentreStatusText( s2, r2.adjust );
   const g = (s2.ghosts || []).find( q => q.drawnGhost === true );
   assert.ok( g !== undefined && (line === "" || /not measured/.test( line )), "the drawn ghost: " + line + " " +
              JSON.stringify( (s2.ghosts || []).map( q => [ q.R0, q.drawnGhost, q.centreReflection ] ) ) );
   Apply( d, [] );
   assert.equal( JSON.stringify( d.result.report ), d.report );
}, { slow: true } );

Test( "profileVanes (pipeline): obstructedVanes run with the plan's findVanes false finds no vanes in any lattice and is still accepted; profileVanes false runs the search", () =>
{
   const d = Detect( "obstructedVanes", { findVanes: false } );
   assert.ok( d.result.lattices.length > 0 && d.result.lattices[0].accepted === true, "accepted" );
   for ( const L of d.result.allLattices )
      assert.ok( L.vanes === null || L.vanes === undefined || !(L.vanes.source === "found"), "vanes found: " + JSON.stringify( L.vanes ) );
   const e = Detect( "obstructedVanes", { findVanes: false, profileVanes: false } );
   const f = Detect( "obstructedVanes" );
   assert.equal( JSON.stringify( e.result.report ), f.report );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRManual.test.js - Released 2026-12-04
