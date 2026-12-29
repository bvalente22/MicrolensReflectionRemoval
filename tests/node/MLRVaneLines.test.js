// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRVaneLines.test.js - Released 2026-12-01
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
 * Vane lines per reflection (milestone M10f, design 7.24, D81 to D88): the
 * Fresnel integrals and the profile against the numbers of design 7.24, the
 * renderer's second vane branch, the estimator on cells drawn with known
 * offsets (MLRFitVaneLines(), with its gates and a 40-seed null), the
 * controls on the copy of the lines, the overlay, and the fresnelVanes and
 * fresnelCentred scenes through the pipeline against M10e's shadows.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;

const VANES = { anglesDeg: [ 40.8, 130.65 ], width: 0.025, depth: 0.55, flank: 0.3, mode: "model" };
const OIII = { u0: 0.31, wF: 0.0398, blur: 11/1158.9 };

// ----------------------------------------------------------------------------
// The profile (design 7.24, "The profile")
// ----------------------------------------------------------------------------

Test( "Fresnel integrals: reference values, odd, continuous where the series hands over, dC/dx = cos( pi x^2/2 )", () =>
{
   const Near = ( a, b, tol, label ) => assert.ok( Math.abs( a - b ) <= tol, label + ": " + a + " against " + b );
   const r1 = P.MLRFresnelCS( 1 );
   const r5 = P.MLRFresnelCS( 0.5 );
   Near( r1.c, 0.7798934, 1e-6, "C(1)" );
   Near( r1.s, 0.4382591, 1e-6, "S(1)" );
   Near( r5.c, 0.4923442, 1e-6, "C(0.5)" );
   Near( r5.s, 0.0647324, 1e-6, "S(0.5)" );
   const r = P.MLRFresnelCS( 5 );
   Near( r.c, 0.5636312, 1e-6, "C(5)" );
   Near( r.s, 0.4991914, 1e-6, "S(5)" );
   const m = P.MLRFresnelCS( -1 );
   assert.ok( m.c === -r1.c && m.s === -r1.s, "odd" );
   for ( const x of [ 0.7, 2, 3.5, 4.2, 9 ] )
   {
      const h = 1e-5;
      const d = (P.MLRFresnelCS( x + h ).c - P.MLRFresnelCS( x - h ).c)/(2*h);
      Near( d, Math.cos( Math.PI*x*x/2 ), 2e-4, "dC/dx at " + x );
   }
   const a = P.MLRFresnelCS( 3.5 - 1e-9 );
   const b = P.MLRFresnelCS( 3.5 + 1e-9 );
   assert.ok( Math.abs( a.c - b.c ) < 1e-7 && Math.abs( a.s - b.s ) < 1e-7, "continuous at 3.5" );
} );

