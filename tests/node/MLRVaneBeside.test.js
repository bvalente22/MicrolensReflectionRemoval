// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRVaneBeside.test.js - Released 2026-12-24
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
 * Vane shadows beside the middle of the reflections (D292; design 7.39): the
 * shift of a vane description (vanes.shift), the renderer with and without
 * it, the search over a common distance in all discs (MLRFindVanesBeside()),
 * the two move controls, the regression level m11t, and (slow) a drawn scene
 * whose shadows pass beside the middle.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const { LEVELS } = require( "../../tools/check-regression.js" );

const Plain = v => JSON.parse( JSON.stringify( v ) );
const VANES = { anglesDeg: [ 40, 129.5 ], width: 0.03, depth: 0.6, flank: 0.2, mode: "model" };
const Shifted = ( x, y ) => Object.assign( {}, VANES, { shift: { x, y } } );

function Apart( a, b, period )
{
   const d = Math.abs( ((a - b)%period + period)%period );
   return Math.min( d, period - d );
}

// ----------------------------------------------------------------------------
// The shift
// ----------------------------------------------------------------------------

Test( "vanes.shift: absent or zero is none; the lines' distances from it and back; the copy keeps it; the words give it in px", () =>
{
   assert.equal( P.MLRVaneShift( null ), null );
   assert.equal( P.MLRVaneShift( VANES ), null );
   assert.equal( P.MLRVaneShift( Shifted( 0, 0 ) ), null );
   assert.deepEqual( Array.from( P.MLRVaneOffsets( VANES ) ), [ 0, 0 ] );
   // a line along x passes at the shift's y; one along y at minus its x
   const axes = P.MLRVaneOffsets( { anglesDeg: [ 0, 90 ], shift: { x: 0.05, y: -0.03 } } );
   Near( axes[0], -0.03, 1e-12 );
   Near( axes[1], -0.05, 1e-12 );
   for ( const [ x, y ] of [ [ 0.08, -0.05 ], [ -0.1, 0.02 ], [ 0, 0.07 ] ] )
   {
      const back = P.MLRVaneShiftFrom( VANES.anglesDeg, P.MLRVaneOffsets( Shifted( x, y ) ) );
      Near( back.x, x, 1e-12 );
      Near( back.y, y, 1e-12 );
   }
   const one = P.MLRVaneShiftFrom( [ 30 ], [ 0.04 ] );
   Near( P.MLRVaneOffsets( { anglesDeg: [ 30 ], shift: one } )[0], 0.04, 1e-12 );
   const v = Shifted( 0.06, -0.08 );
   const copy = P.MLRCopyVanes( v );
   assert.deepEqual( Plain( copy.shift ), { x: 0.06, y: -0.08 } );
   assert.ok( copy.shift !== v.shift, "a copy" );
   assert.ok( !("shift" in P.MLRCopyVanes( VANES )), "no key without a shift" );
   assert.equal( P.MLRVaneShiftText( v, 400 ), ", crossing 40 px from the middle of each reflection" );
   assert.equal( P.MLRVaneShiftText( VANES, 400 ), "" );
   assert.equal( P.MLRVaneShiftText( Shifted( 0.001, 0 ), 400 ), "" );
} );

Test( "MLRVaneAzimuths: a and a + 180 through the middle; beside it, the points where the line crosses each radius", () =>
{
   assert.deepEqual( Array.from( P.MLRVaneAzimuths( VANES, [ 0.4, 1 ] ) ), [ 40, 220, 129.5, 309.5 ] );
   assert.deepEqual( Array.from( P.MLRVaneAzimuths( null, [ 1 ] ) ), [] );
   const v = Shifted( 0.08, -0.05 );
   const p = P.MLRVaneOffsets( v );
   const list = P.MLRVaneAzimuths( v, [ 0.4, 1 ] );
   assert.equal( list.length, 8 );
   list.forEach( ( az, i ) =>
   {
      const q = (i < 4) ? 0 : 1;
      const rho = (i%4 < 2) ? 0.4 : 1;
      const a = VANES.anglesDeg[q]*Math.PI/180;
      const t = az*Math.PI/180;
      Near( -rho*Math.cos( t )*Math.sin( a ) + rho*Math.sin( t )*Math.cos( a ), p[q], 1e-12, "azimuth " + i );
   } );
} );

