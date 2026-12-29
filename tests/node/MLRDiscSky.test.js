// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRDiscSky.test.js - Released 2026-12-02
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
 * The sky under each reflection (milestone M11h, design 7.29, D146): the
 * option discSky of MLRFitLattice(), a level and two slopes under each disc
 * on the patch within 1.6 of its reach. discSkyInert, discSkyTerm,
 * discSkyDense and discSkyTime of design 9.1 (revision 8.16); discSkyNulls
 * is in MLRDiscSkyNulls.test.js.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const F = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRLatticeFit.js" ) ).context;

const HALPHA_S = 0.65628/3.76;
const s_report = {};
const s_scenes = {};

function Scene( name, options )
{
   const key = name + JSON.stringify( options || {} );
   if ( s_scenes[key] === undefined )
      s_scenes[key] = S.MLRStandardScene( name, options || {} );
   return s_scenes[key];
}

function LatticeTruth( scene )
{
   return scene.truth.components.find( c => c.part === "lattice" );
}

/*
 * The lattice state of the truth (the auto order cap), shifted by (dx, dy)
 * full-scale pixels.
 */
function TruthState( scene, dx, dy )
{
   const t = LatticeTruth( scene );
   const d = (dx || 0)/scene.scale;
   const e = (dy || 0)/scene.scale;
   return { K: t.K, s: t.s, discRadius: t.discRadius, epsilon: t.epsilon, vanes: null, gradient: 0, band: t.band,
            bandShape: t.bandShape, passbandSamples: 1, phi: 0, maxOrder: 0,
            cx: t.patternCentre.x + d, cy: t.patternCentre.y + e, sx: scene.truth.star.x + d, sy: scene.truth.star.y + e };
}

/*
 * A held solve's inputs on a scene: { problem, level, y, w, basis } at a
 * factor, the truth's state, the sky term on or off. extra: problem fields
 * (discSkyPatch), exclusion (the region's left-out areas).
 */
function Held( scene, factor, sky, extra, exclusion, state )
{
   const maps = F.MLRBuildMaps( scene.composite, scene.width, scene.height, factor );
   const star = scene.truth.star;
   const problem = Object.assign( { fullWidth: scene.width, fullHeight: scene.height,
                                    star: { x: star.x, y: star.y, rCore: star.rCore }, edgeWidth: 0, discSky: sky },
                                  extra || {} );
   const level = F.MLRLatticeLevel( problem, factor );
   const region = F.MLRLatticeRegionWeights( problem, level.grid, { exclusion: exclusion || null } );
   const ch = F.MLRLatticeChannelData( maps, problem, region, {} )[0];
   const basis = F.MLRLatticeBasis( level, state || TruthState( scene ), problem );
   return { problem, level, y: Float64Array.from( ch.mean ), w: Float64Array.from( ch.wMean ), basis };
}

/*
 * The sky columns of a solution's patches, dense on the grid (1, u, v).
 */
function SkyColumns( level, patches )
{
   const W = level.grid.width;
   const n = level.grid.n;
   const cols = [];
   for ( const p of patches )
   {
      const c0 = new Float64Array( n );
      const cu = new Float64Array( n );
      const cv = new Float64Array( n );
      for ( let j = p.j0; j <= p.j1; ++j )
      {
         const span = F.MLRLatticeSkySpan( p, j, W );
         for ( let i = span.i0; i <= span.i1; ++i )
         {
            const q = j*W + i;
            c0[q] = 1;
            cu[q] = (i - p.cx)/p.rp;
            cv[q] = (j - p.cy)/p.rp;
         }
      }
      cols.push( c0, cu, cv );
   }
   return cols;
}

/*
 * The dense solve of the same columns: every column's ring projection,
 * every weighted product summed over the grid, the polynomial eliminated
 * with the system's factor, the sky block with the same stabiliser, the
 * classes by the same NNLS and ridge. Returns the class amplitudes.
 */
