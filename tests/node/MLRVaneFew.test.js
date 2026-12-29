// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRVaneFew.test.js - Released 2026-12-02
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
 * The vane rule for few reflections (milestone M11j, design 7.30, D154 to
 * D158; design 9.1's revision 8.17 table): a pattern marked by hand under
 * rules 2 with at most six reflections searched takes a cross of arms seen
 * in two reflections, settled and gated (both lines together at 5 sigma,
 * each alone at 3); the switch markedVaneFew; the sentences of
 * MLRVaneRuleText().
 *
 * The synthetic scenes are tiltedCoreless at scale 8 (R36's) with the
 * options fewDiscs, noVanes, noisyBut and nebula, marked at the true (1,0)
 * and (0,-1) with the true star; the detection is kept light (two
 * candidates, no blind fit, no retries), as R36 ran it.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const LIB = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) );
const P = LIB.context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;

const TRUE_ANGLES = [ 40.8, 130.65 ];

function Apart( a, b )
{
   const d = Math.abs( ((a - b) % 180 + 180) % 180 );
   return Math.min( d, 180 - d );
}

// within tol of both true angles, in either order
function AtTrue( angles, tol )
{
   return angles.length === 2 && TRUE_ANGLES.every( t => angles.some( a => Apart( a, t ) <= tol ) );
}

const s_detected = new Map();

/*
 * A tiltedCoreless scene (options), detected lightly as R36 did (extra:
 * more detection options): { scene, options, maps, result (kept base),
 * truth (the lattice's) }.
 */
function Detected( options, transform, extra )
{
   const key = JSON.stringify( options ) + (transform ? "|t" : "") + JSON.stringify( extra || {} );
   if ( !s_detected.has( key ) )
   {
      const scene = S.MLRStandardScene( "tiltedCoreless", Object.assign( { scale: 8 }, options ) );
      if ( transform )
         transform( scene );
      const f = scene.scale;
      const o = { lengthScale: f, factor: 2, pitchUm: 3.76, sImgUm: 3.76*f, focalRatio: 7.94, obstruction: 0.45,
                  fitOptions: { obstructionFromProfile: false }, maxCandidates: 2, blindFits: 0, nebulaRetry: false,
                  secondPass: "off" };
      Object.assign( o, extra || {} );
      const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, o.factor );
      const result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, Object.assign( {}, o, { maps } ) );
      P.MLRPipelineKeepBase( result );
      const comp = scene.truth.components.find( q => q.part === "lattice" );
      s_detected.set( key, { scene, options: o, maps, result,
                             truth: { K: comp.K, s: comp.s, discRadius: comp.discRadius, patternCentre: comp.patternCentre,
                                      star: { x: scene.truth.star.x, y: scene.truth.star.y } } } );
   }
   return s_detected.get( key );
}

function At( L, m, n )
{
   const g = P.MLRLatticeGeometry( L );
   const st = P.MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
   const p = P.MLROrderPosition( m, n, g, st.a0, st.b0 );
   return [ L.star.x + p.x, L.star.y + p.y, 0 ];
}

/*
 * The pattern marked at the true (1,0) and (0,-1) (or marks) with the true star:
 * { L (the marked lattice, or null), report (its source's), counters (the
 * few rule's, this call), seconds }.
 */
function Marked( d, rules, few, marks )
{
   d.result.markedCache = {};
   const entry = Object.assign( { marks: marks || [ At( d.truth, 1, 0 ), At( d.truth, 0, -1 ) ], star: [ d.truth.star.x, d.truth.star.y ],
                                  starBy: "click", fit: null }, (rules === 2) ? { rules: 2 } : {} );
   const c0 = Object.assign( {}, P.MLRVaneFewCounters() );
   const t0 = process.hrtime.bigint();
   P.MLRPipelineApplyMarked( d.scene.composite, d.scene.width, d.scene.height, d.result, P.MLRNewAdjust( { marked: [ entry ] } ),
                             Object.assign( {}, d.options, { maps: d.maps, markedVaneFew: few } ) );
   const c1 = P.MLRVaneFewCounters();
   const src = d.result.sources.find( q => q.marked === true ) || null;
   const L = (src !== null) ? src.lattices[0] : null;
   const report = (src !== null) ? d.result.report.find( q => q.id === src.id ) : null;
   return { L, report, counters: { fits: c1.fits - c0.fits, crosses: c1.crosses - c0.crosses, passed: c1.passed - c0.passed },
            seconds: Number( process.hrtime.bigint() - t0 )/1e9 };
}