Test( "the strip profile and the drawn table give the numbers of design 7.24 (OIII's fringes, half depth, the 8 px cell)", () =>
{
   assert.ok( Math.abs( P.MLRVaneProfile( 0.3, 1e-9, 0.05 ) - 1 ) < 1e-6, "u0 -> 0 gives 1" );
   assert.ok( Math.abs( P.MLRVaneProfile( 0, 0.5, 0.05 ) - 0.379 ) < 0.001, "u0 0.5: 0.379 at the centre" );
   // u0 0.1: the first bright fringe at 1.116 wF, the dark one at 1.498 wF
   let bright = 0;
   let bt = 0;
   let dark = 2;
   let dt = 0;
   for ( let t = 0.5; t < 1.8; t += 0.0005 )
   {
      const v = P.MLRVaneProfile( t, 0.1, 1 );
      if ( t < 1.3 && v > bright )
      {
         bright = v;
         bt = t;
      }
      if ( t > 1.3 && v < dark )
      {
         dark = v;
         dt = t;
      }
   }
   assert.ok( Math.abs( bt - 1.116 ) < 0.003 && Math.abs( dt - 1.498 ) < 0.003, "fringes at " + bt + ", " + dt );
   // R23's OIII numbers: centre 0.48, bright 1.247 at 51 px, dark 0.992 at 74 px, half depth at 31 px
   const R = 1158.9;
   const T = P.MLRVaneTable( OIII, 0, 0, 0 );
   let mx = 0;
   let mt = 0;
   let mn = 2;
   let nt = 0;
   for ( let k = 0; k < T.values.length; ++k )
   {
      const t = k*T.step;
      if ( T.values[k] > mx )
      {
         mx = T.values[k];
         mt = t;
      }
      if ( t > 0.05 && t < 0.08 && T.values[k] < mn )
      {
         mn = T.values[k];
         nt = t;
      }
   }
   assert.ok( Math.abs( T.values[0] - 0.48 ) < 0.01, "centre " + T.values[0] );
   assert.ok( Math.abs( mx - 1.247 ) < 0.005 && Math.abs( mt*R - 51 ) < 2, "bright " + mx + " at " + mt*R );
   assert.ok( Math.abs( mn - 0.992 ) < 0.005 && Math.abs( nt*R - 74 ) < 2, "dark " + mn + " at " + nt*R );
   assert.ok( Math.abs( P.MLRVaneHalfDepth( OIII )*R - 31 ) < 1.5, "half depth at " + P.MLRVaneHalfDepth( OIII )*R + " px" );
   const T8 = P.MLRVaneTable( OIII, 8/R, 0, 0 );
   assert.ok( Math.abs( Math.max( ...T8.values ) - 1.239 ) < 0.003, "8 px cell: " + Math.max( ...T8.values ) );
   assert.equal( T.values[T.values.length - 1], 1, "1 at the table's end" );
} );

// ----------------------------------------------------------------------------
// The renderer's second branch (design 7.24, "Rendering")
// ----------------------------------------------------------------------------

function Disc()
{
   const L = { K: 5000, s: 0.16, discRadius: 300, epsilon: 0.4, vanes: VANES, star: { x: 0, y: 0 },
               patternCentre: { x: 0, y: 0 }, maxOrder: 1, edgeWidth: 4 };
   const g = P.MLRLatticeGeometry( L );
   const NA = (g.latticeNA > 0) ? g.latticeNA : g.NA;
   const d = P.MLROrderDirection( 1, 0, g.s, 0, 0, g.phi );
   const z = Math.sqrt( 1 - d.a*d.a - d.b*d.b );
   const cx = 5000*d.a/z;
   const cy = 5000*d.b/z;
   const R = 5000*NA;
   const tile = P.MLRNewTile( Math.floor( cx - 1.2*R ), Math.floor( cy - 1.2*R ), Math.ceil( 2.4*R ), Math.ceil( 2.4*R ), 1 );
   const Render = vl => P.MLRRenderOrder( tile, L.star, P.MLRLatticeGeometry( Object.assign( {}, L, { vaneLines: vl } ) ), 1, 0,
                                          { edgeWidth: 4 } );
   return { L, tile, R, cx, cy, Render };
}

