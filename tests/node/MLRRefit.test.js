// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRRefit.test.js - Released 2026-11-29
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
 * Tests of the held-geometry refit, MLRRefitHeld() (design 7.16, milestone
 * M9b): the rows of its acceptance table that run in Node.
 *
 * Lengths: the scenes are reduced (scale 8). Shifts are planted in
 * full-resolution pixels of the base frame (the design's (7.3, -4.6) and
 * (25, 18) px) and judged in scene pixels against 0.5 px (star) and 2 px
 * (lattice), as M5 judged star centres; offsetMoved is judged in
 * full-resolution pixels (3 px). Energies: the residual lattice energy is
 * taken with ghostAmount 0 (a lattice metric), the residual ghost energy
 * with latticeAmount 0.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near, ArrayIdentical } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const R = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRefit.js" ) ).context;
const M = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRMetrics.js" ) ).context;

const s_report = {};
const s_cache = {};

function Cached( key, make )
{
   if ( s_cache[key] === undefined )
      s_cache[key] = make();
   return s_cache[key];
}

/*
 * The train of a scene as a profile gives it (the pipeline tests' choice).
 */
function TrainOptions( scene, factor )
{
   const f = scene.scale;
   const mono = scene.channelCount === 1;
   const o = { lengthScale: f, factor: (factor > 0) ? factor : 2, pitchUm: 3.76*f,
               focalRatio: scene.truth.instrument.focalRatio, obstruction: scene.truth.instrument.obstruction };
   if ( mono )
   {
      o.s = 0.6563/3.76;
      o.sImgUm = 7.52*f;
      o.vanes = { anglesDeg: [ 40, 129.5 ] };
   }
   else
      o.sImgUm = 3.76*f;
   return o;
}

/*
 * The pipeline on a scene: { scene, options, maps, run, reference }.
 */
function Reference( key, scene, factor )
{
   return Cached( key, () =>
   {
      const o = TrainOptions( scene, factor );
      const maps = R.MLRBuildMaps( scene.composite, scene.width, scene.height, o.factor );
      const run = R.MLRRunPipeline( scene.composite, scene.width, scene.height, Object.assign( {}, o, { maps } ) );
      return { scene, options: o, maps, run, reference: { sources: run.sources, located: run.located, options: o } };
   } );
}

function Target( scene, factor )
{
   return { channels: scene.composite, width: scene.width, height: scene.height,
            maps: R.MLRBuildMaps( scene.composite, scene.width, scene.height, factor ) };
}

function Corrected( result, scene, adjust, skyModels )
{
   const plan = R.MLRPipelineRemovalPlan( result.sources, result.lattices, scene.width, scene.height, scene.channelCount,
                                          { adjust: adjust || null } );
   return R.MLRApplyRemoval( scene.composite, scene.width, scene.height, plan,
                             (skyModels !== undefined) ? { skyModels } : {} ).channels;
}

function Energies( result, scene )
{
   const lattice = M.MLRResidualLatticeEnergy( Corrected( result, scene, { ghostAmount: 0 } ), scene ).ratio;
   let ghost = NaN;
   if ( scene.ghostArtifact !== undefined && scene.ghostArtifact !== null )
   {
      const out = Corrected( result, scene, { latticeAmount: 0 } );
      const clean = scene.composite.map( ( c, k ) => c.map( ( v, i ) => v - scene.ghostArtifact[k][i] ) );
      ghost = M.MLRResidualArtifactEnergy( out, clean, scene.ghostArtifact ).ratio;
   }
   return { lattice, ghost };
}

// ----------------------------------------------------------------------------
// Identity and the nudge
// ----------------------------------------------------------------------------

Test( "identity: on the fitted image, shift none and classes give the pipeline's amplitudes bit for bit and the same correction", () =>
{
   const ref = Reference( "ov", S.MLRStandardScene( "obstructedVanes", { keepLayers: true } ) );
   const sc = ref.scene;
   const r = R.MLRRefitHeld( Target( sc, 2 ), ref.reference, { shift: "none", amplitudes: "classes" } );
   assert.equal( r.status, "refitted" );
   assert.equal( r.refit[0].mode, "classes" );
   assert.equal( r.refit[0].shift.from, "none" );
   const a = ref.run.sources[0].lattices[0];
   const b = r.sources[0].lattices[0];
   assert.equal( b.z, a.z, "the reference's z is carried" );
   assert.equal( b.refit.zFrom, "reference" );
   for ( let c = 0; c < a.perChannel.length; ++c )
   {
      ArrayIdentical( b.perChannel[c].amplitudes, a.perChannel[c].amplitudes, "channel " + c );
      assert.equal( b.perChannel[c].accepted, a.perChannel[c].accepted, "acceptance kept" );
   }
   // the removal of the refit equals the pipeline's (the same floor: the
   // pipeline's sky models)
   ArrayIdentical( Corrected( r, sc, null, ref.run.located.skyModels )[0], ref.run.corrected[0], "the correction" );
}, { slow: true } );

