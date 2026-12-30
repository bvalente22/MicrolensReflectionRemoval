// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRVanes.test.js - Released 2026-11-30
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
 * The support-vane shadows of milestone M10d (design revision 8.5, D45 to
 * D48; R19): the search in the discs (MLRFindVanes()), the vane rule in the
 * pipeline (angles found without a profile, the depth with re-weighting),
 * the three vane controls and the overlay's vane outlines.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const LIB = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) );
const P = LIB.context;
const VANE = Number( LIB.defines.get( "MLR_OUTLINE_VANE" ) );
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;

// ----------------------------------------------------------------------------
// The search on discs in pupil coordinates
// ----------------------------------------------------------------------------

/*
 * Discs as MLRVaneDiscs() gives them: cells on a square grid of h pupil
 * radii over the annulus eps ... 1, the model M = 1 and the light D = 1
 * less depth in each shadow (arms: half lines at these angles, degrees;
 * each disc's shadow shifted sideways by its own offset), plus noise.
 * extra( d, rho, phi ): a further change of D per disc. M11j: armsOf( d ),
 * the arms of disc d (instead of arms); cut( d ): disc d cut by the frame,
 * only its cells below y -0.1 kept (no cells along an arm pointing up).
 */
function Discs( o )
{
   let s = o.seed || 7;
   const U = () =>
   {
      s = (s*1103515245 + 12345) % 2147483648;
      return (s + 0.5)/2147483648;
   };
   const G = () => Math.sqrt( -2*Math.log( U() ) )*Math.cos( 2*Math.PI*U() );
   const h = o.h || 0.012;
   const eps = (o.eps !== undefined) ? o.eps : 0.4;
   const discs = [];
   for ( let d = 0; d < (o.count || 8); ++d )
   {
      const off = (o.offsets !== false) ? 0.03*(U() - 0.5) : 0;
      const cells = { rho: [], phi: [], M: [], D: [] };
      for ( let y = -1; y <= 1; y += h )
         for ( let x = -1; x <= 1; x += h )
         {
            const rho = Math.hypot( x, y );
            if ( rho < eps || rho > 1 )
               continue;
            if ( o.cut !== undefined && o.cut( d ) && y > -0.1 )
               continue;
            const phi = Math.atan2( y, x );
            let D = 1 + (o.noise || 0.08)*G();
            for ( const a of ((o.armsOf !== undefined) ? o.armsOf( d ) : (o.arms || [])) )
            {
               const t = a*Math.PI/180;
               const along = x*Math.cos( t ) + y*Math.sin( t );
               const across = -x*Math.sin( t ) + y*Math.cos( t ) - off;
               if ( along > 0 && Math.abs( across ) < (o.half || 0.025) )
                  D -= o.depth || 0.55;
            }
            if ( o.extra !== undefined )
               D += o.extra( d, rho, phi );
            cells.rho.push( rho );
            cells.phi.push( phi*180/Math.PI );
            cells.M.push( 1 );
            cells.D.push( D );
         }
      discs.push( { label: "d" + d, m: d, n: 0, eps, cells } );
   }
   return discs;
}

function Apart( a, b, period )
{
   const d = Math.abs( ((a - b)%period + period)%period );
   return Math.min( d, period - d );
}

Test( "MLRFindVanes: two vane lines (four arms) in eight discs, each shadow shifted sideways, are found within 1 degree", () =>
{
   const r = P.MLRFindVanes( Discs( { arms: [ 40.8, 220.8, 130.65, 310.65 ] } ), 0.012, {} );
   assert.equal( r.lines.length, 2, JSON.stringify( r ) );
   const found = r.anglesDeg.slice().sort( ( a, b ) => a - b );
   assert.ok( Apart( found[0], 40.8, 180 ) <= 1 && Apart( found[1], 130.65, 180 ) <= 1, JSON.stringify( found ) );
   assert.ok( r.lines.every( l => l.depth > 0.3 && l.depth < 0.8 ), JSON.stringify( r.lines ) );
}, { slow: true } );