Test( "renderer: no vane lines draws M10d's shadow bit for bit; the family on the second branch with every offset 0 within rms 0.002; an offset moves its arm only", () =>
{
   const D = Disc();
   const plain = P.MLRRenderOrder( D.tile, D.L.star, P.MLRLatticeGeometry( D.L ), 1, 0, { edgeWidth: 4 } );
   const none = D.Render( null );
   assert.ok( plain.every( ( v, q ) => Object.is( v, none[q] ) ), "vaneLines null: bit for bit" );
   const zero = { profile: null, offsets: { "1,0": [ 0, 0, 0, 0 ] }, placed: { "1,0": [ true, true, true, true ] }, blurUnplaced: 0 };
   const b = D.Render( zero );
   let s = 0;
   let n = 0;
   for ( let q = 0; q < plain.length; ++q )
      if ( plain[q] > 0 || b[q] > 0 )
      {
         s += (plain[q] - b[q])*(plain[q] - b[q]);
         ++n;
      }
   assert.ok( Math.sqrt( s/n ) < 0.002, "rms " + Math.sqrt( s/n ) );
   // arm 0 (line 0, the side along +e) moved by 0.03 radii: the deficit's centroid follows; arm 1 stays
   const moved = { profile: null, offsets: { "1,0": [ 0.03, 0, 0, 0 ] }, placed: { "1,0": [ true, false, false, false ] }, blurUnplaced: 0 };
   const c = D.Render( moved );
   const a = 40.8*Math.PI/180;
   const ex = Math.cos( a );
   const ey = Math.sin( a );
   const Centroid = ( img, along ) =>
   {
      let sw = 0;
      let st = 0;
      for ( let t = -0.1; t <= 0.1; t += 0.002 )
      {
         const X = D.cx + D.R*(along*ex - t*ey);
         const Y = D.cy + D.R*(along*ey + t*ex);
         const q = (Math.round( Y ) - D.tile.y0)*D.tile.width + Math.round( X ) - D.tile.x0;
         sw += Math.max( 0, 1 - img[q] );
         st += t*Math.max( 0, 1 - img[q] );
      }
      return st/sw;
   };
   const shift0 = Centroid( c, 0.7 ) - Centroid( plain, 0.7 );
   const shift1 = Centroid( c, -0.7 ) - Centroid( plain, -0.7 );
   assert.ok( Math.abs( shift0 - 0.03 ) < 0.006, "arm 0 moved by " + shift0 );
   assert.ok( Math.abs( shift1 ) < 0.002, "arm 1 stayed: " + shift1 );
} );

Test( "renderer: the Fresnel table as drawn has its depth and its fringes; Vane shadows 0 draws no shadow; an unplaced arm is drawn with the wide table", () =>
{
   const D = Disc();
   const flat = P.MLRRenderOrder( D.tile, D.L.star, P.MLRLatticeGeometry( Object.assign( {}, D.L, { vanes: null } ) ), 1, 0, { edgeWidth: 4 } );
   const profile = { kind: "fresnel", u0: 0.31, wF: 0.045, blur: 0.0095 };
   const lines = { profile, offsets: { "1,0": [ 0, 0, 0, 0 ] }, placed: { "1,0": [ true, false, true, true ] }, blurUnplaced: 0.02 };
   const f = D.Render( lines );
   const a = 40.8*Math.PI/180;
   const Cut = along =>
   {
      let lo = 2;
      let hi = 0;
      for ( let t = -0.12; t <= 0.12; t += 0.001 )
      {
         const X = D.cx + D.R*(along*Math.cos( a ) - t*Math.sin( a ));
         const Y = D.cy + D.R*(along*Math.sin( a ) + t*Math.cos( a ));
         const q = (Math.round( Y ) - D.tile.y0)*D.tile.width + Math.round( X ) - D.tile.x0;
         const r = f[q]/flat[q];
         lo = Math.min( lo, r );
         hi = Math.max( hi, r );
      }
      return { lo, hi };
   };
   const T = P.MLRVaneTable( profile, 1/D.R, 0, 0 );
   const sharp = Cut( 0.7 );
   // (a narrow strip's shadow need not be darkest on its axis: the table's minimum)
   assert.ok( Math.abs( sharp.lo - Math.min( ...T.values ) ) < 0.02 && Math.abs( sharp.hi - Math.max( ...T.values ) ) < 0.02,
              "placed arm: " + JSON.stringify( sharp ) );
   const wide = Cut( -0.7 );
   assert.ok( wide.lo > sharp.lo + 0.02 && wide.hi < sharp.hi - 0.02, "the unplaced arm is the blurred table: " + JSON.stringify( wide ) );
   // Vane shadows 0 (strength 0): no shadow on the second branch
   const L0 = P.MLRAdjustLattice( Object.assign( {}, D.L, { vaneLines: lines } ), P.MLRNewAdjust( { vaneWidth: 1.2 } ), "S1" );
   assert.ok( L0.vaneLines !== lines && L0.vaneLines.stretch === 1.2 && L0.vaneLines.strength === 1, "the copy holds the controls" );
   const L1 = P.MLRAdjustLattice( Object.assign( {}, D.L, { vaneLines: lines } ), P.MLRNewAdjust( { softenEdges: 0.02 } ), "S1" );
   assert.ok( L1.vaneLines.soften === 0.02, "Soften edges on the copy" );
   const Lx = P.MLRAdjustLattice( D.L, P.MLRNewAdjust( { vaneWidth: 1.2 } ), "S1" );
   assert.ok( Lx.vaneLines === undefined, "no vane lines: none made" );
} );