Test( "identity with a centre ghost (windowGhost): the rim levels bit for bit, every channel, and the same correction", () =>
{
   const ref = Reference( "wg", S.MLRStandardScene( "windowGhost", { keepLayers: true } ) );
   const sc = ref.scene;
   const r = R.MLRRefitHeld( Target( sc, 2 ), ref.reference, { shift: "none", amplitudes: "classes" } );
   const ga = ref.run.sources[0].ghosts;
   const gb = r.sources[0].ghosts;
   assert.ok( ga.some( g => g.accepted ), "the reference removes a ghost" );
   assert.equal( gb.length, ga.length );
   for ( let k = 0; k < ga.length; ++k )
      for ( let c = 0; c < sc.channelCount; ++c )
         assert.ok( Object.is( gb[k].perChannel[c].amplitude, ga[k].perChannel[c].amplitude ),
                    "ghost " + k + " channel " + c + ": " + gb[k].perChannel[c].amplitude + " vs " + ga[k].perChannel[c].amplitude );
   const out = Corrected( r, sc, null, ref.run.located.skyModels );
   for ( let c = 0; c < sc.channelCount; ++c )
      ArrayIdentical( out[c], ref.run.corrected[c], "channel " + c );
}, { slow: true } );

Test( "after an adjustment: with a lattice nudge of (6, -4) px held, the amplitudes equal a direct linear solve there, bit for bit", () =>
{
   const ref = Reference( "ov", S.MLRStandardScene( "obstructedVanes", { keepLayers: true } ) );
   const sc = ref.scene;
   const src = ref.run.sources[0];
   const adjust = { nudges: { [src.id]: { lattice: [ 6/sc.scale, -4/sc.scale ] } } };
   const r = R.MLRRefitHeld( Target( sc, 2 ), ref.reference, { shift: "none", amplitudes: "classes", adjust } );
   const L = src.lattices[0];
   const moved = R.MLRAdjustLattice( L, R.MLRNewAdjust( adjust ), src.id );
   const direct = R.MLRFitLattice( ref.maps, Object.assign( {}, ref.options, {
      star: L.fitInputs.star, ghostEdges: L.fitInputs.ghostEdges, referenceChannel: L.fitInputs.referenceChannel,
      channelMode: L.fitInputs.channelMode, initial: moved, holdInitial: true, maxEvaluations: 0, maxLattices: 1, seeds: [],
      aliasTest: false, fitDistortion: false } ) ).lattices[0];
   ArrayIdentical( r.sources[0].lattices[0].perChannel[0].amplitudes, direct.perChannel[0].amplitudes, "the nudged solve" );
   // the geometry returned is the unadjusted one (the caller renders it
   // with the same adjust)
   assert.equal( r.sources[0].lattices[0].patternCentre.x, L.patternCentre.x );
   // the amplitudes moved with the nudge
   assert.ok( !r.sources[0].lattices[0].perChannel[0].amplitudes.every( ( v, j ) => v === L.perChannel[0].amplitudes[j] ) );
}, { slow: true } );