function DenseSolve( sys, level, images, patches )
{
   const P = 5;
   const n = level.grid.n;
   const cols = SkyColumns( level, patches );
   const nL = cols.length;
   for ( const im of images )
   {
      const c = new Float64Array( n );
      for ( let k = 0; k < im.index.length; ++k )
         c[im.index[k]] = im.value[k];
      cols.push( c );
   }
   const M = cols.length;
   const m = M - nL;
   const proj = cols.map( c => F.MLRLatticeProject( sys, c ) );
   const w = sys.w;
   const G = new Float64Array( M*M );
   const b = new Float64Array( M );
   const Ncq = new Float64Array( M*P );
   for ( let a = 0; a < M; ++a )
   {
      const pa = proj[a];
      for ( let q = 0; q < n; ++q )
         if ( w[q] > 0 && pa[q] !== 0 )
         {
            b[a] += w[q]*pa[q]*sys.yt[q];
            for ( let e = 0; e < P; ++e )
               Ncq[a*P + e] += w[q]*pa[q]*sys.qt[e][q];
         }
      for ( let c = 0; c <= a; ++c )
      {
         const pc = proj[c];
         let s = 0;
         for ( let q = 0; q < n; ++q )
            if ( w[q] > 0 )
               s += w[q]*pa[q]*pc[q];
         G[a*M + c] = G[c*M + a] = s;
      }
   }
   const V = [];
   for ( let a = 0; a < M; ++a )
      V.push( F.MLRCholeskySolve( sys.Lqq, P, Ncq.subarray( a*P, a*P + P ) ) );
   const Np = new Float64Array( M*M );
   const bp = new Float64Array( M );
   for ( let a = 0; a < M; ++a )
   {
      let s = b[a];
      for ( let e = 0; e < P; ++e )
         s -= Ncq[a*P + e]*sys.uq[e];
      bp[a] = s;
      for ( let c = 0; c < M; ++c )
      {
         let v = G[a*M + c];
         for ( let e = 0; e < P; ++e )
            v -= Ncq[a*P + e]*V[c][e];
         Np[a*M + c] = v;
      }
   }
   const GL = new Float64Array( nL*nL );
   let trace = 0;
   for ( let a = 0; a < nL; ++a )
   {
      for ( let c = 0; c < nL; ++c )
         GL[a*nL + c] = Np[a*M + c];
      trace += GL[a*nL + a];
   }
   for ( let a = 0; a < nL; ++a )
      GL[a*nL + a] += 1e-7*trace/nL;
   const inv = F.MLRCholeskyInverse( F.MLRCholesky( GL, nL ), nL );
   const Nt = new Float64Array( m*m );
   const bt = new Float64Array( m );
   for ( let j = 0; j < m; ++j )
   {
      const row = new Float64Array( nL );
      for ( let a = 0; a < nL; ++a )
         for ( let c = 0; c < nL; ++c )
            row[a] += inv[a*nL + c]*Np[c*M + nL + j];
      let s = bp[nL + j];
      for ( let a = 0; a < nL; ++a )
         s -= row[a]*bp[a];
      bt[j] = s;
      for ( let k = 0; k < m; ++k )
      {
         let v = Np[(nL + j)*M + nL + k];
         for ( let a = 0; a < nL; ++a )
            v -= row[a]*Np[a*M + nL + k];
         Nt[j*m + k] = v;
      }
   }
   for ( let j = 0; j < m; ++j )
      for ( let k = 0; k < j; ++k )
         Nt[j*m + k] = Nt[k*m + j] = 0.5*(Nt[j*m + k] + Nt[k*m + j]);
   const Nr = Float64Array.from( Nt );
   F.MLRAddRidge( Nr, m, 1e-4 );
   return F.MLRSolveNNLSNormal( Nr, bt, m ).x;
}

/*
 * True when some block lies in two patches.
 */
function Overlaps( level, patches )
{
   const W = level.grid.width;
   const seen = new Uint8Array( level.grid.n );
   for ( const p of patches )
      for ( let j = p.j0; j <= p.j1; ++j )
      {
         const span = F.MLRLatticeSkySpan( p, j, W );
         for ( let i = span.i0; i <= span.i1; ++i )
         {
            if ( seen[j*W + i] )
               return true;
            seen[j*W + i] = 1;
         }
      }
   return false;
}

/*
 * The fit options of a scene (as MLRLatticeFit.test.js gives them).
 */
function FitOptions( scene, extra )
{
   const ghosts = scene.truth.components.filter( c => c.part === "zero" ).map( z => ( {
      cx: z.centre.x, cy: z.centre.y, R0: Math.max( ...z.R0 ), edgeWidth: Math.max( ...z.edgeWidth ) } ) );
   return Object.assign( { star: scene.truth.star, focalRatio: scene.truth.instrument.focalRatio,
                           obstruction: scene.truth.instrument.obstruction, sImgUm: 7.52*scene.scale, pitchUm: 3.76,
                           ghostEdges: ghosts, s: HALPHA_S, maxLattices: 1 }, extra || {} );
}