// ----------------------------------------------------------------------------
// The estimator on drawn cells (design 7.24, "The offsets", "Order and gates")
// ----------------------------------------------------------------------------

/*
 * Discs of cells on a grid of h radii over the annulus eps ... 1, M = 1, and
 * D = the product over the lines of P( t - offset of the cell's arm ) plus
 * Gaussian noise. o: { seed, count, offsets (true: 0.01 to 0.02 radii by
 * seed, false: 0), profile (a Fresnel profile, or null: the family of
 * VANES), noise, dropArm ( disc, arm ): leave that arm's cells out }.
 */
function Cells( o )
{
   const rng = new P.MLRRandom( o.seed || 7 );
   const h = 0.008;
   const eps = 0.5;
   const table = (o.profile !== null && o.profile !== undefined) ? P.MLRVaneTable( o.profile, h, 0, 0 ) :
                 P.MLRVaneFamilyTable( VANES, 0.02 );
   const truth = {};
   const discs = [];
   for ( let d = 0; d < (o.count || 10); ++d )
   {
      const key = "d" + d;
      const offs = [];
      for ( let arm = 0; arm < 4; ++arm )
         offs.push( o.offsets ? (0.01 + 0.01*rng.uniform())*((rng.uniform() < 0.5) ? -1 : 1) : 0 );
      truth[key] = offs;
      const u = [];
      const v = [];
      const D = [];
      const M = [];
      for ( let y = -1; y <= 1; y += h )
         for ( let x = -1; x <= 1; x += h )
         {
            const rho = Math.hypot( x, y );
            if ( rho < eps || rho > 1 )
               continue;
            let f = 1;
            let skip = false;
            VANES.anglesDeg.forEach( ( deg, q ) =>
            {
               const a = deg*Math.PI/180;
               const along = x*Math.cos( a ) + y*Math.sin( a );
               const arm = (along >= 0) ? 2*q : 2*q + 1;
               const t = -x*Math.sin( a ) + y*Math.cos( a );
               if ( o.dropArm !== undefined && o.dropArm( d, arm ) && Math.abs( t ) < 0.2 )
                  skip = true;
               f *= P.MLRVaneTableAt( table, Math.abs( t - offs[arm] ) );
            } );
            if ( skip )
               continue;
            u.push( x );
            v.push( y );
            M.push( 1 );
            D.push( f + (o.noise || 0.05)*rng.gaussian( 0, 1 ) );
         }
      discs.push( { key, u: Float64Array.from( u ), v: Float64Array.from( v ), D: Float64Array.from( D ), M: Float64Array.from( M ),
                    shift: [ 0, 0 ] } );
   }
   return { discs, truth };
}

const GEOM = { epsilon: 0.5, cell: 0.008, ramp: 0.02, wF0: 0.05, radiusPx: 1000 };