Test( "the sentence says how far beside the middle the shadows cross, found or from the profile", () =>
{
   const base = { discRadius: 400, epsilon: 0.4, vaneRule: null };
   const Text = v => P.MLRVaneRuleText( Object.assign( { vanes: v }, base ) );
   assert.equal( Text( Object.assign( { source: "found" }, Shifted( 0.06, -0.08 ) ) ),
                 "Vane shadows at 40.0° and 129.5° (found in the reflections), crossing 40 px from the middle of each reflection." );
   assert.equal( Text( Object.assign( { source: "profile" }, Shifted( 0.06, -0.08 ) ) ),
                 "Vane shadows at 40.0° and 129.5° (telescope profile), crossing 40 px from the middle of each reflection." );
   assert.equal( Text( Object.assign( { source: "profile" }, VANES ) ), "Vane shadows at 40.0° and 129.5° (telescope profile)." );
} );

// ----------------------------------------------------------------------------
// The renderer
// ----------------------------------------------------------------------------

/*
 * The disc of order (m, 0), radius 95 px, on a tile about its middle: with
 * vanes over without any, and the middle on the tile.
 */
function Drawn( m, vanes )
{
   const K = 1400;
   const star = { x: 0, y: 0, a0: 0, b0: 0 };
   const g = { K, NA: 95/K, latticeNA: 95/K, s: 0.17, phi: 0, epsilon: 0, maxOrder: 1, vanes };
   const d = P.MLROrderDirection( m, 0, g.s, 0, 0, 0 );
   const c = P.MLRPlateMap( d.a, d.b, K );
   const tile = P.MLRNewTile( Math.floor( c.x ) - 120, Math.floor( c.y ) - 120, 240, 240, 1 );
   return { image: P.MLRRenderOrder( tile, star, g, m, 0, { edgeWidth: 3 } ), tile, c };
}

Test( "drawn reflection: a zero shift is bit-identical to none; a shift moves the dark lines by it, the same way in opposite reflections", () =>
{
   const cross = { anglesDeg: [ 0, 90 ], width: 0.04, depth: 0.6, flank: 0.2, mode: "model" };
   const shift = { x: 0.1, y: -0.06 };
   for ( const m of [ 1, -1 ] )
   {
      const none = Drawn( m, null );
      const middle = Drawn( m, cross );
      const zero = Drawn( m, Object.assign( { shift: { x: 0, y: 0 } }, cross ) );
      assert.ok( middle.image.every( ( v, i ) => Object.is( v, zero.image[i] ) ), "zero shift, order " + m );
      const moved = Drawn( m, Object.assign( { shift }, cross ) );
      // the middle of the dark line's core, in a band beside the other line
      const Line = ( image, along ) =>
      {
         const n = none.tile.width;
         const cx = none.c.x - none.tile.x0;
         const cy = none.c.y - none.tile.y0;
         let s = 0;
         let sum = 0;
         for ( let j = 0; j < n; ++j )
            for ( let i = 0; i < n; ++i )
            {
               const u = (i - cx)/95;
               const v = (j - cy)/95;
               const [ a, b ] = along ? [ u, v ] : [ v, u ];
               const k = j*n + i;
               if ( a > 0.3 && a < 0.7 && Math.abs( b ) < 0.3 && none.image[k] > 0 )
               {
                  const dark = Math.max( 0, 1 - image[k]/none.image[k] );
                  s += dark*b;
                  sum += dark;
               }
            }
         return s/sum;
      };
      Near( Line( middle.image, true ), 0, 0.004, "through the middle, order " + m );
      Near( Line( moved.image, true ), shift.y, 0.004, "the line along x, order " + m );
      // (the plate map stretches the reflection by some 4 % away from the star)
      Near( Line( moved.image, false ), shift.x, 0.01, "the line along y, order " + m );
   }
} );