function Ratio( L )
{
   return L.score/Math.max( L.nullScore, 1e-30 );
}

function Vanes( L )
{
   return (L !== null && L.vanes !== null && L.vanes !== undefined && L.vanes.mode !== "mask") ? L.vanes.anglesDeg : null;
}

function Line( label, r )
{
   const L = r.L;
   return label + ": " + ((L === null) ? "no lattice" : "K " + L.K.toFixed( 1 ) + ", ratio " + Ratio( L ).toFixed( 2 ) + ", vanes " +
          ((Vanes( L ) !== null) ? Vanes( L ).map( a => a.toFixed( 2 ) ).join( "/" ) + " depth " + L.vanes.depth.toFixed( 2 ) :
                                   "none (" + L.vaneRule.reason + ")") +
          ((L.vaneRule !== null && L.vaneRule.few !== undefined) ?
           ", few " + L.vaneRule.few.code + " together " + L.vaneRule.few.z.toFixed( 2 ) + " alone " +
           L.vaneRule.few.alone.map( z => z.toFixed( 2 ) ).join( "/" ) + (L.vaneRule.few.reason ? " (" + L.vaneRule.few.reason + ")" : "") :
           "")) + " [" + r.seconds.toFixed( 1 ) + " s]";
}

// ----------------------------------------------------------------------------
// The switch
// ----------------------------------------------------------------------------