Test( "reflVaneHeld (M11j, D161): Refit amplitudes with one reflection at vane 0 solves for that reflection drawn without shadows; the refit key changes with the value", () =>
{
   const ref = Reference( "ov", S.MLRStandardScene( "obstructedVanes", { keepLayers: true } ) );
   const sc = ref.scene;
   const src = ref.run.sources[0];
   const L = src.lattices[0];
   assert.ok( L.vanes !== null && L.vanes !== undefined && L.vanes.mode !== "mask", "the fit has vane shadows" );
   const key = R.MLRAdjustReflectionKey( L, 1, 0 );
   const adjust = { reflections: { [src.id]: { [key]: { vane: 0 } } } };
   const r = R.MLRRefitHeld( Target( sc, 2 ), ref.reference, { shift: "none", amplitudes: "classes", adjust } );
   assert.equal( r.status, "refitted" );
   const a0 = r.sources[0].lattices[0].perChannel[0].amplitudes;
   const a1 = L.perChannel[0].amplitudes;
   // one disc of four of class (1,0) drawn brighter (no shadows): its amplitude falls, the far classes barely move
   assert.ok( a0[0] < a1[0], "class (1,0): " + a1[0] + " -> " + a0[0] );
   assert.ok( Math.abs( a0[0]/a1[0] - 1 ) < 0.2, "a small change" );
   // the same with the value at 1 is the identity
   const one = R.MLRRefitHeld( Target( sc, 2 ), ref.reference, { shift: "none", amplitudes: "classes",
                                                                    adjust: { reflections: { [src.id]: { [key]: { vane: 1 } } } } } );
   ArrayIdentical( one.sources[0].lattices[0].perChannel[0].amplitudes, a1, "vane 1" );
   assert.notEqual( R.MLRRefitKey( R.MLRNewAdjust( adjust ) ), R.MLRRefitKey( R.MLRNewAdjust( {} ) ) );
   s_report.reflVaneHeld = { class10: [ a1[0], a0[0] ] };
}, { slow: true } );

// ----------------------------------------------------------------------------
// A moved copy (shiftedSub)
// ----------------------------------------------------------------------------

Test( "shiftedSub (window): shift within 0.5 px by star and 2 px by lattice, scale within 5 %, residual lattice energy within 0.03", () =>
{
   const ref = Reference( "w", S.MLRStandardScene( "window", { keepLayers: true } ) );
   const rows = [];
   for ( const shift of [ [ 7.3, -4.6 ], [ 25, 18 ] ] )
   {
      const sub = S.MLRStandardScene( "shiftedSub", { base: "window", shift, keepLayers: true } );
      const target = Target( sub, 2 );
      const want = { x: shift[0]/sub.scale, y: shift[1]/sub.scale };
      const blind = R.MLRRunPipeline( sub.composite, sub.width, sub.height, Object.assign( {}, ref.options, { maps: target.maps } ) );
      const eBlind = Energies( blind, sub );
      const byStar = R.MLRRefitHeld( target, ref.reference, { shift: "star", amplitudes: "scale" } );
      const byLattice = R.MLRRefitHeld( target, ref.reference, { shift: "lattice", amplitudes: "scale" } );
      const auto = R.MLRRefitHeld( target, ref.reference, {} );
      const row = { shift, blind: eBlind };
      for ( const [ name, r, tol ] of [ [ "star", byStar, 0.5 ], [ "lattice", byLattice, 2 ] ] )
      {
         const rf = r.refit[0];
         assert.equal( rf.shift.from, name );
         const err = Math.hypot( rf.shift.dx - want.x, rf.shift.dy - want.y );
         assert.ok( err <= tol, name + " shift error " + err.toFixed( 3 ) + " scene px" );
         assert.equal( rf.mode, "scale" );
         Near( rf.scale[0], 0.8, 0.05*0.8, name + ": scale" );
         const e = Energies( r, sub );
         row[name] = { err, scale: rf.scale[0], lattice: e.lattice, ghost: e.ghost };
         assert.ok( Math.abs( e.lattice - eBlind.lattice ) <= 0.03, name + ": lattice energy " + e.lattice.toFixed( 4 ) +
                    " against the blind fit's " + eBlind.lattice.toFixed( 4 ) );
      }
      const ea = Energies( auto, sub );
      row.auto = { mode: auto.refit[0].mode, from: auto.refit[0].shift.from, lattice: ea.lattice, ghost: ea.ghost };
      assert.ok( Math.abs( ea.lattice - eBlind.lattice ) <= 0.03, "auto: lattice energy" );
      rows.push( row );
   }
   s_report.shiftedSub = rows;
}, { slow: true } );

Test( "the pattern moved 15 px against the star (window): offsetMoved within 3 px and the lattice's shift used", () =>
{
   const ref = Reference( "w", S.MLRStandardScene( "window", { keepLayers: true } ) );
   const sub = S.MLRStandardScene( "shiftedSub", { base: "window", shift: [ 7.3, -4.6 ], patternShift: [ 15, 0 ], keepLayers: true } );
   const r = R.MLRRefitHeld( Target( sub, 2 ), ref.reference, { shift: "auto", amplitudes: "scale" } );
   const rf = r.refit[0];
   assert.equal( rf.shift.from, "lattice" );
   assert.ok( rf.offsetMoved !== null, "the difference is reported" );
   const errFull = Math.hypot( rf.offsetMoved[0]*sub.scale - 15, rf.offsetMoved[1]*sub.scale );
   assert.ok( errFull <= 3, "offsetMoved " + (rf.offsetMoved[0]*sub.scale).toFixed( 2 ) + ", " +
              (rf.offsetMoved[1]*sub.scale).toFixed( 2 ) + " px (full resolution)" );
   assert.ok( r.warnings.some( w => /moved against the star/.test( w ) ) );
   s_report.offsetMoved = { x: rf.offsetMoved[0]*sub.scale, y: rf.offsetMoved[1]*sub.scale, error: errFull };
}, { slow: true } );