// ----------------------------------------------------------------------------
// The search
// ----------------------------------------------------------------------------

/*
 * Discs as MLRVaneDiscs() gives them (see MLRVanes.test.js), faint shadows
 * of the whole lines at o.angles (degrees), all discs with the line at the
 * same distance from the middle (o.shift), in noise o.noise per cell.
 */
function Discs( o )
{
   let s = o.seed || 7;
   const U = () =>
   {
      s = (s*1103515245 + 12345) % 2147483648;
      return (s + 0.5)/2147483648;
   };
   const h = 0.025;
   const p = P.MLRVaneOffsets( { anglesDeg: o.angles, shift: o.shift } );
   const discs = [];
   for ( let d = 0; d < (o.count || 10); ++d )
   {
      const cells = { rho: [], phi: [], M: [], D: [] };
      for ( let y = -1; y <= 1; y += h )
         for ( let x = -1; x <= 1; x += h )
         {
            const rho = Math.hypot( x, y );
            if ( rho < 0.4 || rho > 1 )
               continue;
            let D = 1 + (o.noise || 0.5)*Math.sqrt( -2*Math.log( U() ) )*Math.cos( 2*Math.PI*U() );
            o.angles.forEach( ( a, q ) =>
            {
               const t = a*Math.PI/180;
               if ( Math.abs( -x*Math.sin( t ) + y*Math.cos( t ) - p[q] ) < 0.025 )
                  D -= (o.depth !== undefined) ? o.depth : 0.4;
            } );
            cells.rho.push( rho );
            cells.phi.push( Math.atan2( y, x )*180/Math.PI );
            cells.M.push( 1 );
            cells.D.push( D );
         }
      discs.push( { label: "d" + d, m: d, n: 0, eps: 0.4, cells } );
   }
   return discs;
}

const CROSS = { angles: [ 40, 129.5 ], shift: { x: 0.07, y: -0.05 } };

function CheckCross( r, label )
{
   assert.ok( r.found, label + ": " + JSON.stringify( r ) );
   const want = P.MLRVaneOffsets( { anglesDeg: CROSS.angles, shift: CROSS.shift } );
   CROSS.angles.forEach( ( a, q ) =>
   {
      const l = r.lines.find( x => Apart( x.deg, a, 180 ) < 45 );
      assert.ok( Apart( l.deg, a, 180 ) <= 2, label + ": angle " + JSON.stringify( r.lines ) );
      Near( l.p, want[q], 0.02, label + ": distance of the line at " + a );
   } );
}

Test( "MLRFindVanesBeside: faint shadows beside the middle of ten discs, found at the profile's angles and at any, each at its distance; the search through the middle does not find both", () =>
{
   const discs = Discs( CROSS );
   const known = P.MLRFindVanesBeside( discs, 0.025, CROSS.angles );
   CheckCross( known, "known" );
   CheckCross( P.MLRFindVanesBeside( discs, 0.025, null ), "any angle" );
   assert.ok( P.MLRFindVanes( discs, 0.025, {} ).lines.length < 2, "the search of M10d" );
   // turned by 180 degrees the shadows lie on the other side
   const turned = P.MLRFindVanesBeside( Discs( { angles: CROSS.angles, shift: { x: -0.07, y: 0.05 } } ), 0.025, CROSS.angles );
   assert.ok( turned.found, turned.reason );
   turned.lines.forEach( ( l, q ) => assert.ok( l.p*known.lines[q].p < 0, "the other side: " + JSON.stringify( [ l, known.lines[q] ] ) ) );
} );