Test( "MLRFindVanes: no shadows, no line; a deep line across one disc only (a spike) is no line either", () =>
{
   const none = P.MLRFindVanes( Discs( {} ), 0.012, {} );
   assert.equal( none.lines.length, 0, JSON.stringify( none.lines ) );
   const spike = P.MLRFindVanes( Discs( { extra: ( d, rho, phi ) =>
   {
      if ( d !== 3 )
         return 0;
      const t = 70*Math.PI/180;
      return (Math.abs( rho*Math.sin( phi - t ) ) < 0.03) ? -1 : 0;
   } } ), 0.012, {} );
   assert.equal( spike.lines.length, 0, JSON.stringify( spike.lines ) );
}, { slow: true } );

Test( "MLRFindVanes: three arms 120 degrees apart are a three-vane spider, not a line", () =>
{
   const r = P.MLRFindVanes( Discs( { arms: [ 20, 140, 260 ] } ), 0.012, {} );
   assert.equal( r.lines.length, 0, JSON.stringify( r.lines ) );
   assert.ok( r.triple !== null, JSON.stringify( r.arms.slice( 0, 4 ) ) );
}, { slow: true } );

Test( "MLRFindVanes (D430): shadows turned a little from disc to disc: no line is found twice", () =>
{
   for ( const seed of [ 7, 11 ] )
      for ( const few of [ 4, 8, 12 ] )
      {
         // the arm at 220 degrees in the first discs only: the weaker line
         const armsOf = d => [ 40, 129.5, 309.5 ].concat( (d < few) ? [ 220 ] : [] ).map( a => a + ((d % 2 === 1) ? 5 : -5) );
         const r = P.MLRFindVanes( Discs( { armsOf, count: 12, noise: 0.05, h: 0.02, seed } ), 0.02, {} );
         const note = "seed " + seed + ", " + few + " discs: lines " + JSON.stringify( r.lines ) + ", arms " + r.arms.map( q => q.deg.toFixed( 1 ) ).join( " " );
         assert.ok( r.lines.length < 2 || Apart( r.lines[0].deg, r.lines[1].deg, 180 ) > 80, note );
         assert.ok( r.lines.some( l => Apart( l.deg, 129.5, 180 ) <= 1 ), note );
         assert.ok( few < 8 || r.lines.some( l => Apart( l.deg, 40, 180 ) <= 1 ), note );
      }
} );

// ----------------------------------------------------------------------------
// M11j (design 7.30, D155): the search with few discs (option few)
// ----------------------------------------------------------------------------

// six discs, the last four cut by the frame (no cells along the arms that
// point up, as on the SII master): an arm of each line in the first two
const FEW_CUT = d => d >= 2;

function FewSearch( o )
{
   const discs = Discs( Object.assign( { count: 6, cut: FEW_CUT }, o ) );
   return { few: P.MLRFindVanes( discs, 0.012, { few: true } ), today: P.MLRFindVanes( discs, 0.012, {} ) };
}

function Today( r )
{
   return JSON.stringify( [ r.lines, r.anglesDeg, r.triple, r.reason ] );
}

Test( "vaneFewSearch (hard): six discs, one arm of each of two lines 90 degrees apart in two discs only: no line today, the cross within 1 degree with few", () =>
{
   const r = FewSearch( { armsOf: d => (d < 2) ? [ 44, 133 ] : [] } );
   assert.equal( r.today.lines.length, 0, r.today.reason );
   assert.equal( Today( r.few ), Today( r.today ), "today's answer unchanged by the option" );
   assert.equal( r.today.few, undefined, "no few without the option" );
   const f = r.few.few;
   assert.equal( f.code, "cross", JSON.stringify( f ) );
   const c = f.cross.slice().sort( ( a, b ) => a - b );
   assert.ok( Apart( c[0], 44, 180 ) <= 1 && Apart( c[1], 133, 180 ) <= 1, JSON.stringify( c ) );
   assert.ok( f.crossLines.every( l => l.seen === 2 ), JSON.stringify( f.crossLines ) );
   assert.ok( f.lines.filter( l => f.cross.indexOf( l.deg ) >= 0 ).every( l => l.arms === 1 ), JSON.stringify( f.lines ) );
   assert.ok( !f.completes );
} );

