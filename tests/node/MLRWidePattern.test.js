// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRWidePattern.test.js - Released 2026-12-27
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.9
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * A pattern almost as wide as the image, of a slow telescope whose header has
 * no focal ratio, turned against the image's rows (D370 to D373, design 7.77
 * to 7.79): the focal ratio from the telescope's name; the sizes tried when it
 * is not known; the turn; the edges from the reflections at the borders. The
 * null check of the sizes is with the other false patterns (R74).
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test, Near } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );
const { LEVELS } = require( "../../tools/check-regression.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;
const P = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const M = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRMetadata.js" ) ).context;
const L = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSourceLocate.js" ) ).context;
const T = PJSRNode.Load( path.join( ROOT, "tests", "pi", "MLRPiShared.js" ) ).context;

const SCALE = 8;
const K = 6000;
const HALPHA_S = 0.65628/2.315;
const RATIO = 10.3;

/*
 * The scene: 4144 x 2822 px at 1/8 size, the star in its middle, orders of
 * 1735 px; turn in degrees; light: the reflections' in units of the sky's.
 */
function Scene( turn, options )
{
   const o = Object.assign( { seed: 1, light: 0.006 }, options || {} );
   const spec = S.MLRSyntheticSceneSpec( "obstructedVanes", {} );
   const sky = spec.sky.level[0];
   const a = o.light*sky;
   spec.width = 4144;
   spec.height = 2822;
   spec.star.x = 1805;
   spec.star.y = 1681;
   spec.star.streaks = [];
   spec.nebula.amplitude = [ 0.004*sky ];
   spec.instrument = { focalRatio: RATIO, obstruction: 0.34 };
   spec.tilt = S.MLRSyntheticTiltFromOffset( 20, -15, K );
   spec.reflectors = [
      { id: "filter", kind: "filter", R0: K/(2*RATIO), zeroOrder: false, source: "profile", hMm: 13.9,
        lattice: { S: S.MLRFirstOrderSpacing( K, HALPHA_S ), band: 0.01, maxOrder: 1, tiedTo: null, epsilon: 0.34, gradient: 0,
                   phi: turn*Math.PI/180 } } ];
   spec.amplitudes = { filter: { lattice: [ [ a, 0.8*a ] ], latticeEdgeWidth: 16 } };
   spec.seed = o.seed;
   spec.scale = SCALE;
   return S.MLRSyntheticScene( spec );
}

function Input( scene, telescope )
{
   const um = String( 2*2.315*SCALE );
   const keywords = [ [ "XPIXSZ", um ], [ "YPIXSZ", um ], [ "XBINNING", String( 2*SCALE ) ], [ "YBINNING", String( 2*SCALE ) ], [ "FILTER", "'Ha'" ],
                      [ "FOCALLEN", "2093" ], [ "TELESCOP", "'" + telescope + "'" ] ];
   return { width: scene.width, height: scene.height, channelCount: 1, keywords: keywords.map( k => ( { name: k[0], value: k[1] } ) ),
            properties: [], history: [] };
}

function Plan( scene, telescope, extra )
{
   return T.MLRPlanRun( Input( scene, telescope ), Object.assign( { outputs: { corrected: false, mask: null, grid: false }, factor: 2,
      pipeline: { lengthScale: SCALE, fitDistortion: false } }, extra || {} ) );
}

const Run = ( scene, options ) => P.MLRRunPipeline( scene.composite, scene.width, scene.height, options );

// ----------------------------------------------------------------------------
// The telescope's name
// ----------------------------------------------------------------------------

Test( "telescopeNames (D370): the names that stand for one aperture, however they are written; others say nothing", () =>
{
   const Name = t => { const k = M.MLRKnownTelescope( t ); return (k !== null) ? k.name : null; };
   for ( const t of [ "Edge HD 800", "EdgeHD 8", "Celestron EdgeHD 8\"", "8\" EdgeHD", "EDGEHD800", "Celestron 8 EdgeHD" ] )
      assert.equal( Name( t ), "Celestron EdgeHD 8", t );
   for ( const [ t, name ] of [ [ "EdgeHD 9.25", "Celestron EdgeHD 9.25" ], [ "Edge HD 925", "Celestron EdgeHD 9.25" ], [ "EdgeHD 11", "Celestron EdgeHD 11" ],
                                [ "Edge HD 1100", "Celestron EdgeHD 11" ], [ "14\" EdgeHD", "Celestron EdgeHD 14" ], [ "PlaneWave CDK20", "PlaneWave CDK20" ],
                                [ "CDK 12.5", "PlaneWave CDK12.5" ], [ "FSQ-106EDX4", "Takahashi FSQ-106" ], [ "RASA 11 V2", "Celestron RASA 11" ],
                                [ "Epsilon-160ED", "Takahashi Epsilon-160" ], [ "Esprit 100ED", "Sky-Watcher Esprit 100" ] ] )
      assert.equal( Name( t ), name, t );
   for ( const t of [ "", null, "Telescope", "Newton 200", "EdgeHD", "EdgeHD 80", "C8", "8 inch", "CDK240", "ZWO ASI2600MM", "GTO V2 Mount" ] )
      assert.equal( Name( t ), null, String( t ) );
} );

Test( "telescopeRatio (D370): the header's focal length over the known aperture, with a reducer too; a typed value, a header value and a profile win; a focal length that the telescope cannot have says nothing", () =>
{
   const Of = ( keywords, train, options ) =>
      M.MLRMakeInstrument( M.MLRReadMetadata( keywords.map( k => ( { name: k[0], value: k[1] } ) ), [], {} ), null, train || null, options || {} );
   const name = [ "TELESCOP", "'Edge HD 800'" ];
   const a = Of( [ name, [ "FOCALLEN", "2093.2" ] ] );
   Near( a.instrument.focalRatio, 2093.2/203.2, 1e-9, "f/10.3" );
   assert.equal( a.sources.focalRatio, "telescope name:Celestron EdgeHD 8" );
   assert.ok( !a.missing.includes( "focalRatio" ) );
   Near( Of( [ name, [ "FOCALLEN", "1422" ] ] ).instrument.focalRatio, 7, 0.01, "with the 0.7 reducer" );
   for ( const f of [ "200", "8000" ] )
      assert.ok( Of( [ name, [ "FOCALLEN", f ] ] ).missing.includes( "focalRatio" ), f );
   assert.ok( Of( [ name ] ).missing.includes( "focalRatio" ), "no focal length" );
   assert.equal( Of( [ name, [ "FOCALLEN", "2093" ] ], null, { focalRatio: 9 } ).instrument.focalRatio, 9, "typed" );
   assert.equal( Of( [ name, [ "FOCALLEN", "2093" ], [ "FOCRATIO", "10" ] ] ).instrument.focalRatio, 10, "the header's own" );
   Near( Of( [ name, [ "FOCALLEN", "2093" ] ], { id: "t", apertureMm: 210, focalLengthMm: 2000, obstruction: 0.3 } ).instrument.focalRatio, 2093/210, 1e-9, "a profile's" );
} );

// ----------------------------------------------------------------------------
// The sizes tried
// ----------------------------------------------------------------------------

Test( "sizeOrder (D371): the usual size stands when it is accepted well inside its bounds; else the others one by one; one that leans on its bound is held against its neighbour", () =>
{
   // each size: [ accepted, the ratio fitted, score ]
   const Try = ( table, bright ) =>
   {
      const Fit = N => { const e = table[N] || [ false, N, 1 ]; return { lattices: [ { accepted: e[0], K: 2*e[1], discRadius: 1, z: 7, score: e[2] } ] }; };
      const asked = [];
      const usual = Object.keys( table ).find( k => Math.abs( k - 20/3 ) < 0.01 );
      const first = (usual !== undefined) ? Fit( usual ) : Fit( 20/3 );
      const r = L.MLRLocateTrySizes( first, N => { asked.push( N ); return Fit( N ); }, bright === true );
      assert.equal( r.accepted, r.fit.lattices[0].accepted );
      assert.ok( r.tried.every( t => t.bright === (bright === true) ), "how they were scanned" );
      return { N: r.focalRatio, asked: asked.join( " " ), same: r.fit === first };
   };
   assert.deepEqual( { ...Try( { 6.667: [ true, 6.8, 5 ] } ) }, { N: 0, asked: "", same: true } );
   assert.deepEqual( { ...Try( {} ) }, { N: 0, asked: "8.33 10.6 5 3.8", same: true } );
   assert.deepEqual( { ...Try( { 10.6: [ true, 10.3, 5 ] } ) }, { N: 10.6, asked: "8.33 10.6", same: false } );
   // accepted at 8.33 and leaning up: the next one is better, or is not
   assert.deepEqual( { ...Try( { 8.33: [ true, 9.6, 5 ], 10.6: [ true, 10.3, 6 ] } ) }, { N: 10.6, asked: "8.33 10.6", same: false } );
   assert.deepEqual( { ...Try( { 8.33: [ true, 9.6, 5 ], 10.6: [ true, 10.3, 4 ] } ) }, { N: 8.33, asked: "8.33 10.6", same: false } );
   assert.deepEqual( { ...Try( { 6.667: [ true, 5.7, 5 ], 5: [ false, 5, 9 ] } ) }, { N: 0, asked: "5", same: true } );
   assert.deepEqual( { ...Try( { 8.33: [ true, 8.4, 5 ] }, true ) }, { N: 8.33, asked: "8.33", same: false } );
} );

Test( "levels (D371, D372, D374): every earlier level tries no sizes, fits no turn and scans for no bright reflections, below the caller's own options", () =>
{
   for ( const level of Object.keys( LEVELS ) )
   {
      const o = P.MLRRegressionOptions( level );
      assert.equal( o.sizeTries, false, level );
      assert.equal( o.brightScan, false, level );
      assert.equal( o.fitOptions.fitTurn, false, level );
   }
   const own = P.MLRRegressionOptions( "d292", { sizeTries: true, brightScan: true, fitOptions: { fitTurn: true } } );
   assert.ok( own.sizeTries === true && own.brightScan === true && own.fitOptions.fitTurn === true );
} );

// ----------------------------------------------------------------------------
// The whole way
// ----------------------------------------------------------------------------

Test( "wideNamed (D370, D372): a turned pattern whose telescope is known by name is found at the first fit, with its turn", () =>
{
   const scene = Scene( 0.6 );
   const plan = Plan( scene, "Edge HD 800" );
   Near( plan.pipeline.focalRatio, 10.3, 0.01, "the plan's focal ratio" );
   const r = Run( scene, plan.pipeline );
   const q = r.lattices.filter( l => l.accepted );
   assert.equal( q.length, 1, JSON.stringify( r.lattices.map( l => [ l.accepted, l.K, l.discRadius, l.z ] ) ) );
   console.log( "      K " + (q[0].K*SCALE).toFixed( 0 ) + ", R " + (q[0].discRadius*SCALE).toFixed( 0 ) + ", turned " + JSON.stringify( q[0].turn ) );
   Near( q[0].K*SCALE, K, 60, "K" );
   Near( q[0].discRadius*SCALE, K/(2*RATIO), 12, "the reflections' radius" );
   Near( q[0].phi*180/Math.PI, 0.6, 0.12, "the turn" );
   assert.ok( q[0].turn.kept && q[0].discSizeAssumed === undefined && r.located.sizeSearch === undefined );
}, { slow: true } );

Test( "wideTurned (D372): a turn of 2.4 degrees comes out whole (the weights of the pattern before it stop it half way); one of -1.7 is measured right, but its reflections prove the pattern only once it is turned: a candidate", () =>
{
   const Fitted = turn =>
   {
      const scene = Scene( turn );
      const r = Run( scene, Object.assign( {}, Plan( scene, "Edge HD 800" ).pipeline, { edgeSearch: false, discSkyRetry: false } ) );
      const q = r.lattices.concat( r.located.lattices || [] ).find( l => l.turn && l.turn.kept );
      assert.ok( q !== undefined, "turned by " + turn );
      console.log( "      " + turn + ": K " + (q.K*SCALE).toFixed( 0 ) + ", " + JSON.stringify( q.turn ) + ", " + JSON.stringify( q.evidence ) );
      Near( q.phi*180/Math.PI, turn, 0.1, "the turn" );
      Near( q.turn.degrees, turn, 0.1, "as told" );
      Near( q.K*SCALE, K, 30, "K" );
      return r.lattices.some( l => l.accepted );
   };
   assert.equal( Fitted( 2.4 ), true );
   assert.equal( Fitted( -1.7 ), false );
}, { slow: true } );

Test( "notTurned (D372): behind a bright nebula the pattern is found by its reflections' edges; that fit takes no turn, which the nebula would give it (half a degree, and the pattern was lost)", () =>
{
   const entry = JSON.parse( require( "node:fs" ).readFileSync( path.join( ROOT, "tests", "pi", "scenes.json" ), "utf8" ) )
                     .scenes.find( e => e.name === "obstructedVanes" );
   const scene = T.MLRTestScene( entry );
   const plan = T.MLRPlanRun( { width: scene.width, height: scene.height, channelCount: 1, keywords: T.MLRTestKeywords( entry ), properties: [], history: [] },
                              T.MLRTestPlanOptions( entry, scene ) );
   const r = P.MLRRunPipeline( T.MLRTestNebulaScene( entry, scene, 2e-6, 4 ).image, scene.width, scene.height,
                               Object.assign( {}, plan.pipeline, { outputs: { corrected: false, mask: null, grid: false } } ) );
   const q = r.lattices.filter( l => l.accepted );
   assert.ok( q.length === 1 && q[0].acceptedBy === "edges" && q[0].turn === null && q[0].phi === 0, JSON.stringify( r.located.edgeSearch ) );
   Near( q[0].K, scene.truth.components[0].K, 0.04*q[0].K, "K" );
}, { slow: true } );

Test( "wideUnknown (D371): the same with a telescope nobody knows: found at a size tried, which later fits keep; without the tries it is not", () =>
{
   const scene = Scene( 0 );
   const plan = Plan( scene, "My telescope" );
   assert.ok( !(plan.pipeline.focalRatio > 0) );
   const r = Run( scene, plan.pipeline );
   const q = r.lattices.filter( l => l.accepted );
   assert.equal( q.length, 1, JSON.stringify( r.located.sizeSearch ) );
   Near( q[0].K*SCALE, K, 60, "K" );
   Near( q[0].discRadius*SCALE, K/(2*RATIO), 15, "the reflections' radius" );
   Near( q[0].phi*180/Math.PI, 0, 0.12, "no turn" );
   assert.ok( r.located.sizeSearch.length === 1 && r.located.sizeSearch[0].focalRatio === 10.6, JSON.stringify( r.located.sizeSearch ) );
   Near( q[0].discSizeAssumed, 1/21.2, 1e-6 );
   assert.ok( P.MLRExclusionInfoLines( q[0] ).some( t => /measured on the reflections \(about f\/10/.test( t ) ) );
   const off = Run( scene, Object.assign( {}, plan.pipeline, { sizeTries: false, edgeSearch: false, discSkyRetry: false, discSizeRetry: false } ) );
   assert.equal( off.lattices.filter( l => l.accepted ).length, 0 );
}, { slow: true } );

Test( "wideBright (D374): few reflections far above the noise: the usual scan takes their light for something to ignore and refuses the pattern; the scan for bright reflections finds it", () =>
{
   const scene = Scene( 0, { light: 0.012 } );
   const plan = Plan( scene, "Edge HD 800" );
   const Accepted = o => Run( scene, Object.assign( {}, plan.pipeline, o ) ).lattices.filter( l => l.accepted );
   // the finer pass is asked first; it measures better than this look can
   const fit0 = P.MLRFitLattice;
   const second0 = P.MLRLocateSecondPass;
   const order = [];
   let found = null;
   let q = null;
   try
   {
      P.MLRFitLattice = ( maps, o ) =>
      {
         const fit = fit0( maps, o );
         if ( o.brightScan )
         {
            order.push( "bright" );
            found = fit;
         }
         return fit;
      };
      P.MLRLocateSecondPass = () => { order.push( "finer" ); return { fit: null, report: { tried: false } }; };
      q = Accepted( {} );
      assert.equal( order.slice( 0, 2 ).join( " " ), "finer bright" );
      order.length = 0;
      P.MLRLocateSecondPass = () => { order.push( "finer" ); return { fit: found, report: { tried: true, accepted: true } }; };
      assert.equal( Accepted( { edgeSearch: false, discSkyRetry: false } ).length, 1 );
      assert.equal( order.join( " " ), "finer", "what the finer pass accepts stands" );
   }
   finally
   {
      P.MLRFitLattice = fit0;
      P.MLRLocateSecondPass = second0;
   }
   assert.equal( q.length, 1 );
   assert.ok( q[0].brightScan === true && q[0].z > 30, String( q[0].z ) );
   Near( q[0].K*SCALE, K, 60, "K" );
   Near( q[0].discRadius*SCALE, K/(2*RATIO), 12, "the reflections' radius" );
   assert.equal( Accepted( { brightScan: false, edgeSearch: false, discSkyRetry: false } ).length, 0 );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRWidePattern.test.js - Released 2026-12-27