Test( "MLRFindVanesBeside: nothing without shadows, with the two sides mixed, with one line only, with too few discs, or for angles it cannot use", () =>
{
   for ( const seed of [ 3, 11 ] )
      for ( const known of [ CROSS.angles, null ] )
      {
         const none = P.MLRFindVanesBeside( Discs( { angles: CROSS.angles, depth: 0, seed } ), 0.025, known );
         assert.ok( !none.found && none.reason !== "", "no shadows, seed " + seed + ": " + JSON.stringify( none ) );
      }
   const one = P.MLRFindVanesBeside( Discs( { angles: [ 40 ], shift: { x: 0.07, y: -0.05 } } ), 0.025, CROSS.angles );
   assert.ok( !one.found, "one line: " + JSON.stringify( one ) );
   const discs = Discs( Object.assign( { count: 7, depth: 0.8 }, CROSS ) );
   const seven = P.MLRFindVanesBeside( discs, 0.025, null );
   assert.ok( !seven.found && /too few discs/.test( seven.reason ), "seven discs at any angle: " + seven.reason );
   assert.ok( P.MLRFindVanesBeside( discs, 0.025, CROSS.angles ).found, "seven at the profile's angles" );
   assert.ok( /too few discs/.test( P.MLRFindVanesBeside( discs.slice( 0, 2 ), 0.025, CROSS.angles ).reason ) );
   for ( const angles of [ [ 40 ], [ 40, 60 ] ] )
      assert.ok( /two vane angles/.test( P.MLRFindVanesBeside( discs, 0.025, angles ).reason ), JSON.stringify( angles ) );
} );

// ----------------------------------------------------------------------------
// The controls
// ----------------------------------------------------------------------------

Test( "vaneMoveX, vaneMoveY: in the JSON only when set; px on the reflection, on top of a fitted shift, on vanes drawn by hand and on the reflection's own; far moves ask for Refit amplitudes", () =>
{
   assert.ok( !/vaneMove/.test( P.MLRAdjustToJSON( P.MLRNewAdjust( {} ) ) ) );
   const a = P.MLRNewAdjust( { vaneMoveX: 20, vaneMoveY: -12 } );
   const text = P.MLRAdjustToJSON( a );
   assert.ok( /"vaneMoveX":20/.test( text ) && /"vaneMoveY":-12/.test( text ), text );
   assert.equal( P.MLRAdjustToJSON( P.MLRAdjustFromJSON( text ) ), text, "round trip" );
   assert.ok( !P.MLRAdjustIsDefault( a ) );
   assert.throws( () => P.MLRNewAdjust( { vaneMoveX: 201 } ) );
   const v = P.MLRAdjustVanes( VANES, a, 400 );
   Near( v.shift.x, 0.05, 1e-12 );
   Near( v.shift.y, -0.03, 1e-12 );
   assert.ok( VANES.shift === undefined, "the fitted vanes are not touched" );
   const w = P.MLRAdjustVanes( Shifted( 0.02, 0.01 ), a, 400 );
   Near( w.shift.x, 0.07, 1e-12 );
   Near( w.shift.y, -0.02, 1e-12 );
   const L = { K: 5000, s: 0.16, discRadius: 400, epsilon: 0.4, vanes: Shifted( 0.02, 0.01 ), star: { x: 0, y: 0 }, patternCentre: { x: 0, y: 0 } };
   Near( P.MLRAdjustLattice( L, a, "S1" ).vanes.shift.x, 0.07, 1e-12 );
   // drawn by hand: at the fitted shift, and through the middle where no
   // vanes were fitted
   const hand = P.MLRAdjustLattice( L, P.MLRNewAdjust( { handVanes: [ 45, 135 ] } ), "S1" ).vanes;
   assert.deepEqual( Plain( hand.shift ), { x: 0.02, y: 0.01 } );
   const bare = P.MLRAdjustLattice( Object.assign( {}, L, { vanes: null } ), P.MLRNewAdjust( { handVanes: [ 45, 135 ] } ), "S1" ).vanes;
   assert.equal( P.MLRVaneShift( bare ), null );
   const Stale = o => P.MLRAdjustAmplitudesStale( P.MLRNewAdjust( o ), "S1", 400 );
   assert.ok( !Stale( { vaneMoveX: 1 } ) && Stale( { vaneMoveX: 60 } ), "the note" );
} );