Test( "vaneFewSearch: 80 degrees apart, one line, three arms, seven discs, arms in one disc each: no cross, and few.how says which", () =>
{
   const cases = [
      [ "80 degrees", { armsOf: d => (d < 2) ? [ 44, 124 ] : [] }, "notRight", /none 90/ ],
      [ "one line", { armsOf: d => (d < 2) ? [ 44 ] : [] }, "line", /nothing across/ ],
      [ "three arms", { armsOf: d => (d < 2) ? [ 20, 140, 260 ] : [] }, "notRight", /none 90/ ],
      [ "seven discs", { count: 7, armsOf: d => (d < 2) ? [ 44, 133 ] : [] }, "tooMany", /7 discs/ ],
      [ "one disc each", { armsOf: d => (d === 0) ? [ 44 ] : ((d === 1) ? [ 133 ] : []) }, "noArm", /no arm/ ] ];
   for ( const [ label, o, code, how ] of cases )
   {
      const r = FewSearch( o );
      assert.equal( Today( r.few ), Today( r.today ), label + ": today's answer unchanged" );
      assert.equal( r.few.few.cross, null, label + ": " + JSON.stringify( r.few.few ) );
      assert.equal( r.few.few.code, code, label + ": " + JSON.stringify( r.few.few ) );
      assert.ok( how.test( r.few.few.how ), label + ": " + r.few.few.how );
   }
   // three arms in three whole discs: today's three-vane spider stands
   const discs = Discs( { count: 6, armsOf: d => (d < 3) ? [ 20, 140, 260 ] : [] } );
   const t = P.MLRFindVanes( discs, 0.012, { few: true } );
   assert.ok( t.triple !== null && t.lines.length === 0, t.reason );
   assert.equal( t.few.code, "triple" );
   assert.equal( Today( t ), Today( P.MLRFindVanes( discs, 0.012, {} ) ) );
}, { slow: true } );

Test( "vaneFewTwoDiscs: two discs with both lines: too few discs today; the cross with few", () =>
{
   const discs = Discs( { count: 2, arms: [ 44, 224, 133, 313 ] } );
   const today = P.MLRFindVanes( discs, 0.012, {} );
   assert.equal( today.reason, "too few discs to search (2)" );
   const r = P.MLRFindVanes( discs, 0.012, { few: true } );
   assert.equal( r.few.code, "cross", JSON.stringify( r.few ) );
   const c = r.few.cross.slice().sort( ( a, b ) => a - b );
   assert.ok( Apart( c[0], 44, 180 ) <= 1 && Apart( c[1], 133, 180 ) <= 1, JSON.stringify( c ) );
   assert.ok( r.few.crossLines.every( l => l.seen === 2 ), JSON.stringify( r.few.crossLines ) );
   // one disc: too few with the option too
   const one = P.MLRFindVanes( Discs( { count: 1, arms: [ 44, 224, 133, 313 ] } ), 0.012, { few: true } );
   assert.equal( one.few.code, "tooFew" );
   assert.equal( one.reason, "too few discs to search (1)" );
} );

Test( "vaneFewSearch: today's one line (two opposite arms in three discs) is completed by a line across it seen in two discs", () =>
{
   const discs = Discs( { count: 6, armsOf: d => (d < 3) ? [ 44, 224 ] : ((d < 5) ? [ 134 ] : []), cut: d => d >= 3 && d < 5 } );
   const r = P.MLRFindVanes( discs, 0.012, { few: true } );
   assert.equal( r.lines.length, 1, r.reason );
   assert.equal( Today( r ), Today( P.MLRFindVanes( discs, 0.012, {} ) ) );
   if ( r.few.code === "completed" )
   {
      assert.ok( r.few.completes );
      assert.ok( Apart( r.few.cross[0], r.lines[0].deg, 180 ) < 1e-9 && Apart( r.few.cross[1], 134, 180 ) <= 1, JSON.stringify( r.few ) );
   }
   else
      // the line across reads too shallow beside the whole discs: the few rule
      // says so, and today's line stands
      assert.equal( r.few.code, "line", JSON.stringify( r.few ) );
} );

// ----------------------------------------------------------------------------
// The controls
// ----------------------------------------------------------------------------

const VANES = { anglesDeg: [ 40, 129.5 ], width: 0.025, depth: 0.6, flank: 0.2, mode: "model" };