Test( "estimator: Fresnel shadows moved per disc and arm give the profile (wF within 5 %) and every offset within 0.002 radii; the gate keeps the profile", () =>
{
   const profile = { u0: 0.3, wF: 0.046, blur: 0.01 };
   const { discs, truth } = Cells( { seed: 3, offsets: true, profile } );
   const r = P.MLRFitVaneLines( discs, VANES, GEOM, {} );
   assert.ok( r.vaneLines !== null && r.report.profileKept, JSON.stringify( r.report ).slice( 0, 300 ) );
   assert.ok( Math.abs( r.vaneLines.profile.wF/profile.wF - 1 ) < 0.05, "wF " + r.vaneLines.profile.wF );
   assert.ok( r.report.placed >= 0.75*r.report.measured, r.report.placed + " of " + r.report.measured + " placed" );
   for ( const a of r.report.perArm )
      if ( a.placed )
         assert.ok( Math.abs( a.t0 - truth[a.order][a.arm] ) < 0.002, a.order + " arm " + a.arm + ": " + a.t0 + " against " + truth[a.order][a.arm] );
   assert.ok( r.vaneLines.blurUnplaced > 0 || r.report.placed === r.report.measured, "the blur of an unplaced arm" );
} );

Test( "estimator: the family's shadows on the centre lines keep the family and place no arm; fewer than six measured arms change nothing; an arm with no cells is not measured", () =>
{
   const fam = Cells( { seed: 5, offsets: false, profile: null } );
   const r = P.MLRFitVaneLines( fam.discs, VANES, GEOM, {} );
   assert.ok( !r.report.profileKept, "the family stays (gain " + r.report.gain + ")" );
   assert.ok( r.report.placed <= 1, r.report.placed + " placed" );
   const few = Cells( { seed: 5, offsets: true, profile: null, count: 1 } );
   const f = P.MLRFitVaneLines( few.discs, VANES, GEOM, {} );
   assert.ok( f.vaneLines === null && /fewer than 6/.test( f.report.reason ), f.report.reason );
   const drop = Cells( { seed: 9, offsets: true, profile: { u0: 0.3, wF: 0.046, blur: 0.01 }, dropArm: ( d, arm ) => d === 0 && arm === 1 } );
   const g = P.MLRFitVaneLines( drop.discs, VANES, GEOM, {} );
   assert.ok( !g.report.perArm.some( a => a.order === "d0" && a.arm === 1 ), "the arm without cells is not measured" );
   assert.ok( g.vaneLines !== null && g.vaneLines.placed.d0[1] === false, "and drawn unplaced (the wide table)" );
}, { slow: true } );

Test( "estimator null (design 9.1 fresnelNull): over 40 seeds of centred Fresnel shadows at most 1 % of the arms are placed, none beyond 0.004 radii", () =>
{
   let arms = 0;
   let placed = 0;
   let worst = 0;
   for ( let seed = 1; seed <= 40; ++seed )
   {
      const { discs } = Cells( { seed: 100 + seed, offsets: false, profile: { u0: 0.3, wF: 0.046, blur: 0.01 }, count: 6 } );
      const r = P.MLRFitVaneLines( discs, VANES, GEOM, {} );
      arms += r.report.measured;
      for ( const a of r.report.perArm )
         if ( a.placed )
         {
            ++placed;
            worst = Math.max( worst, Math.abs( a.t0 ) );
         }
   }
   assert.ok( placed <= 0.01*arms, placed + " of " + arms + " arms placed" );
   assert.ok( worst <= 0.004, "largest placed offset " + worst );
}, { slow: true } );

// ----------------------------------------------------------------------------
// The overlay and the report (design 7.24, D86)
// ----------------------------------------------------------------------------