// ----------------------------------------------------------------------------
// The level
// ----------------------------------------------------------------------------

Test( "regressionM11t: MLRRegressionOptions( \"m11t\" ) (commit ba79b86) sets fitOptions' vanesBeside false and nothing else of D292, as every older level does, below the caller's own", () =>
{
   assert.equal( JSON.stringify( P.MLRRegressionOptions( "m11t" ) ), JSON.stringify( { fitOptions: { fitTurn: false, reflectionEvidence: false, vanesFromProfile: false, vanesBeside: false }, sizeTries: false, brightScan: false, edgeSearch: false, jointFollows: false, sameSurfaces: false, ghostLevel: false, ghostPair: false, markedEvidence: false } ) );
   assert.equal( P.MLRRegressionOptions( "m11t", { fitOptions: { vanesBeside: true } } ).fitOptions.vanesBeside, true );
   for ( const level of Object.keys( LEVELS ) )
      assert.equal( P.MLRRegressionOptions( level ).fitOptions.vanesBeside, (level === "d292") ? undefined : false, level );
   assert.equal( LEVELS.m11t.rev, "ba79b86" );
} );

// ----------------------------------------------------------------------------
// A drawn scene through the pipeline
// ----------------------------------------------------------------------------

/*
 * The RCOS-like scene (scale 8) with its vane shadows beside the middle by
 * shift (radii), through the pipeline with the vane angles or without.
 */
function Run( shift, vanes, options )
{
   const spec = S.MLRSyntheticSceneSpec( "tiltedCoreless", { scale: 8, seed: 1 } );
   if ( shift !== null )
      spec.reflectors[0].lattice.vanes.shift = shift;
   const scene = S.MLRSyntheticScene( spec );
   const f = scene.scale;
   const o = Object.assign( { lengthScale: f, factor: 2, pitchUm: 3.76, sImgUm: 3.76*f, focalRatio: 7.94, obstruction: 0.45,
                              fitOptions: { obstructionFromProfile: false }, outputs: { corrected: false, mask: null, grid: false } },
                            options || {} );
   if ( vanes !== null )
      o.vanes = { anglesDeg: vanes };
   const r = P.MLRRunPipeline( scene.composite, scene.width, scene.height, o );
   return Object.assign( { line: r.report[0].lattices[0] }, r.lattices[0] );
}

Test( "drawn scene: shadows beside the middle by (0.09, -0.06) radii are found with the profile's angles, at their place within 0.015 radii, with the depth within 0.1 of 0.55; through the middle nothing changes", () =>
{
   const angles = [ 40.8, 130.65 ];
   const L = Run( { x: 0.09, y: -0.06 }, angles );
   assert.ok( L.accepted && L.vanes !== null && L.vanes.source === "profile", JSON.stringify( L.vaneRule ) );
   Near( L.vanes.shift.x, 0.09, 0.015, "shift x" );
   Near( L.vanes.shift.y, -0.06, 0.015, "shift y" );
   Near( L.vanes.depth, 0.55, 0.1, "depth" );
   assert.deepEqual( Plain( L.line.vaneRule.shift ), Plain( L.vanes.shift ), "in the report" );
   const now = Run( null, angles );
   const before = Run( null, angles, P.MLRRegressionOptions( "m11t", { fitOptions: { obstructionFromProfile: false } } ) );
   assert.equal( P.MLRVaneShift( now.vanes ), null );
   assert.equal( JSON.stringify( now.vanes ), JSON.stringify( before.vanes ), "shadows through the middle" );
}, { slow: true } );

Test( "drawn scene: shadows beside the middle are found without angles", () =>
{
   const L = Run( { x: 0.09, y: -0.06 }, null );
   assert.ok( L.vanes !== null && L.vanes.source === "found", JSON.stringify( L.vaneRule ) );
   Near( L.vanes.shift.x, 0.09, 0.015, "shift x" );
   Near( L.vanes.shift.y, -0.06, 0.015, "shift y" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRVaneBeside.test.js - Released 2026-12-24