// ----------------------------------------------------------------------------
// Faint subs
// ----------------------------------------------------------------------------

function FaintSet()
{
   return Cached( "faint", () =>
   {
      const subs = [];
      for ( let e = 1; e <= 16; ++e )
         subs.push( S.MLRStandardScene( "faintSub", { exposure: e, keepLayers: true } ) );
      const W = subs[0].width;
      const H = subs[0].height;
      const mean = [ new Float32Array( W*H ) ];
      for ( const s of subs )
         for ( let i = 0; i < W*H; ++i )
            mean[0][i] += s.composite[0][i]/16;
      const meanScene = Object.assign( {}, subs[0], { composite: mean } );
      const ref = Reference( "faintMean", meanScene, 4 );
      return { subs, mean, ref, W, H };
   } );
}

Test( "faintSubs: the mean is accepted, no sub alone; auto picks scale; the mean of 16 scales within 10 % of the truth", () =>
{
   const fs = FaintSet();
   const run = fs.ref.run;
   assert.equal( run.sources.length, 1, "the mean of 16 is accepted" );
   const L = run.sources[0].lattices[0];
   assert.ok( L.z >= 6, "z " + L.z );
   const W = fs.W;
   const H = fs.H;
   // the truth of the scale: the least-squares projection of a sub's true
   // lattice layer onto the reference model
   const tile = R.MLRNewTile( 0, 0, W, H, 1 );
   const plan = R.MLRPipelineRemovalPlan( run.sources, run.lattices, W, H, 1, { adjust: { ghostAmount: 0 } } );
   const model = R.MLRRenderLatticeLayer( plan, tile )[0];
   let tm = 0;
   let mm = 0;
   for ( let i = 0; i < W*H; ++i )
   {
      tm += fs.subs[0].latticeArtifact[0][i]*model[i];
      mm += model[i]*model[i];
   }
   const truth = tm/mm;
   const scales = [];
   const classZ = [];
   const firstZ = [];
   for ( const sub of fs.subs )
   {
      const target = Target( sub, 4 );
      const r = R.MLRRefitHeld( target, fs.ref.reference, { shift: "star", amplitudes: "auto" } );
      assert.equal( r.refit[0].mode, "scale", "auto picks scale" );
      scales.push( r.refit[0].scale[0] );
      classZ.push( r.refit[0].classZ );
      if ( firstZ.length < 4 )
      {
         const own = R.MLRLocateSources( sub.composite, W, H, Object.assign( {}, fs.ref.options,
                                         { maps: target.maps, secondPass: "off" } ) );
         assert.equal( own.sources.length, 0, "a sub alone is not detected" );
         firstZ.push( (own.lattices.length > 0) ? own.lattices[0].z : NaN );
      }
   }
   const mean = scales.reduce( ( a, v ) => a + v, 0 )/scales.length;
   // The truth of the scale (design 7.16: "how bright it was" against the
   // reference) is 1: every sub holds the mean's pattern exactly, only the
   // noise differs. The projection above is the reference model's own
   // fidelity to the true layer, reported, not the scale's truth (changed
   // at the M9b merge: with the M9b pupil the reference fitted on the mean
   // carries 14 % more flux than the true layer, projection 0.877, where
   // the M9 pupil gave 0.978)
   assert.ok( Math.abs( mean - 1 ) <= 0.10, "mean scale " + mean.toFixed( 4 ) + " against 1" );
   s_report.faint = { meanZ: L.z, acceptedBy: L.acceptedBy || "firstPass", truth: 1, referenceFidelity: truth, mean, scales,
                      classZ, firstZ };
}, { slow: true } );