Test( "vaneFewOff: the automatic detection of obstructedVanes and tiltedCoreless and an entry under rules 1 never set vaneFew; markedVaneFew false sets nothing either", () =>
{
   const spec = require( "node:fs" ).readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" );
   const entry = JSON.parse( spec ).scenes.find( e => e.name === "obstructedVanes" );
   for ( const [ name, o, keywords ] of [ [ "obstructedVanes", entry.options, T.MLRTestKeywords( entry ) ], [ "tiltedCoreless", {}, null ] ] )
   {
      const scene = S.MLRStandardScene( name, o );
      const f = scene.scale;
      const options = (keywords !== null) ?
         T.MLRPlanRun( { width: scene.width, height: scene.height, channelCount: scene.channelCount, keywords, properties: [], history: [] },
                       Object.assign( T.MLRTestPlanOptions( entry, scene ), { outputs: { corrected: false, mask: null, grid: false } } ) ).pipeline :
         { lengthScale: f, factor: 2, pitchUm: 3.76, sImgUm: 3.76*f, focalRatio: 8.27, obstruction: 0.546,
           fitOptions: { obstructionFromProfile: false } };
      const c0 = P.MLRVaneFewCounters().fits;
      const maps = P.MLRBuildMaps( scene.composite, scene.width, scene.height, options.factor );
      const r = P.MLRRunPipeline( scene.composite, scene.width, scene.height, Object.assign( {}, options, { maps, markedVaneFew: true } ) );
      assert.ok( r.lattices.length > 0, name + ": detected" );
      assert.equal( P.MLRVaneFewCounters().fits, c0, name + ": the automatic fits set no vaneFew" );
      assert.ok( r.report.every( s => s.lattices.every( L => L.vaneRule === null || L.vaneRule.few === undefined ) ), name );
   }
   // rules 1 as M10's hand marking has it: two opposite first-order marks
   // (the star in the middle of the frame, so that both are in view) and the
   // filter's grating sine (rules 1 asks a second ring of a broadband image)
   const middle = Detected( {}, null, { s: 0.65628/3.76 } );
   const one = Marked( middle, 1, true, [ At( middle.truth, 1, 0 ), At( middle.truth, -1, 0 ) ] );
   assert.ok( one.L !== null, "rules 1 fitted" );
   assert.equal( one.counters.fits, 0, "an entry of rules 1 sets no vaneFew" );
   assert.ok( one.L.vaneRule === null || one.L.vaneRule.few === undefined );
   const d = Detected( { fewDiscs: 6 } );
   const off = Marked( d, 2, false );
   assert.equal( off.counters.fits, 0, "markedVaneFew false sets no vaneFew" );
   assert.ok( off.L.vaneRule === null || off.L.vaneRule.few === undefined );
   const on = Marked( d, 2, true );
   assert.ok( on.counters.fits >= 1, "rules 2 with the switch on sets vaneFew" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// The rule on synthetic scenes
// ----------------------------------------------------------------------------

Test( "vaneFewCross (hard): six in view, the noise 16 times away from (1,0) and (0,-1): off no shadows (the search's reason); on the cross within 1 degree, K within 0.5 %, the turned pattern no better", () =>
{
   const d = Detected( { fewDiscs: 6, noisyBut: { orders: [ [ 1, 0 ], [ 0, -1 ] ], factor: 16 } } );
   const off = Marked( d, 2, false );
   const on = Marked( d, 2, true );
   console.log( "      " + Line( "off", off ) + "\n      " + Line( "on", on ) );
   assert.equal( Vanes( off.L ), null, "off: no shadows" );
   assert.ok( /^no support-vane shadows found: /.test( off.L.vaneRule.reason ), off.L.vaneRule.reason );
   assert.ok( off.L.vaneRule.scan.discs <= 6 && off.L.vaneRule.scan.lines.length < 2, JSON.stringify( off.L.vaneRule.scan ) );
   assert.ok( Vanes( on.L ) !== null && AtTrue( Vanes( on.L ), 1 ), "on: " + JSON.stringify( Vanes( on.L ) ) );
   assert.equal( on.L.vanes.source, "found" );
   const few = on.L.vaneRule.few;
   assert.ok( few.passed && few.z >= 5 && few.alone.every( z => z >= 3 ), JSON.stringify( few ) );
   assert.ok( Math.abs( on.L.K/off.L.K - 1 ) <= 0.005, "K " + on.L.K + " against " + off.L.K );
   assert.ok( Ratio( on.L ) >= Ratio( off.L ), "ratio " + Ratio( on.L ) + " against " + Ratio( off.L ) );
   assert.ok( on.counters.crosses >= 1 && on.counters.passed >= 1, JSON.stringify( on.counters ) );
   // the report carries the rule's record
   const rl = on.report.lattices[0];
   assert.ok( rl.vaneRule.few !== undefined && rl.vaneRule.few.passed === true, JSON.stringify( rl.vaneRule ) );
   assert.ok( /each seen in 2 of the \d reflections in view/.test( P.MLRVaneRuleText( on.L ) ), P.MLRVaneRuleText( on.L ) );
}, { slow: true } );

Test( "vaneFewComplete (hard): three in view, a seed where the search finds one line: off the one line; on both lines within 1 degree, completed", () =>
{
   const d = Detected( { fewDiscs: 3, seed: 3 } );
   const off = Marked( d, 2, false );
   const on = Marked( d, 2, true );
   console.log( "      " + Line( "off", off ) + "\n      " + Line( "on", on ) );
   assert.ok( Vanes( off.L ) !== null && Vanes( off.L ).length === 1, "off: one line, " + JSON.stringify( Vanes( off.L ) ) );
   assert.ok( Vanes( on.L ) !== null && AtTrue( Vanes( on.L ), 1 ), "on: " + JSON.stringify( Vanes( on.L ) ) );
   assert.ok( on.L.vaneRule.few.completes === true && on.L.vaneRule.few.passed === true, JSON.stringify( on.L.vaneRule.few ) );
}, { slow: true } );

Test( "vaneFewRefused: the noise 48 times away from two reflections, one vane line only, shadows in two reflections of six: no shadows from the few rule, today's result stands; the reason and the sentence", () =>
{
   // the cross seeded and read under 5 together (at 32 times the noise it
   // passed in 4 of 4 seeds with six discs here; R36: 3 of 6 refused)
   const noisy = Marked( Detected( { fewDiscs: 6, seed: 4, noisyBut: { orders: [ [ 1, 0 ], [ 0, -1 ] ], factor: 48 } } ), 2, true );
   console.log( "      " + Line( "noise x 48", noisy ) );
   const f0 = noisy.L.vaneRule.few;
   assert.ok( f0.cross !== null && f0.passed === false && f0.z < 5, JSON.stringify( f0 ) );
   assert.equal( Vanes( noisy.L ), null, "today's result: no shadows" );
   assert.ok( /^the two lines together at z [\d.]+, below 5$/.test( f0.reason ), f0.reason );
   assert.ok( /^Dark lines at \d+° and \d+° were seen, but they are too faint to be sure of \([\d.]+σ, and 5σ are needed with so few reflections\)\. If you can see them/.test( P.MLRVaneRuleText( noisy.L ) ),
              P.MLRVaneRuleText( noisy.L ) );
   // one vane line only: no cross
   const one = Marked( Detected( { fewDiscs: 6, vaneAngles: [ 40.8 ] } ), 2, true );
   console.log( "      " + Line( "one line", one ) );
   const f1 = one.L.vaneRule.few;
   assert.ok( f1 === undefined || f1.passed !== true, JSON.stringify( f1 ) );
   const v1 = Vanes( one.L );
   assert.ok( v1 === null || (v1.length === 1 && Apart( v1[0], 40.8 ) <= 1), "today's one line or none: " + JSON.stringify( v1 ) );
   // the shadows drawn in (1,0) and (0,-1) only: farther than 1.2 disc
   // radii from them the pixels are the scene's without vanes (same seed)
   const plain = S.MLRStandardScene( "tiltedCoreless", { scale: 8, fewDiscs: 6, noVanes: true } );
   const keep = d =>
   {
      const comp = d.truth.components.find( q => q.part === "lattice" );
      const L = { K: comp.K, s: comp.s, discRadius: comp.discRadius, patternCentre: comp.patternCentre,
                  star: { x: d.truth.star.x, y: d.truth.star.y } };
      const R = 1.2*comp.discRadius;
      const c = [ At( L, 1, 0 ), At( L, 0, -1 ) ];
      for ( let y = 0; y < d.height; ++y )
         for ( let x = 0; x < d.width; ++x )
            if ( c.every( k => Math.hypot( x - k[0], y - k[1] ) > R ) )
               d.composite[0][y*d.width + x] = plain.composite[0][y*d.width + x];
   };
   const two = Marked( Detected( { fewDiscs: 6 }, keep ), 2, true );
   console.log( "      " + Line( "two of six", two ) );
   const f2 = two.L.vaneRule.few;
   if ( f2 !== undefined && f2.cross !== null && f2.passed !== true )
   {
      assert.equal( Vanes( two.L ), null, "refused: no shadows" );
      assert.ok( /together at z|alone at z|at its bound|edges/.test( f2.reason ), f2.reason );
      const t = P.MLRVaneRuleText( two.L );
      assert.ok( /^Dark lines at \d+° and \d+° were seen, but /.test( t ), t );
   }
   else
      // the cross passed both gates (R36: three of eight did): the shadows
      // stand at the true angles
      assert.ok( Vanes( two.L ) === null || AtTrue( Vanes( two.L ), 1 ), JSON.stringify( Vanes( two.L ) ) );
}, { slow: true } );

Test( "vaneFewNull (hard for the check): three and six in view without vanes, plain and with the nebula patch, four seeds each: no shadows, no cross seeded", () =>
{
   let crosses = 0;
   let scenes = 0;
   for ( const few of [ 3, 6 ] )
      for ( const nebula of [ false, true ] )
         for ( let k = 0; k < 4; ++k )
         {
            const seed = 300 + 10*few + (nebula ? 5 : 0) + k;
            const d = Detected( { fewDiscs: few, noVanes: true, nebula, seed } );
            const r = Marked( d, 2, true );
            s_detected.clear();
            ++scenes;
            crosses += r.counters.crosses;
            assert.ok( r.L !== null, "fitted" );
            assert.equal( Vanes( r.L ), null, few + (nebula ? " nebula" : " plain") + " seed " + seed + ": " + Line( "", r ) );
            assert.equal( r.counters.crosses, 0, Line( few + " seed " + seed, r ) );
         }
   console.log( "      " + scenes + " scenes, " + crosses + " crosses seeded" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// The words (D158)
// ----------------------------------------------------------------------------

function Rule( o )
{
   return Object.assign( { depth: 0, sigma: Infinity, z: 0, rendered: false, reason: "", fitted: null, source: null, scan: null }, o );
}

function Scan( o )
{
   return Object.assign( { anglesDeg: [], lines: [], zMax: 0, discs: 6, triple: false, reason: "" }, o );
}

function Few( o )
{
   return Object.assign( { discs: 6, arms: 0, lines: 0, seeds: null, cross: null, z: 0, alone: [], depth: 0, completes: false,
                           code: "noArm", how: "", reason: "", passed: false }, o );
}

// D286: the way out, on every row but the found, the filled and the three
const HAND = "If you can see them, tick Draw vanes by hand (step 3, Vanes).";
const FIT = "Press Fit from here (Geometry) to look again with the rule for few reflections.";

Test( "vaneFewText: one sentence per row of design 7.30's table; numbers carry their units; the pointers by the pattern's kind", () =>
{
   const base = { epsilon: 0.5, copies: null, marked: true, vanes: null };
   const Text = ( o, vaneRule ) => P.MLRVaneRuleText( Object.assign( {}, base, o, { vaneRule } ) );
   const rows = [
      [ "found", Text( { vanes: { anglesDeg: [ 40.8, 130.6 ], source: "found", mode: "model" } }, Rule( { rendered: true, source: "found" } ) ),
        "Vane shadows at 40.8° and 130.6° (found in the reflections)." ],
      [ "profile", Text( { vanes: { anglesDeg: [ 40.8, 130.6 ], source: "profile", mode: "model" } }, Rule( { rendered: true } ) ),
        "Vane shadows at 40.8° and 130.6° (telescope profile)." ],
      [ "few", Text( { vanes: { anglesDeg: [ 43.3, 133.2 ], source: "found", mode: "model" } },
                     Rule( { rendered: true, few: Few( { passed: true, code: "cross", seen: [ 2, 2 ], cross: [ 43.3, 133.2 ] } ) } ) ),
        "Vane shadows at 43.3° and 133.2°, each seen in 2 of the 6 reflections in view. With so few in view, check them " +
        "in the preview: Vane shadows at 0 turns them off." ],
      [ "filled", Text( { epsilon: 0 }, null ),
        "This pattern's reflections have no central hole (a refractor), so there are no vane shadows to look for." ],
      [ "copies", Text( { copies: [ { dx: 0, dy: 0 }, { dx: 5, dy: 0 } ] }, null ),
        "Vane shadows are not looked for in a pattern drawn as two copies. " + HAND ],
      [ "too few", Text( {}, Rule( { scan: Scan( { discs: 1, reason: "too few discs to search (1)" } ), few: Few( { discs: 1, code: "tooFew" } ) } ) ),
        "Too few reflections are in view to look for vane shadows (1; at least 2 are needed). " + HAND ],
      [ "no arm", Text( {}, Rule( { scan: Scan( { reason: "no arm above z 3.5" } ), few: Few( {} ) } ) ),
        "No vane shadows were found: no dark line shows across two or more of the reflections. " + HAND ],
      [ "one line", Text( {}, Rule( { scan: Scan( { reason: "strongest arm z 4.9 below 7" } ),
                                      few: Few( { code: "line", lines: 1, line: { deg: 44.2, z: 4.9, seen: 2 } } ) } ) ),
        "A dark line at 44° shows in 2 reflections, but no second line across it, so it was not taken for a vane shadow. " + HAND ],
      [ "few gate", Text( {}, Rule( { scan: Scan( {} ), tried: [ 43.3, 133.2 ],
                                      few: Few( { code: "cross", cross: [ 43.3, 133.2 ], z: 3.12, alone: [ 3.5, 4.0 ], depth: 0.3 } ) } ) ),
        "Dark lines at 43° and 133° were seen, but they are too faint to be sure of (3.1σ, and 5σ are needed with so few " +
        "reflections). " + HAND ],
      [ "today's gate", Text( {}, Rule( { scan: Scan( { discs: 9, lines: [ {}, {} ] } ), reason: "depth below 3 sigma", z: 2.4,
                                          tried: [ 43.3, 133.2 ] } ) ),
        "Dark lines at 43° and 133° were seen, but they are too faint to be sure of (2.4σ; 3σ are needed). " + HAND ],
      [ "soft edges", Text( {}, Rule( { scan: Scan( { discs: 9, lines: [ {}, {} ] } ), reason: "edges wider than twice the vane", z: 6,
                                        tried: [ 43.3, 133.2 ] } ) ),
        "Dark lines at 43° and 133° were seen, but this pattern's edges are too soft to draw shadows that thin. " + HAND ],
      [ "three vanes", Text( {}, Rule( { scan: Scan( { discs: 9, triple: true, reason: "three vanes found (not drawn)" } ) } ) ),
        "Three vane shadows 120° apart were found. Three-vane spiders are not drawn yet." ],
      [ "profile refused", Text( {}, Rule( { refused: { anglesDeg: [ 43.2, 133.3 ], z: 0.7 }, scan: Scan( { reason: "no arm above z 3.5" } ),
                                             few: Few( {} ) } ) ),
        "The telescope profile's vane angles (43° and 133°) do not show in this image. No vane shadows were found: no dark " +
        "line shows across two or more of the reflections. " + HAND ],
      [ "profile blurred (D290)", Text( { marked: false }, Rule( {
           refused: { anglesDeg: [ 40, 129.5 ], z: 3.4, reason: "edges wider than twice the vane" },
           reason: "edges wider than twice the vane", z: 3.4, scan: Scan( { discs: 17, reason: "no arm above z 3.5" } ) } ) ),
        "The telescope profile's vanes (40° and 130°) are too blurred in this image to measure: its reflections have soft " +
        "edges, as when frames taken with the camera turned (a rotator, a meridian flip) are stacked together. No vane " +
        "shadows were found: no dark line shows across three or more of the reflections. " + HAND ],
      [ "automatic, few searched", Text( { marked: false }, Rule( { scan: Scan( { discs: 5, reason: "no opposite pair passes" } ) } ) ),
        "No vane shadows were found: no dark line shows across three or more of the reflections. " + FIT + " " + HAND ],
      [ "automatic, many searched", Text( { marked: false }, Rule( { scan: Scan( { discs: 12, reason: "no arm above z 3.5" } ) } ) ),
        "No vane shadows were found: no dark line shows across three or more of the reflections. " + HAND ] ];
   for ( const [ label, got, want ] of rows )
   {
      assert.equal( got, want, label );
      // a number with a fraction carries its unit (degrees or sigma)
      assert.ok( !/\d\.\d+(?![°σ\d])/.test( got ), label + ": " + got );
      assert.ok( !/telescop[e]? (named|called)|\.fits|\.xisf|[A-Z]:\\/.test( got ), label );
   }
   // the pointer Fit from here only on an automatic pattern
   for ( const [ label, got ] of rows )
      if ( got.indexOf( FIT ) >= 0 )
         assert.ok( /automatic/.test( label ), label );
   // the angle trim of Adjust moves the angles shown
   assert.ok( /at 41\.8° and 131\.6°/.test( P.MLRVaneRuleText( Object.assign( {}, base, {
      vanes: { anglesDeg: [ 40.8, 130.6 ], source: "found", mode: "model" }, vaneRule: Rule( {} ) } ), 1 ) ) );
} );

// ----------------------------------------------------------------------------
// EOF MLRVaneFew.test.js - Released 2026-12-02