function Seconds( fn )
{
   const t = process.hrtime.bigint();
   const value = fn();
   return { value, seconds: Number( process.hrtime.bigint() - t )/1e9 };
}

// ----------------------------------------------------------------------------
// discSkyDense
// ----------------------------------------------------------------------------

Test( "discSkyDense: the patch-wise solve equals a dense solve of the same columns", () =>
{
   const sc = Scene( "obstructed", { scale: 16 } );
   const t = LatticeTruth( sc );
   // clean: the first orders, patches of one reach (none overlap);
   // overlapping: every order, 1.6; a patch cut by the frame (the pattern
   // moved left by 2 spacings); an exclusion over the whole patch of the
   // (1,0) disc (and parts of its neighbours')
   const spacing = t.ladder[0]*sc.scale;
   const overlapping = Held( sc, 2, true );
   const p10 = overlapping.basis.images.discSky.patches.find( p => p.m === 1 && p.n === 0 );
   const exclusion = { areas: [ [ F.MLRToFull( p10.cx - p10.rp - 1, 2 ), F.MLRToFull( p10.cy - p10.rp - 1, 2 ),
                                  F.MLRToFull( p10.cx + p10.rp + 1, 2 ), F.MLRToFull( p10.cy + p10.rp + 1, 2 ) ] ] };
   const cases = [
      { name: "clean", h: Held( sc, 2, true, { discSkyPatch: 1.0 }, null, Object.assign( TruthState( sc ), { maxOrder: 1 } ) ) },
      { name: "overlapping", h: overlapping },
      { name: "cut by the frame", h: Held( sc, 2, true, {}, null, TruthState( sc, -2*spacing, 0 ) ) },
      { name: "exclusion", h: Held( sc, 2, true, {}, exclusion ) }
   ];
   const report = {};
   for ( const c of cases )
   {
      const h = c.h;
      const sys = F.MLRLatticeSystem( h.level, h.y, h.w );
      const sol = F.MLRLatticeSolveSystem( sys, h.basis.images );
      assert.ok( sol.sky !== undefined, c.name + ": a sky solve" );
      const patches = h.basis.images.discSky.patches;
      if ( c.name === "clean" )
         assert.ok( !Overlaps( h.level, patches ), "clean: no block in two patches" );
      if ( c.name === "overlapping" )
         assert.ok( Overlaps( h.level, patches ), "overlapping: blocks in two patches" );
      if ( c.name === "cut by the frame" )
         assert.ok( patches.some( p => p.cx - p.rp < 0 && p.cx > 0 ), "a patch cut by the frame's left edge" );
      if ( c.name === "exclusion" )
         assert.ok( sol.sky.patches.length < patches.length, "the excluded patch has no term" );
      const x = DenseSolve( sys, h.level, h.basis.images, sol.sky.patches );
      let largest = 0;
      let worst = 0;
      for ( let j = 0; j < x.length; ++j )
      {
         largest = Math.max( largest, Math.abs( x[j] ) );
         worst = Math.max( worst, Math.abs( x[j] - sol.x[j] ) );
      }
      assert.ok( largest > 0, c.name + ": amplitudes" );
      assert.ok( worst <= 1e-9*largest, c.name + ": patch-wise against dense " + worst/largest );
      report[c.name] = { patches: patches.length, terms: sol.sky.patches.length, relative: worst/largest };
   }
   s_report.dense = report;
} );

// ----------------------------------------------------------------------------
// discSkyTerm
// ----------------------------------------------------------------------------