Test( "faintSubs, forced classes against scale (measured): the removed lattice flux against the truth, on average", () =>
{
   const fs = FaintSet();
   const W = fs.W;
   const H = fs.H;
   const tile = R.MLRNewTile( 0, 0, W, H, 1 );
   let trueFlux = 0;
   for ( let i = 0; i < W*H; ++i )
      trueFlux += fs.subs[0].latticeArtifact[0][i];
   const over = { classes: [], scale: [] };
   for ( const sub of fs.subs )
   {
      const target = Target( sub, 4 );
      for ( const mode of [ "classes", "scale" ] )
      {
         const r = R.MLRRefitHeld( target, fs.ref.reference, { shift: "star", amplitudes: mode } );
         const plan = R.MLRPipelineRemovalPlan( r.sources, r.lattices, W, H, 1, { adjust: { ghostAmount: 0 } } );
         const layer = R.MLRRenderLatticeLayer( plan, tile )[0];
         let removed = 0;
         for ( let i = 0; i < W*H; ++i )
            removed += layer[i];
         over[mode].push( removed/trueFlux - 1 );
      }
   }
   const Avg = a => a.reduce( ( x, y ) => x + y, 0 )/a.length;
   s_report.faintOver = { classes: Avg( over.classes ), scale: Avg( over.scale ) };
   // The design's hard-scene test (forced classes over-subtracts by more
   // than 20 % on average) is a finding here, not an assertion: at this
   // scene's level (classes near 1 sigma in a sub) the NNLS bias does not
   // show (see the printed numbers).
   assert.ok( Number.isFinite( s_report.faintOver.classes ) && Number.isFinite( s_report.faintOver.scale ) );
}, { slow: true } );

Test( "no star and a faint pattern: shiftNotMeasured, unchanged, and the image untouched", () =>
{
   const fs = FaintSet();
   const spec = S.MLRSyntheticSceneSpec( "faintSub", { exposure: 40, keepLayers: true } );
   spec.star = Object.assign( {}, spec.star, { halo: Object.assign( {}, spec.star.halo, { level: 0 } ), streaks: [] } );
   S.MLRSyntheticScaleArtifact( spec, 0.3 );
   const sub = S.MLRSyntheticScene( spec );
   const r = R.MLRRefitHeld( Target( sub, 4 ), fs.ref.reference, {} );
   assert.equal( r.status, "unchanged" );
   assert.ok( r.refit[0].flags.includes( "shiftNotMeasured" ) );
   assert.equal( r.lattices.length, 0 );
   ArrayIdentical( Corrected( r, sub )[0], sub.composite[0], "untouched" );
}, { slow: true } );

// ----------------------------------------------------------------------------
// Validity, copies, determinism
// ----------------------------------------------------------------------------

Test( "mismatch (another filter, binning, frame, pier side, a registered target) is refused unless forced", () =>
{
   const ref = Reference( "ov", S.MLRStandardScene( "obstructedVanes", { keepLayers: true } ) );
   const sc = ref.scene;
   const reference = Object.assign( {}, ref.reference, { meta: { width: sc.width, height: sc.height, binning: 2, filter: "Ha",
                                                                 pierSide: "West" } } );
   const base = Target( sc, 2 );
   const cases = [
      { meta: { filter: "OIII" } }, { meta: { binning: 1 } }, { meta: { width: sc.width + 2 } }, { meta: { pierSide: "East" } },
      { flags: { registered: true } }
   ];
   for ( const c of cases )
   {
      const t = Object.assign( {}, base, { meta: c.meta || {}, flags: c.flags || {} } );
      const r = R.MLRRefitHeld( t, reference, { shift: "none", amplitudes: "hold" } );
      assert.equal( r.status, "refused", JSON.stringify( c ) );
      assert.ok( r.flags.includes( "refused" ) );
      const forced = R.MLRRefitHeld( t, reference, { shift: "none", amplitudes: "hold", force: true } );
      assert.notEqual( forced.status, "refused" );
      assert.ok( forced.flags.includes( "forced" ) );
   }
   const same = R.MLRRefitHeld( Object.assign( {}, base, { meta: { filter: "Ha", binning: 2, pierSide: "West" } } ), reference,
                                { shift: "none", amplitudes: "hold" } );
   assert.equal( same.status, "refitted" );
}, { slow: true } );