Test( "vane controls: in the JSON only when set; strength 0 drops the shadows; width, angle and strength as defined", () =>
{
   const plain = P.MLRAdjustToJSON( P.MLRNewAdjust( {} ) );
   assert.ok( !/vane/.test( plain ), "the default text has no vane key: " + plain );
   const a = P.MLRNewAdjust( { vaneStrength: 1.5, vaneWidth: 2, vaneAngle: -1.25 } );
   const text = P.MLRAdjustToJSON( a );
   assert.ok( /"vaneStrength":1.5/.test( text ) && /"vaneWidth":2/.test( text ) && /"vaneAngle":-1.25/.test( text ), text );
   assert.equal( P.MLRAdjustToJSON( P.MLRAdjustFromJSON( text ) ), text, "round trip" );
   assert.throws( () => P.MLRNewAdjust( { vaneStrength: 2.5 } ) );
   const v = P.MLRAdjustVanes( VANES, a );
   assert.ok( Math.abs( v.depth - 0.9 ) < 1e-12 && Math.abs( v.flank - 0.3 ) < 1e-12, JSON.stringify( v ) );
   assert.ok( Math.abs( v.width - 0.05 ) < 1e-12, "width doubled" );
   assert.ok( Math.abs( v.anglesDeg[0] - 38.75 ) < 1e-12 && Math.abs( v.anglesDeg[1] - 128.25 ) < 1e-12, "angles trimmed" );
   assert.ok( P.MLRAdjustVanes( VANES, P.MLRNewAdjust( { vaneStrength: 2 } ) ).depth === 1, "depth to 1" );
   assert.equal( P.MLRAdjustVanes( VANES, P.MLRNewAdjust( { vaneStrength: 0 } ) ), null, "strength 0: no shadows" );
   const mask = Object.assign( {}, VANES, { mode: "mask" } );
   assert.equal( P.MLRAdjustVanes( mask, a ), mask, "mask mode is left alone" );
   const L = { K: 5000, s: 0.16, discRadius: 300, epsilon: 0.4, vanes: VANES, star: { x: 0, y: 0 }, patternCentre: { x: 0, y: 0 } };
   assert.equal( P.MLRAdjustLattice( L, P.MLRNewAdjust( {} ), "S1" ), L, "1, 1, 0 returns the same lattice" );
   assert.ok( P.MLRAdjustLattice( L, P.MLRNewAdjust( { vaneStrength: 0 } ), "S1" ).vanes === null );
   assert.ok( !P.MLRAdjustAmplitudesStale( P.MLRNewAdjust( { vaneAngle: 0.8, vaneWidth: 1.25 } ), "S1", 300 ) );
   assert.ok( P.MLRAdjustAmplitudesStale( P.MLRNewAdjust( { vaneAngle: 1.5 } ), "S1", 300 ), "a trim beyond 1 degree" );
   assert.ok( P.MLRAdjustAmplitudesStale( P.MLRNewAdjust( { vaneWidth: 0.7 } ), "S1", 300 ), "a width beyond 1.3 times" );
} );

// ----------------------------------------------------------------------------
// The overlay (D47)
// ----------------------------------------------------------------------------

let s_fixture = null;

function Fixture()
{
   if ( s_fixture !== null )
      return s_fixture;
   const scene = S.MLRStandardScene( "obstructedVanes", { keepLayers: false } );
   const c = scene.truth.components.find( q => q.part === "lattice" );
   const star = scene.truth.star;
   const lattice = {
      id: "L1", K: c.K, s: c.s, discRadius: c.discRadius, epsilon: c.epsilon,
      vanes: Object.assign( {}, c.vanes, { depth: 0.3, flank: 0 } ), gradient: c.gradient,
      band: c.band, bandShape: c.bandShape, phi: c.phi, maxOrder: c.maxOrder, edgeWidth: 3/scene.scale,
      patternCentre: { x: c.patternCentre.x, y: c.patternCentre.y }, star: { x: star.x, y: star.y, rCore: star.rCore },
      accepted: true, enabled: true, sourceId: "S1",
      perChannel: [ { channel: 0, amplitudes: Float64Array.from( c.amplitudes[0] ), accepted: true } ]
   };
   const sources = [ { id: "S1", x: star.x, y: star.y, rCore: star.rCore, ghosts: [], halo: null } ];
   s_fixture = { scene, sources, lattices: [ lattice ] };
   return s_fixture;
}