Test( "discSkyTerm: planes planted under the discs are taken by the sky term (hard)", () =>
{
   const sc = Scene( "obstructed" );
   const t = LatticeTruth( sc );
   const h = Held( sc, 2, true );
   const patches = h.basis.images.discSky.patches;
   // a plane under each disc, level and slopes random in +/- 5 times the
   // lattice's largest class amplitude
   let seed = 12345;
   const Random = () =>
   {
      seed = (seed*1103515245 + 12345) % 2147483648;
      return seed/2147483648;
   };
   const A = 5*Math.max( ...Object.values( t.amplitudes[0] ) );
   const W = h.level.grid.width;
   const planes = new Float64Array( h.y.length );
   for ( const p of patches )
   {
      const c0 = A*(2*Random() - 1);
      const cu = A*(2*Random() - 1);
      const cv = A*(2*Random() - 1);
      for ( let j = p.j0; j <= p.j1; ++j )
      {
         const span = F.MLRLatticeSkySpan( p, j, W );
         for ( let i = span.i0; i <= span.i1; ++i )
            planes[j*W + i] += c0 + cu*(i - p.cx)/p.rp + cv*(j - p.cy)/p.rp;
      }
   }
   const planted = h.y.map( ( v, q ) => v + planes[q] );
   const plain = h.basis.images.slice();
   function Solve( y, images )
   {
      const r = F.MLRLatticeRobustSolve( h.level, y, h.w, images );
      const res = F.MLRLatticeResidual( r.sys, images, r.solution );
      let s2 = 0;
      let count = 0;
      for ( let q = 0; q < res.length; ++q )
         if ( h.w[q] > 0 && planes[q] !== 0 )
         {
            s2 += res[q]*res[q];
            ++count;
         }
      return { x: r.solution.x, rms: Math.sqrt( s2/count ) };
   }
   const cleanSky = Solve( h.y, h.basis.images );
   const plantedSky = Solve( planted, h.basis.images );
   const cleanPlain = Solve( h.y, plain );
   const plantedPlain = Solve( planted, plain );
   const ids = h.basis.classes.map( c => c.id );
   const rows = {};
   let worstSky = 0;
   let worstPlain = 0;
   for ( let k = 0; k < t.classes.length; ++k )
   {
      const j = ids.indexOf( t.classes[k] );
      const truth = t.amplitudes[0][k];
      const sky = Math.abs( plantedSky.x[j]/cleanSky.x[j] - 1 );
      const off = Math.abs( plantedPlain.x[j]/cleanPlain.x[j] - 1 );
      worstSky = Math.max( worstSky, sky );
      worstPlain = Math.max( worstPlain, off );
      rows[t.classes[k]] = { truth, cleanPlain: cleanPlain.x[j], cleanSky: cleanSky.x[j], plantedSky: plantedSky.x[j],
                             plantedPlain: plantedPlain.x[j] };
   }
   s_report.term = { classes: rows, worstSky, worstPlain, rms: { cleanPlain: cleanPlain.rms, cleanSky: cleanSky.rms,
                     plantedSky: plantedSky.rms, plantedPlain: plantedPlain.rms } };
   // with the sky term the planted planes change no class by 5 %, and none
   // is left in the residual; without it a class is off by more than 30 %
   assert.ok( worstSky <= 0.05, "with discSky: a class moved by " + worstSky );
   assert.ok( plantedSky.rms <= 1.05*cleanSky.rms, "the residual keeps the planes: " + plantedSky.rms + " / " + cleanSky.rms );
   assert.ok( worstPlain > 0.30, "without discSky the planes move a class by only " + worstPlain );
   assert.ok( plantedPlain.rms > 2*cleanPlain.rms, "without discSky the planes stay in the residual" );
   // the patches at factor 4 and 8: the same centres, radii within one
   // block of the coarser grid
   const b4 = Held( sc, 4, true ).basis.images.discSky.patches;
   const b8 = Held( sc, 8, true ).basis.images.discSky.patches;
   let matched = 0;
   let worstRadius = 0;
   for ( const p8 of b8 )
   {
      const p4 = b4.find( p => p.cls === p8.cls && p.m === p8.m && p.n === p8.n );
      if ( p4 === undefined )
         continue;
      ++matched;
      assert.ok( Math.abs( F.MLRToFull( p4.cx, 4 ) - F.MLRToFull( p8.cx, 8 ) ) < 1e-6 &&
                 Math.abs( F.MLRToFull( p4.cy, 4 ) - F.MLRToFull( p8.cy, 8 ) ) < 1e-6, "the same centre" );
      worstRadius = Math.max( worstRadius, Math.abs( 4*p4.rp - 8*p8.rp ) );
   }
   assert.ok( matched >= 0.9*Math.max( b4.length, b8.length ), "matched patches " + matched + " of " + b8.length );
   assert.ok( worstRadius <= 8, "patch radius differs by " + worstRadius + " px between factors 4 and 8" );
   s_report.term.factors = { f4: b4.length, f8: b8.length, matched, worstRadiusPx: worstRadius*sc.scale };
} );

// ----------------------------------------------------------------------------
// discSkyInert
// ----------------------------------------------------------------------------