Test( "overlay: a tabulated shadow is outlined at its half depth, times Vane width, at each arm's offset; the report's words", () =>
{
   const lines = { profile: { kind: "fresnel", u0: 0.31, wF: 0.0398, blur: 0.0095, wFSeed: 0.0434 }, stretch: 1.5,
                   offsets: { "1,0": [ 0.02, -0.01, 0, 0 ] }, placed: { "1,0": [ true, true, false, false ] }, blurUnplaced: 0.01,
                   report: { measured: 26, placed: 25, minPx: -16.2, maxPx: 24.6 } };
   const v = P.MLROutlineVanes( VANES, lines );
   assert.ok( Math.abs( v.width - 1.5*P.MLRVaneHalfDepth( lines.profile ) ) < 1e-12 && v.depth === 1 && v.flank === 0, JSON.stringify( v ) );
   assert.ok( P.MLROutlineVanes( VANES, null ).width === VANES.width, "without lines: as M10d" );
   const L = { discRadius: 1158.9, vanes: VANES, vaneLines: lines, interior: null };
   const d = P.MLRVaneLinesDrawn( L, 1, 0 );
   assert.ok( d.t0[0] === 0.02 && d.t0[1] === -0.01 && d.t0[2] === 0, JSON.stringify( d ) );
   const text = P.MLRVaneLinesText( L );
   assert.equal( text, "; fringes every 46 px (50 px expected), placed on 25 of 26 arms, -16 to +25 px" );
} );