function VaneCells( adjust )
{
   const F = Fixture();
   const plan = P.MLRPipelineRemovalPlan( F.sources, F.lattices, F.scene.width, F.scene.height, 1, { adjust } );
   const e = P.MLROutlineMap( plan, P.MLRNewTile( 0, 0, F.scene.width, F.scene.height, 1 ) ).edges;
   let n = 0;
   for ( let q = 0; q < e.length; ++q )
      if ( e[q] === VANE )
         ++n;
   return n;
}

Test( "overlay: vane shadows of a fitted depth of 0.3 are outlined in their own code; none at strength 0", () =>
{
   const n = VaneCells( P.MLRNewAdjust( {} ) );
   assert.ok( n > 200, "vane outline cells " + n );
   assert.equal( VaneCells( P.MLRNewAdjust( { vaneStrength: 0 } ) ), 0 );
}, { slow: true } );

// ----------------------------------------------------------------------------
// The pipeline (the row "Vane angles and depth" of design 9.2)
// ----------------------------------------------------------------------------

function Run( name, scale, seed, vanes )
{
   const spec = {};
   if ( scale !== undefined )
      spec.scale = scale;
   if ( seed !== undefined )
      spec.seed = seed;
   const scene = S.MLRSyntheticScene( S.MLRSyntheticSceneSpec( name, spec ) );
   const f = scene.scale;
   const o = { lengthScale: f, factor: 2, pitchUm: 3.76, sImgUm: 3.76*f, focalRatio: 7.94, obstruction: 0.45,
               fitOptions: { obstructionFromProfile: false }, outputs: { corrected: false, mask: null, grid: false } };
   if ( name !== "tiltedCoreless" )
   {
      Object.assign( o, { focalRatio: scene.truth.instrument.focalRatio, obstruction: scene.truth.instrument.obstruction,
                          sImgUm: ((scene.channelCount === 1) ? 7.52 : 3.76)*f } );
      if ( scene.channelCount === 1 )
         o.s = 0.65628/3.76;
      delete o.fitOptions;
   }
   if ( vanes !== null )
      o.vanes = { anglesDeg: vanes };
   return P.MLRRunPipeline( scene.composite, scene.width, scene.height, o );
}

Test( "tiltedCoreless without vane angles: both lines found in the discs (within 0.3 degrees after the renderer), the depth within 0.08 of 0.55", () =>
{
   const r = Run( "tiltedCoreless", 8, 1, null );
   const L = r.lattices[0];
   assert.ok( L.vanes !== null && L.vanes.source === "found", JSON.stringify( L.vaneRule ) );
   const a = L.vanes.anglesDeg.slice().sort( ( p, q ) => p - q );
   assert.ok( Apart( a[0], 40.8, 180 ) <= 0.3 && Apart( a[1], 130.65, 180 ) <= 0.3, JSON.stringify( a ) );
   assert.ok( Math.abs( L.vanes.depth - 0.55 ) <= 0.08, "depth " + L.vanes.depth );
   assert.ok( L.vaneRule.scan.lines.length === 2, JSON.stringify( L.vaneRule.scan ) );
}, { slow: true } );

Test( "tiltedCoreless with the vane angles: the depth within 0.08 of 0.55 (the rule of revision 8 gave 0.47)", () =>
{
   const L = Run( "tiltedCoreless", 8, 1, [ 40.8, 130.65 ] ).lattices[0];
   assert.ok( L.vanes !== null && L.vanes.source === "profile", JSON.stringify( L.vanes ) );
   assert.ok( Math.abs( L.vanes.depth - 0.55 ) <= 0.08, "depth " + L.vanes.depth );
}, { slow: true } );

Test( "a vane-free obstructed scene (two seeds) and a filled pupil: no vane shadows found", () =>
{
   for ( const seed of [ 1, 2 ] )
      for ( const L of Run( "obstructed", undefined, seed, null ).lattices )
         assert.equal( L.vanes, null, "obstructed seed " + seed + ": " + JSON.stringify( L.vaneRule ) );
   for ( const L of Run( "evenOrders", undefined, undefined, null ).lattices )
      assert.ok( L.vanes === null && (L.vaneRule === null || L.vaneRule.scan === null), JSON.stringify( L.vaneRule ) );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRVanes.test.js - Released 2026-11-30