Test( "discSkyInert: a basis and a solve without discSky build no patch", () =>
{
   const sc = Scene( "obstructed", { scale: 16 } );
   const before = JSON.stringify( F.MLRDiscSkyCounters() );
   const h = Held( sc, 2, false );
   const g = Held( sc, 2, undefined );
   assert.equal( h.basis.images.discSky, undefined );
   assert.equal( g.basis.images.discSky, undefined );
   const sys = F.MLRLatticeSystem( h.level, h.y, h.w );
   const a = F.MLRLatticeSolveSystem( sys, h.basis.images );
   const b = F.MLRLatticeSolveSystem( sys, g.basis.images );
   assert.equal( a.sky, undefined );
   for ( let j = 0; j < a.x.length; ++j )
      assert.ok( Object.is( a.x[j], b.x[j] ), "class " + j );
   assert.equal( JSON.stringify( F.MLRDiscSkyCounters() ), before, "no patch built, no sky solve" );
} );

Test( "discSkyInert: fits with discSky absent and false are the same, bit for bit", () =>
{
   for ( const [ name, options ] of [ [ "obstructed", {} ], [ "obstructed", { nebula: true } ] ] )
   {
      const sc = Scene( name, options );
      const maps = F.MLRBuildMaps( sc.composite, sc.width, sc.height, 2 );
      const before = JSON.stringify( F.MLRDiscSkyCounters() );
      const a = F.MLRFitLattice( maps, FitOptions( sc ) );
      const b = F.MLRFitLattice( maps, FitOptions( sc, { discSky: false } ) );
      assert.equal( JSON.stringify( F.MLRDiscSkyCounters() ), before, name + ": no patch built" );
      const Text = r => JSON.stringify( r.lattices, ( k, v ) => ArrayBuffer.isView( v ) ? Array.from( v ) : v );
      assert.equal( Text( a ), Text( b ), name );
      assert.equal( a.lattices[0].discSky, undefined, "no flag" );
   }
}, { slow: true } );

// ----------------------------------------------------------------------------
// discSkyTime
// ----------------------------------------------------------------------------

Test( "discSkyTime: a fit with discSky takes at most 3 times the fit without", () =>
{
   const rows = {};
   for ( const [ name, options ] of [ [ "obstructed", {} ], [ "obstructed", { nebula: true } ] ] )
   {
      const sc = Scene( name, options );
      const t = LatticeTruth( sc );
      const maps = F.MLRBuildMaps( sc.composite, sc.width, sc.height, 2 );
      // the blind fit, and the marked fit's kind: from a start, no scan
      const start = { K: t.K*1.01, s: t.s, patternCentre: { x: t.patternCentre.x, y: t.patternCentre.y } };
      const row = {};
      for ( const [ kind, extra ] of [ [ "blind", {} ], [ "started", { initial: start, aliasTest: false } ] ] )
      {
         const plain = Seconds( () => F.MLRFitLattice( maps, FitOptions( sc, extra ) ) );
         const sky = Seconds( () => F.MLRFitLattice( maps, FitOptions( sc, Object.assign( { discSky: true }, extra ) ) ) );
         const L = sky.value.lattices[0];
         assert.equal( L.discSky, true, "the lattice is marked" );
         row[kind] = { plain: plain.seconds, sky: sky.seconds, ratio: sky.seconds/plain.seconds,
                       evaluations: [ plain.value.evaluations, sky.value.evaluations ],
                       KPlain: plain.value.lattices[0].K*sc.scale, KSky: L.K*sc.scale, KTruth: t.K*sc.scale };
         // the marked fit's kind (a start, no scan) is the one discSky is
         // used for; a blind fit is recorded only (on the nebula scene the
         // plain scan refines nothing, so the two fits do different work)
         if ( kind === "started" )
            assert.ok( sky.seconds <= 3*plain.seconds, name + " " + kind + ": " + sky.seconds.toFixed( 2 ) + " s against " +
                       plain.seconds.toFixed( 2 ) + " s" );
      }
      rows[name + JSON.stringify( options )] = row;
   }
   s_report.time = rows;
}, { slow: true } );

Test( "M11h discSky measurements (printed)", () =>
{
   console.log( "      M11h discSky: " + JSON.stringify( s_report, ( k, v ) =>
      (typeof v === "number") ? Number( v.toPrecision( 4 ) ) : (ArrayBuffer.isView( v ) ? Array.from( v ) : v ) ) );
} );

// ----------------------------------------------------------------------------
// EOF MLRDiscSky.test.js - Released 2026-12-02