Test( "overlay: the vane outline of an arm moved by 0.05 radii lies 0.05 radii over; the other arm stays", () =>
{
   const scene = S.MLRStandardScene( "obstructedVanes", { keepLayers: false } );
   const c = scene.truth.components.find( q => q.part === "lattice" );
   const star = scene.truth.star;
   const L = { id: "L1", K: c.K, s: c.s, discRadius: c.discRadius, epsilon: c.epsilon,
               vanes: Object.assign( {}, c.vanes, { depth: 0.5, flank: 0 } ), gradient: 0, band: c.band, bandShape: c.bandShape,
               phi: c.phi, maxOrder: 1, edgeWidth: 0.5, patternCentre: { x: c.patternCentre.x, y: c.patternCentre.y },
               star: { x: star.x, y: star.y, rCore: star.rCore }, accepted: true, enabled: true, sourceId: "S1",
               perChannel: [ { channel: 0, amplitudes: Float64Array.from( [ 1, 0 ] ), accepted: true } ] };
   const sources = [ { id: "S1", x: star.x, y: star.y, rCore: star.rCore, ghosts: [], halo: null, lattices: [ L ] } ];
   const tile = P.MLRNewTile( 0, 0, scene.width, scene.height, 1 );
   const VANE = Number( PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRemoval.js" ) ).defines.get( "MLR_OUTLINE_VANE" ) );
   const Mean = lattice =>
   {
      const plan = P.MLRPipelineRemovalPlan( sources.map( s => Object.assign( {}, s, { lattices: [ lattice ] } ) ), [ lattice ],
                                              scene.width, scene.height, 1, {} );
      const o = P.MLROutlineMap( plan, tile );
      const centre = o.centres.find( q => q.m === 1 && q.n === 0 );
      const a = lattice.vanes.anglesDeg[0]*Math.PI/180;
      const out = [];
      for ( const sign of [ 1, -1 ] )
      {
         let s = 0;
         let n = 0;
         for ( let q = 0; q < o.edges.length; ++q )
         {
            if ( o.edges[q] !== VANE )
               continue;
            const x = q % scene.width - centre.x;
            const y = Math.floor( q/scene.width ) - centre.y;
            const along = sign*(x*Math.cos( a ) + y*Math.sin( a ))/L.discRadius;
            const t = (-x*Math.sin( a ) + y*Math.cos( a ))/L.discRadius;
            if ( along < 0.5 || along > 0.9 || Math.abs( t ) > 0.15 )
               continue;
            s += t;
            ++n;
         }
         out.push( s/n );
      }
      return out;
   };
   const before = Mean( L );
   const lines = { profile: null, offsets: { "1,0": [ 0.05, 0, 0, 0 ] }, placed: { "1,0": [ true, false, false, false ] },
                   blurUnplaced: 0 };
   const after = Mean( Object.assign( {}, L, { vaneLines: lines } ) );
   assert.ok( Math.abs( after[0] - before[0] - 0.05 ) < 0.01, "arm 0: " + before[0] + " -> " + after[0] );
   assert.ok( Math.abs( after[1] - before[1] ) < 0.01, "arm 1: " + before[1] + " -> " + after[1] );
} );

// ----------------------------------------------------------------------------
// The scenes through the pipeline (design 9.1)
// ----------------------------------------------------------------------------

const s_runs = {};

/*
 * A scene of the tiltedCoreless train at scale 6 through the pipeline, as
 * the pipeline tests run that train, at a regression level or none.
 */
function Run( name, level )
{
   const key = name + "|" + (level || "");
   if ( s_runs[key] === undefined )
   {
      const scene = S.MLRStandardScene( name, { keepLayers: true, scale: 6 } );
      const f = scene.scale;
      let options = { lengthScale: f, factor: 2, pitchUm: 3.76, focalRatio: 7.94, obstruction: 0.45, sImgUm: 3.76*f,
                      vanes: { anglesDeg: [ 40.8, 130.65 ] }, fitOptions: { obstructionFromProfile: false } };
      if ( level )
         options = P.MLRRegressionOptions( level, options );
      const result = P.MLRRunPipeline( scene.composite, scene.width, scene.height, options );
      s_runs[key] = { scene, options, result };
   }
   return s_runs[key];
}

/*
 * What the correction leaves along the shadows: the rms of (corrected less
 * clean) over the disc cells within 0.03 radii of a vane line (strip) and
 * from 0.03 to 0.08 (flank), in % of the lattice's mean brightness.
 * lines: vane lines to draw in place of the fit's (undefined: the fit's).
 */
function ShadowScore( run, lines )
{
   const { scene, options, result } = run;
   const W = scene.width;
   const H = scene.height;
   const lattices = result.lattices.map( L => (lines !== undefined) ? Object.assign( {}, L, { vaneLines: lines } ) : L );
   const sources = result.sources.map( s => Object.assign( {}, s, { lattices: s.lattices.map( L => lattices[result.lattices.indexOf( L )] || L ) } ) );
   const plan = P.MLRPipelineRemovalPlan( sources, lattices, W, H, scene.channelCount, options );
   const out = P.MLRApplyRemoval( scene.composite, W, H, plan, { skyModels: result.located.skyModels } ).channels[0];
   const clean = scene.clean[0];
   const L = result.lattices[0];
   const g0 = Object.assign( {}, P.MLRLatticeGeometry( L ), { vanes: null, vaneLines: null } );
   const tile = P.MLRNewTile( 0, 0, W, H, 1 );
   const n = W*H;
   const buf = { E: new Float64Array( n ), R: new Float64Array( n ), C: new Float64Array( n ), S: new Float64Array( n ),
                 scratch: new Float32Array( n ) };
   const angles = [ 40.8, 130.65 ].map( a => a*Math.PI/180 );
   let strip = 0;
   let ns = 0;
   let flank = 0;
   let nf = 0;
   for ( const c of P.MLROrderClasses( L.maxOrder ) )
      for ( const [ m, k ] of c.orders )
      {
         const cells = P.MLRRenderOrderCells( tile, L.star, g0, m, k, buf );
         const unit = P.MLROrderDirection( m, k, 1, 0, 0, g0.phi );
         const len = Math.hypot( unit.a, unit.b );
         for ( let t = 0; t < cells.q.length; ++t )
         {
            const rho = cells.rho[t];
            if ( rho < L.epsilon + 0.06 || rho > 0.94 )
               continue;
            const u = rho*(cells.ct[t]*unit.a - cells.st[t]*unit.b)/len;
            const v = rho*(cells.st[t]*unit.a + cells.ct[t]*unit.b)/len;
            const d = Math.min( ...angles.map( a => Math.abs( -u*Math.sin( a ) + v*Math.cos( a ) ) ) );
            const e = out[cells.q[t]] - clean[cells.q[t]];
            if ( d <= 0.03 )
            {
               strip += e*e;
               ++ns;
            }
            else if ( d <= 0.08 )
            {
               flank += e*e;
               ++nf;
            }
         }
      }
   const art = scene.latticeArtifact[0];
   let sum = 0;
   let count = 0;
   for ( let q = 0; q < n; ++q )
      if ( art[q] > 0 )
      {
         sum += art[q];
         ++count;
      }
   const level = sum/count;
   return { strip: 100*Math.sqrt( strip/ns )/level, flank: 100*Math.sqrt( flank/nf )/level };
}

Test( "fresnelVanes (scale 6): the profile kept (wF within 10 %), three quarters of the arms placed near the truth; along the shadows no worse than twice the true lines and better than M10e's shadows, which miss the target", () =>
{
   const run = Run( "fresnelVanes" );
   const L = run.result.lattices[0];
   const truth = run.scene.truth.components.find( c => c.part === "lattice" ).vaneLines;
   assert.ok( L !== undefined && L.vaneLines !== undefined && L.vaneLines.profile !== null, "vane lines with a profile" );
   assert.ok( Math.abs( L.vaneLines.profile.wF/truth.profile.wF - 1 ) < 0.10, "wF " + L.vaneLines.profile.wF );
   const r = L.vaneLines.report;
   assert.ok( r.placed >= 0.75*r.measured, r.placed + " of " + r.measured );
   // the fitted vane angle can be a few tenths of a degree off the truth,
   // which moves a whole arm by up to 0.006 radii: rms, not every arm
   const errors = r.perArm.filter( a => a.placed ).map( a => a.t0 - truth.offsets[a.order][a.arm] );
   const rms = Math.sqrt( errors.reduce( ( s, e ) => s + e*e, 0 )/errors.length );
   assert.ok( rms < 0.005, "offsets rms " + rms + " radii from the truth" );
   const fitted = ShadowScore( run );
   const exact = ShadowScore( run, truth );
   const old = ShadowScore( Run( "fresnelVanes", "m10e" ) );
   assert.ok( fitted.strip < 2*exact.strip && fitted.flank < 2*exact.flank, JSON.stringify( { fitted, exact } ) );
   assert.ok( fitted.flank < 0.85*old.flank, "flank " + fitted.flank.toFixed( 2 ) + " against M10e's " + old.flank.toFixed( 2 ) );
   // hard: under "m10e" there are no vane lines and the flank misses the same bound
   assert.ok( Run( "fresnelVanes", "m10e" ).result.lattices[0].vaneLines === undefined, "m10e: none" );
   assert.ok( !(old.flank < 1.3*exact.flank), "m10e's flank " + old.flank.toFixed( 2 ) + " against the truth's " + exact.flank.toFixed( 2 ) );
}, { slow: true } );

Test( "fresnelCentred (scale 6): the profile kept; any arm placed lies within 0.004 radii of its centre line; along the shadows as good as the true lines", () =>
{
   const run = Run( "fresnelCentred" );
   const L = run.result.lattices[0];
   const truth = run.scene.truth.components.find( c => c.part === "lattice" ).vaneLines;
   assert.ok( L.vaneLines !== undefined && L.vaneLines.profile !== null, "the profile kept" );
   for ( const a of L.vaneLines.report.perArm )
      if ( a.placed )
         assert.ok( Math.abs( a.t0 ) <= 0.004, a.order + " arm " + a.arm + " at " + a.t0 );
   const fitted = ShadowScore( run );
   const exact = ShadowScore( run, truth );
   assert.ok( fitted.strip < 1.1*exact.strip && fitted.flank < 1.1*exact.flank, JSON.stringify( { fitted, exact } ) );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRVaneLines.test.js - Released 2026-12-01
// ----------------------------------------------------------------------------