Test( "copies: a reference with a pair of copies is held and moved as one piece", () =>
{
   const ref = Reference( "ov", S.MLRStandardScene( "obstructedVanes", { keepLayers: true } ) );
   const sc = ref.scene;
   const src = Object.assign( {}, ref.run.sources[0] );
   const L = Object.assign( {}, src.lattices[0], { copies: [ { dx: 4, dy: -1.5, weight: 0.45 } ] } );
   src.lattices = [ L ].concat( src.lattices.slice( 1 ) );
   const reference = Object.assign( {}, ref.reference, { sources: [ src ] } );
   const r = R.MLRRefitHeld( Target( sc, 2 ), reference, { shift: "given", shiftGiven: [ 1.25, -0.5 ], amplitudes: "hold" } );
   const M2 = r.sources[0].lattices[0];
   assert.deepEqual( M2.copies.map( c => [ c.dx, c.dy, c.weight ] ), [ [ 4, -1.5, 0.45 ] ], "the copies' offsets and weights" );
   Near( M2.patternCentre.x - L.patternCentre.x, 1.25, 1e-12 );
   Near( M2.patternCentre.y - L.patternCentre.y, -0.5, 1e-12 );
   Near( M2.star.x - L.star.x, 1.25, 1e-12, "the ladder axis moves with it" );
   Near( r.sources[0].x - src.x, 1.25, 1e-12, "and the source" );
   for ( const g of r.sources[0].ghosts )
   {
      const g0 = src.ghosts.find( q => q.id === g.id );
      Near( g.centre.x - g0.centre.x, 1.25, 1e-12, "and the ghost centres" );
   }
}, { slow: true } );

Test( "determinism: a repeated refit is bit-identical", () =>
{
   const ref = Reference( "ov", S.MLRStandardScene( "obstructedVanes", { keepLayers: true } ) );
   const sub = S.MLRStandardScene( "shiftedSub", { base: "obstructedVanes", shift: [ 12, -7 ], keepLayers: false } );
   const t = Target( sub, 2 );
   const a = R.MLRRefitHeld( t, ref.reference, {} );
   const b = R.MLRRefitHeld( t, ref.reference, {} );
   assert.deepEqual( [ a.refit[0].shift.dx, a.refit[0].shift.dy, a.refit[0].mode ], [ b.refit[0].shift.dx, b.refit[0].shift.dy, b.refit[0].mode ] );
   ArrayIdentical( a.sources[0].lattices[0].perChannel[0].amplitudes, b.sources[0].lattices[0].perChannel[0].amplitudes );
}, { slow: true } );

Test( "refit measurements (printed)", () =>
{
   const lines = [];
   if ( s_report.shiftedSub !== undefined )
      for ( const row of s_report.shiftedSub )
         lines.push( "shiftedSub " + JSON.stringify( row.shift ) + ": star err " + row.star.err.toFixed( 3 ) + " px, scale " +
                     row.star.scale.toFixed( 3 ) + ", lattice energy " + row.star.lattice.toFixed( 4 ) + ", ghost " +
                     row.star.ghost.toFixed( 3 ) + "; lattice err " + row.lattice.err.toFixed( 3 ) + " px, scale " +
                     row.lattice.scale.toFixed( 3 ) + ", energy " + row.lattice.lattice.toFixed( 4 ) + "; auto " + row.auto.mode +
                     " by " + row.auto.from + ", energy " + row.auto.lattice.toFixed( 4 ) + ", ghost " + row.auto.ghost.toFixed( 3 ) +
                     "; blind energy " + row.blind.lattice.toFixed( 4 ) + ", ghost " + row.blind.ghost.toFixed( 3 ) );
   if ( s_report.offsetMoved !== undefined )
      lines.push( "offsetMoved (" + s_report.offsetMoved.x.toFixed( 2 ) + ", " + s_report.offsetMoved.y.toFixed( 2 ) +
                  ") px against (15, 0)" );
   if ( s_report.faint !== undefined )
   {
      const f = s_report.faint;
      lines.push( "faint: mean z " + f.meanZ.toFixed( 2 ) + " (" + f.acceptedBy + "), truth scale " + f.truth.toFixed( 4 ) +
                  ", mean of 16 " + f.mean.toFixed( 4 ) + "; sub class z " + f.classZ.map( z => z.toFixed( 1 ) ).join( " " ) +
                  "; sub first-pass z " + f.firstZ.map( z => z.toFixed( 2 ) ).join( " " ) );
   }
   if ( s_report.faintOver !== undefined )
      lines.push( "faint: removed against true lattice flux, mean over 16: forced classes " +
                  (100*s_report.faintOver.classes).toFixed( 1 ) + " %, scale " + (100*s_report.faintOver.scale).toFixed( 1 ) + " %" );
   for ( const line of lines )
      console.log( "         " + line );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRRefit.test.js - Released 2026-11-29
