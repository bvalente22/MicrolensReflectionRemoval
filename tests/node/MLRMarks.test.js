// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRMarks.test.js - Released 2026-12-01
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
 * Marking the pattern by hand (milestone M10e, design 7.21, D52 to D55):
 * from marks to a geometry (every status, the pair kinds, rings typed and
 * automatic, the broadband starts), the star, the outline and the guard.
 *
 * M11h (design 7.29, D143 to D147; design 9.1's revision 8.16 table):
 * marksRules1, marksSameSide, marksReference, marksOneRing, marksGuardK.
 */

"use strict";

const fs = require( "node:fs" );
const os = require( "node:os" );
const path = require( "node:path" );
const childProcess = require( "node:child_process" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const LIB = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRMarks.js" ) );
const P = LIB.context;

// A pattern like the contributed H-alpha sub's (R20): K, s, the pattern
// centre 231 px from the star, the disc radius
const K = 18777.6;
const S = 0.1745;
const STAR = { x: 4838.3, y: 3149.6 };
const CENTRE = { x: 4788.2, y: 3374.8 };
const W = 9576;
const H = 6388;

/*
 * The image position of order (m,n) of the pattern above (or of k, s, a
 * centre and a star given).
 */
function At( m, n, o )
{
   const q = Object.assign( { K, s: S, star: STAR, centre: CENTRE }, o || {} );
   const st = P.MLRStarForPatternCentre( q.star.x, q.star.y, q.centre.x, q.centre.y, q.K );
   const d = P.MLROrderDirection( m, n, q.s, st.a0, st.b0, 0 );
   const p = P.MLRPlateMap( d.a, d.b, q.K );
   return { x: q.star.x + p.x, y: q.star.y + p.y, ring: 0 };
}

function Context( o )
{
   return Object.assign( { star: STAR, s: S, pitchUm: 3.76, sRange: [ 0.10, 0.27 ], focalRatio: 4850/610,
                           obstruction: 0.45, obstructionUnknown: false, width: W, height: H,
                           sensorCentre: { x: (W - 1)/2, y: (H - 1)/2 }, tiltBound: 0.03 }, o || {} );
}

const Labels = g => g.labels.map( l => l.problem === null ? "(" + l.m + "," + l.n + ")" : l.problem ).join( " " );

// ----------------------------------------------------------------------------

Test( "marks: none, one with and without a star; one mark and the star can fit on narrowband", () =>
{
   assert.equal( P.MLRMarksGeometry( [], Context() ).status, "empty" );
   const one = P.MLRMarksGeometry( [ At( 1, 0 ) ], Context() );
   assert.equal( one.status, "one" );
   assert.equal( one.centre.from, "star" );
   assert.equal( Labels( one ), "(1,0)" );
   assert.ok( one.canFit, "one mark and the star fit on narrowband" );
   // the centre is the star, 231 px from the truth: K off by a few per cent
   assert.ok( Math.abs( one.K/K - 1 ) < 0.03, "K " + one.K );
   const none = P.MLRMarksGeometry( [ At( 1, 0 ) ], Context( { star: null } ) );
   assert.equal( none.status, "one" );
   assert.equal( none.centre, null );
   assert.ok( !none.canFit );
   const broad = P.MLRMarksGeometry( [ At( 1, 0 ) ], Context( { s: 0 } ) );
   assert.ok( !broad.canFit, "broadband needs two rings" );
} );

Test( "marks: an opposite pair gives the midpoint, the labels, K and the disc from the focal ratio", () =>
{
   for ( const pair of [ [ [ 1, 0 ], [ -1, 0 ] ], [ [ 0, 1 ], [ 0, -1 ] ], [ [ 1, 1 ], [ -1, -1 ] ] ] )
      for ( const star of [ STAR, null ] )
      {
         const g = P.MLRMarksGeometry( pair.map( ( [ m, n ] ) => At( m, n ) ), Context( { star } ) );
         // a pair on a diagonal line with no star could be neighbours:
         // undecided until a third mark (design 7.21 rule 2)
         if ( star === null && pair[0][0] !== 0 && pair[0][1] !== 0 )
         {
            assert.equal( g.status, "needCentre" );
            continue;
         }
         assert.equal( g.status, "ready", JSON.stringify( pair ) + " " + Labels( g ) );
         assert.equal( g.centre.from, "pair" );
         assert.equal( Labels( g ), pair.map( ( [ m, n ] ) => "(" + m + "," + n + ")" ).join( " " ) );
         assert.ok( Math.hypot( g.centre.x - CENTRE.x, g.centre.y - CENTRE.y ) < 15, "centre " + JSON.stringify( g.centre ) );
         assert.ok( Math.abs( g.K/K - 1 ) < 0.01, "K " + g.K );
         assert.ok( Math.abs( g.discRadius - g.K/(2*4850/610) ) < 1e-9 && g.discFrom === "focalRatio" );
         assert.ok( g.canFit && g.starts.length === 1 );
      }
   const guess = P.MLRMarksGeometry( [ At( 1, 0 ), At( -1, 0 ) ], Context( { focalRatio: 0 } ) );
   assert.equal( guess.discFrom, "guess" );
   assert.ok( Math.abs( guess.discRadius/guess.K - 0.075 ) < 1e-12 );
} );

Test( "marks: neighbours take the corner the star picks; without a star they need a third mark", () =>
{
   const two = [ At( 1, 0 ), At( 0, 1 ) ];
   const g = P.MLRMarksGeometry( two, Context() );
   assert.equal( g.status, "ready", Labels( g ) );
   assert.equal( g.centre.from, "corner" );
   assert.equal( Labels( g ), "(1,0) (0,1)" );
   assert.ok( Math.abs( g.K/K - 1 ) < 0.02, "K " + g.K );
   const none = P.MLRMarksGeometry( two, Context( { star: null } ) );
   assert.equal( none.status, "needCentre" );
   const three = P.MLRMarksGeometry( two.concat( [ At( -1, 0 ) ] ), Context( { star: null } ) );
   assert.equal( three.status, "ready", Labels( three ) );
   assert.equal( Labels( three ), "(1,0) (0,1) (-1,0)" );
   assert.ok( Math.hypot( three.centre.x - CENTRE.x, three.centre.y - CENTRE.y ) < 15 );
} );

Test( "marks: a mark 15 degrees off an axis is refused; two marks on one order are inconsistent", () =>
{
   const a = At( 1, 0 );
   const b = At( -1, 0 );
   const r = Math.hypot( a.x - CENTRE.x, a.y - CENTRE.y );
   const t = 15*Math.PI/180;
   const off = { x: CENTRE.x - r*Math.cos( t ), y: CENTRE.y + r*Math.sin( t ), ring: 0 };
   const g = P.MLRMarksGeometry( [ a, b, off ], Context() );
   assert.equal( g.status, "inconsistent", Labels( g ) );
   assert.equal( g.labels[2].problem, "offAxis" );
   const dup = P.MLRMarksGeometry( [ a, b, { x: a.x + 20, y: a.y - 10, ring: 0 } ], Context() );
   assert.equal( dup.status, "inconsistent", Labels( dup ) );
} );

Test( "marks: outer rings, automatic and typed; least squares over six marks", () =>
{
   const outer = P.MLRMarksGeometry( [ At( 1, 0 ), At( -1, 0 ), At( 2, 0 ) ], Context() );
   assert.equal( Labels( outer ), "(1,0) (-1,0) (2,0)" );
   // the second ring alone reads as ring 1 at half scale, unless typed
   const auto2 = P.MLRMarksGeometry( [ At( 2, 0 ), At( -2, 0 ) ], Context() );
   assert.equal( Labels( auto2 ), "(1,0) (-1,0)" );
   const typed = P.MLRMarksGeometry( [ Object.assign( At( 2, 0 ), { ring: 2 } ), At( -2, 0 ) ], Context() );
   assert.equal( Labels( typed ), "(2,0) (-2,0)" );
   assert.ok( Math.abs( typed.K/K - 1 ) < 0.01, "K " + typed.K );
   const six = P.MLRMarksGeometry( [ [ 1, 0 ], [ -1, 0 ], [ 0, 1 ], [ 0, -1 ], [ 1, 1 ], [ -1, -1 ] ].map( ( [ m, n ] ) => At( m, n ) ),
                                   Context() );
   assert.equal( six.status, "ready", Labels( six ) );
   assert.ok( Math.abs( six.K/K - 1 ) < 0.01 );
} );

Test( "marks: the closed form of two rings agrees with MLRLadderFromRadii; broadband needs a second ring and gives up to 12 starts", () =>
{
   for ( const s of [ 0.12, 0.16, 0.2 ] )
      for ( const M of [ 2, 3 ] )
      {
         const X1 = P.MLRLadderRadius( 5500, s, 1 );
         const XM = P.MLRLadderRadius( 5500, s, M );
         const a = P.MLRLadderFromRadii( X1, XM, M );
         const b = P.MLRMarksSFromRatio( XM/X1, 1, M*M );
         assert.ok( Math.abs( a.s - b ) < 1e-12 && Math.abs( b - s ) < 1e-9 );
      }
   // a broadband pattern like the public window scene, star at the centre
   const k = 5540;
   const s = 0.1604;
   const c = { x: 3000, y: 2000 };
   const o = { K: k, s, star: c, centre: c };
   const ctx = Context( { s: 0, star: c, width: 6000, height: 4000, focalRatio: 6.08 } );
   const pair = [ At( 1, 0, o ), At( -1, 0, o ) ];
   const g1 = P.MLRMarksGeometry( pair, ctx );
   assert.equal( g1.status, "needRing" );
   assert.ok( !g1.canFit );
   for ( const third of [ [ 2, 0 ], [ 3, 0 ], [ 1, 1 ] ] )
   {
      const g = P.MLRMarksGeometry( pair.concat( [ At( third[0], third[1], o ) ] ), ctx );
      assert.equal( g.status, "ready", Labels( g ) );
      assert.equal( g.labels[2].m + "," + g.labels[2].n, third.join( "," ) );
      assert.ok( Math.abs( g.sMarks - s ) < 0.002, "s from exact marks " + g.sMarks );
      assert.ok( g.starts.length >= 10 && g.starts.length <= 12, g.starts.length + " starts" );
      const near = g.starts.reduce( ( p, q ) => (Math.abs( q.s - s ) < Math.abs( p.s - s )) ? q : p );
      assert.ok( Math.abs( near.K/k - 1 ) < 0.01, "K at s " + near.s + ": " + near.K );
      assert.ok( g.canFit );
   }
} );

Test( "MLRMarksStar: a click wins; one mark takes the selected or brightest; marks take the star in reach of their centre", () =>
{
   const pool = [ { x: 1000, y: 1000, id: "S1", kind: "source", brightness: 9 },
                  { x: STAR.x, y: STAR.y, id: "S2", kind: "source", brightness: 2 },
                  { x: 7000, y: 5000, id: null, kind: "residue", brightness: 20 } ];
   const ctx = Context( { star: null } );
   assert.equal( P.MLRMarksStar( [ At( 1, 0 ) ], pool, { clicked: 0, context: ctx } ).index, 0 );
   assert.equal( P.MLRMarksStar( [ At( 1, 0 ) ], pool, { clicked: 2, context: ctx } ).star, null, "a residue is not a star" );
   assert.equal( P.MLRMarksStar( [ At( 1, 0 ) ], pool, { selected: 1, context: ctx } ).index, 1 );
   assert.equal( P.MLRMarksStar( [ At( 1, 0 ) ], pool, { context: ctx } ).index, 2, "the brightest" );
   const two = P.MLRMarksStar( [ At( 1, 0 ), At( -1, 0 ) ], pool, { context: ctx } );
   assert.equal( two.index, 1 );
   assert.deepEqual( JSON.stringify( two.star ), JSON.stringify( { x: STAR.x, y: STAR.y } ) );
   // neighbours: the star picks the corner
   assert.equal( P.MLRMarksStar( [ At( 1, 0 ), At( 0, 1 ) ], pool, { context: ctx } ).index, 1 );
   // none in reach
   assert.equal( P.MLRMarksStar( [ At( 1, 0 ), At( -1, 0 ) ], [ pool[0] ], { context: ctx } ).index, -1 );
} );

Test( "MLRMarksOutline: rims of every order in the frame, the marked ones flagged, the rim of (1,0) about its disc", () =>
{
   const g = P.MLRMarksGeometry( [ At( 1, 0 ), At( -1, 0 ) ], Context() );
   const o = P.MLRMarksOutline( g, Context() );
   assert.ok( o !== null && o.rims.length >= 8, (o !== null) ? o.rims.length + " rims" : "null" );
   const r10 = o.rims.find( r => r.m === 1 && r.n === 0 );
   assert.ok( r10.marked && !r10.dashed && r10.hole !== null );
   assert.equal( r10.points.length, 2*49 );
   // the rim's centre is the order's centre, its size the disc radius
   let sx = 0;
   let sy = 0;
   for ( let k = 0; k < 48; ++k )
   {
      sx += r10.points[2*k];
      sy += r10.points[2*k + 1];
   }
   const c = At( 1, 0, { K: g.K, centre: g.centre } );
   assert.ok( Math.hypot( sx/48 - c.x, sy/48 - c.y ) < 0.05*g.discRadius, "rim centre" );
   const half = Math.abs( r10.points[2*12 + 1] - r10.points[2*36 + 1] )/2;
   assert.ok( Math.abs( half/g.discRadius - 1 ) < 0.05, "rim size " + half + " / " + g.discRadius );
   assert.ok( o.rims.filter( r => r.marked ).length === 2 );
   // no K, no outline
   assert.equal( P.MLRMarksOutline( P.MLRMarksGeometry( [ At( 1, 0 ) ], Context( { star: null } ) ), Context( { star: null } ) ), null );
   // broadband before a second ring: the other rings are dashed
   const b = P.MLRMarksGeometry( [ At( 1, 0 ), At( -1, 0 ) ], Context( { s: 0 } ) );
   const ob = P.MLRMarksOutline( b, Context( { s: 0 } ) );
   assert.ok( ob.rims.some( r => r.dashed ) && ob.rims.filter( r => r.m*r.m + r.n*r.n === 1 ).every( r => !r.dashed ) );
} );

Test( "MLRMarksMoved and MLRMarksGuard: distances from the marks to a fitted lattice; weak and far keeps the marks", () =>
{
   const marks = [ At( 1, 0 ), At( -1, 0 ) ];
   const g = P.MLRMarksGeometry( marks, Context() );
   const L = { K, s: S, discRadius: 1145, epsilon: 0.5, patternCentre: CENTRE, star: STAR, copies: null };
   const d = P.MLRMarksMoved( g, marks, L );
   assert.equal( d.marks.length, 2 );
   assert.ok( d.maxPx < 1e-6, "exact marks: " + d.maxPx );
   const moved = P.MLRMarksMoved( g, marks, Object.assign( {}, L, { patternCentre: { x: CENTRE.x + 400, y: CENTRE.y } } ) );
   assert.ok( moved.maxRadii > 0.3 );
   assert.equal( P.MLRMarksGuard( d, 165, 27 ).kept, "fit" );
   assert.ok( !P.MLRMarksGuard( d, 165, 27 ).weak );
   assert.equal( P.MLRMarksGuard( moved, 2.1, 1.5 ).kept, "marks" );
   assert.equal( P.MLRMarksGuard( d, 4.8, 6 ).kept, "fit" );
   assert.ok( P.MLRMarksGuard( d, 4.8, 6 ).weak );
   assert.ok( P.MLRMarksGuard( moved, 165, 27 ).kept === "fit" );
   // D478: far is said of a fit that is not weak too; K alone is enough
   assert.ok( P.MLRMarksGuard( moved, 165, 27 ).far === true && P.MLRMarksGuard( d, 165, 27 ).far === false );
   assert.ok( P.MLRMarksGuard( Object.assign( {}, d, { dK: -0.06 } ), 165, 27 ).far === true );
} );

// ----------------------------------------------------------------------------
// M11h (design 7.29): the rules of an entry
// ----------------------------------------------------------------------------

/*
 * The M10e cases above as (marks, context) pairs (marksRules1).
 */
function Rules1Cases()
{
   const out = [];
   const Add = ( marks, o ) => out.push( { marks, context: Context( o ) } );
   Add( [], {} );
   Add( [ At( 1, 0 ) ], {} );
   Add( [ At( 1, 0 ) ], { star: null } );
   Add( [ At( 1, 0 ) ], { s: 0 } );
   for ( const pair of [ [ [ 1, 0 ], [ -1, 0 ] ], [ [ 0, 1 ], [ 0, -1 ] ], [ [ 1, 1 ], [ -1, -1 ] ] ] )
      for ( const star of [ STAR, null ] )
         Add( pair.map( ( [ m, n ] ) => At( m, n ) ), { star } );
   Add( [ At( 1, 0 ), At( -1, 0 ) ], { focalRatio: 0 } );
   Add( [ At( 1, 0 ), At( 0, 1 ) ], {} );
   Add( [ At( 1, 0 ), At( 0, 1 ) ], { star: null } );
   Add( [ At( 1, 0 ), At( 0, 1 ), At( -1, 0 ) ], { star: null } );
   const a = At( 1, 0 );
   const r = Math.hypot( a.x - CENTRE.x, a.y - CENTRE.y );
   const t = 15*Math.PI/180;
   Add( [ a, At( -1, 0 ), { x: CENTRE.x - r*Math.cos( t ), y: CENTRE.y + r*Math.sin( t ), ring: 0 } ], {} );
   Add( [ a, At( -1, 0 ), { x: a.x + 20, y: a.y - 10, ring: 0 } ], {} );
   Add( [ At( 1, 0 ), At( -1, 0 ), At( 2, 0 ) ], {} );
   Add( [ At( 2, 0 ), At( -2, 0 ) ], {} );
   Add( [ Object.assign( At( 2, 0 ), { ring: 2 } ), At( -2, 0 ) ], {} );
   Add( [ [ 1, 0 ], [ -1, 0 ], [ 0, 1 ], [ 0, -1 ], [ 1, 1 ], [ -1, -1 ] ].map( ( [ m, n ] ) => At( m, n ) ), {} );
   // two marks on one side, which rules 2 reads otherwise
   Add( [ At( 1, 0 ), At( 2, 0 ) ], {} );
   const c = { x: 3000, y: 2000 };
   const o = { K: 5540, s: 0.1604, star: c, centre: c };
   const bb = { s: 0, star: c, width: 6000, height: 4000, focalRatio: 6.08 };
   const pair = [ At( 1, 0, o ), At( -1, 0, o ) ];
   Add( pair, bb );
   for ( const third of [ [ 2, 0 ], [ 3, 0 ], [ 1, 1 ] ] )
      Add( pair.concat( [ At( third[0], third[1], o ) ] ), bb );
   Add( [ Object.assign( At( 2, 0, o ), { ring: 2 } ) ], bb );
   return out;
}

/*
 * MLRMarks.js of M11g's commit (e020c26), loaded from git with the files it
 * includes; null when git cannot give it.
 */
function M11gMarks()
{
   return MarksAt( "e020c26" );
}

/*
 * MLRMarks.js of a commit, loaded from git with the files it includes; null
 * when git cannot give it.
 */
function MarksAt( rev )
{
   try
   {
      const dir = fs.mkdtempSync( path.join( os.tmpdir(), "mlr-" + rev + "-marks-" ) );
      for ( const f of [ "MLRMarks.js", "MLRForwardModel.js", "MLRNumerics.js" ] )
         fs.writeFileSync( path.join( dir, f ), childProcess.execFileSync( "git", [ "-C", ROOT, "show", rev + ":src/core/" + f ] ) );
      const lib = PJSRNode.Load( path.join( dir, "MLRMarks.js" ) ).context;
      fs.rmSync( dir, { recursive: true, force: true } );
      return lib;
   }
   catch ( x )
   {
      return null;
   }
}

const Plain = g => JSON.stringify( g );

Test( "marksRules1: every M10e case with the entry without rules and with rules 1 gives M11g's geometry, outline, star and guard, bit for bit; no reference point is computed", () =>
{
   const old = M11gMarks();
   assert.ok( old !== null, "M11g's MLRMarks.js from git (e020c26)" );
   const before = P.MLRMarksCounters().references;
   for ( const c of Rules1Cases() )
   {
      const g0 = P.MLRMarksGeometry( c.marks, c.context );
      const g1 = P.MLRMarksGeometry( c.marks, Object.assign( {}, c.context, { rules: 1 } ) );
      assert.equal( Plain( g1 ), Plain( g0 ) );
      assert.ok( g0.rules === undefined && g0.reference === undefined && g0.oneRing === undefined, "no rules-2 field" );
      assert.equal( Plain( g0 ), Plain( old.MLRMarksGeometry( c.marks, c.context ) ), "as M11g: " + c.marks.length + " marks" );
      assert.equal( Plain( P.MLRMarksOutline( g0, c.context ) ), Plain( old.MLRMarksOutline( g0, c.context ) ) );
      const ctxStar = Object.assign( {}, c.context, { star: null } );
      const pool = [ { x: STAR.x, y: STAR.y, id: "S1", kind: "source", brightness: 2 } ];
      assert.equal( Plain( P.MLRMarksStar( c.marks, pool, { context: ctxStar } ) ),
                    Plain( old.MLRMarksStar( c.marks, pool, { context: ctxStar } ) ) );
      if ( g0.K > 0 && g0.centre !== null )
      {
         const L = { K: g0.K*1.004, s: g0.s, discRadius: g0.discRadius, epsilon: 0.5, patternCentre: g0.centre,
                     star: c.context.star || g0.centre, copies: null, scan: { peak: { K: g0.K*1.003, s: g0.s } } };
         assert.equal( Plain( P.MLRMarksMoved( g0, c.marks, L ) ), Plain( old.MLRMarksMoved( g0, c.marks, L ) ) );
      }
   }
   assert.equal( P.MLRMarksCounters().references, before, "the reference point is not computed under rules 1" );
} );

Test( "marksSameSide (hard): (1,0) and (2,0) 10 px off with a star are rings 1 and 2 about the reference point; under rules 1 an opposite pair; no star: a pair; the true pair unchanged", () =>
{
   const N = 4850/610;
   const ghost = { cx: CENTRE.x, cy: CENTRE.y, R0: K/(2*N) };
   const marks = [ At( 1, 0 ), At( 2, 0 ) ].map( ( p, k ) => ( { x: p.x + ((k === 0) ? 10 : -7), y: p.y + ((k === 0) ? -7 : 10), ring: 0 } ) );
   const g = P.MLRMarksGeometry( marks, Context( { rules: 2, ghost } ) );
   assert.equal( Labels( g ), "(1,0) (2,0)" );
   assert.equal( g.status, "ready" );
   assert.equal( g.centre.from, "ghost" );
   assert.ok( Math.hypot( g.centre.x - CENTRE.x, g.centre.y - CENTRE.y ) < 1e-6, "the reference point" );
   assert.ok( Math.abs( g.K/K - 1 ) < 0.01, "K " + g.K );
   assert.ok( g.canFit );
   // the star alone as the reference point: still two rings on one side
   const gs = P.MLRMarksGeometry( marks, Context( { rules: 2 } ) );
   assert.equal( Labels( gs ), "(1,0) (2,0)" );
   assert.equal( gs.centre.from, "star" );
   // rules 1 (the switch off): an opposite pair at the midpoint
   const g1 = P.MLRMarksGeometry( marks, Context() );
   assert.equal( g1.centre.from, "pair" );
   assert.equal( Labels( g1 ), "(-1,0) (1,0)" );
   assert.ok( Math.abs( g1.K/K - 1 ) > 0.3, "half the size: K " + g1.K );
   // no star and no middle: the pair, as under rules 1
   const none = P.MLRMarksGeometry( marks, Context( { rules: 2, star: null, ghost } ) );
   assert.equal( none.centre.from, "pair" );
   assert.equal( Labels( none ), "(-1,0) (1,0)" );
   assert.ok( Math.abs( none.K - P.MLRMarksGeometry( marks, Context( { star: null } ) ).K ) < 1e-9 );
   // the true pair: unchanged
   const pair = [ At( 1, 0 ), At( -1, 0 ) ];
   const t2 = P.MLRMarksGeometry( pair, Context( { rules: 2, ghost } ) );
   const t1 = P.MLRMarksGeometry( pair, Context() );
   assert.equal( t2.centre.from, "pair" );
   assert.equal( Plain( t2.centre ) + Labels( t2 ) + t2.K, Plain( t1.centre ) + Labels( t1 ) + t1.K );
   // the dialog's star for two marks on one side: the one a single mark takes
   const pool = [ { x: 1000, y: 1000, id: "S1", kind: "source", brightness: 1 },
                  { x: STAR.x, y: STAR.y, id: "S2", kind: "source", brightness: 2 } ];
   assert.equal( P.MLRMarksStar( marks, pool, { context: Context( { rules: 2, star: null } ) } ).index, 1 );
   assert.equal( P.MLRMarksStar( marks, pool, { context: Context( { star: null } ) } ).index, -1, "rules 1: none in reach" );
} );

Test( "marksStarEstimated (hard; 2026-12-03): two marks on one side, rules 2, after a fit whose estimate moved the marked source to the pattern centre: the star, not the estimated source; selected too; one in reach of the marks' centre still names a starless pattern; rules 1 as M11g", () =>
{
   // the pool of the M42-field OIII master after a first Fit pattern: the
   // marked source, estimated (a warped master) at the pattern centre and
   // bright (its lattice's sumZ); the measured star, with no flux of its own
   const marks = [ At( 1, 0 ), At( 2, 0 ) ].map( ( p, k ) => ( { x: p.x + ((k === 0) ? 10 : -7), y: p.y + ((k === 0) ? -7 : 10), ring: 0 } ) );
   const pool = [ { x: CENTRE.x, y: CENTRE.y, id: "S1", kind: "source", estimated: true, brightness: 144.6 },
                  { x: STAR.x, y: STAR.y, id: null, kind: "star", estimated: false, brightness: 0 } ];
   const ctx2 = Context( { rules: 2, star: null } );
   const pick = P.MLRMarksStar( marks, pool, { context: ctx2 } );
   assert.equal( pick.index, 1 );
   assert.equal( Plain( pick.star ), Plain( { x: STAR.x, y: STAR.y } ) );
   // editing the marked source (selected): the star as well
   assert.equal( Plain( P.MLRMarksStar( marks, pool, { selected: 0, context: ctx2 } ).star ), Plain( { x: STAR.x, y: STAR.y } ) );
   // one mark, rules 2: the star; the residue is never taken
   const withResidue = pool.concat( [ { x: 7000, y: 5000, id: null, kind: "residue", estimated: false, brightness: 300 } ] );
   assert.equal( P.MLRMarksStar( [ marks[0] ], withResidue, { context: ctx2 } ).index, 1 );
   // no entry that can be a star: none
   assert.equal( P.MLRMarksStar( marks, [ pool[0] ], { context: ctx2 } ).index, -1 );
   // a starless pattern's source in reach of the marks' centre (an opposite
   // pair about it) still names the pattern: no star
   const pair = [ At( 1, 0 ), At( -1, 0 ) ];
   const starless = [ { x: CENTRE.x, y: CENTRE.y, id: "S2", kind: "source", estimated: true, brightness: 50 } ].concat( pool.slice( 1 ) );
   const ps = P.MLRMarksStar( pair, starless, { context: ctx2 } );
   assert.equal( ps.index, 0 );
   assert.equal( ps.star, null );
   // the geometry with the star found: rings 1 and 2 about the reference
   // point (the pair under no star)
   assert.equal( Labels( P.MLRMarksGeometry( marks, Context( { rules: 2, star: pick.star } ) ) ), "(1,0) (2,0)" );
   // rules 1: as M11g, bit for bit (the estimated source's index, or none)
   const old = M11gMarks();
   assert.ok( old !== null, "M11g's MLRMarks.js from git (e020c26)" );
   const ctx1 = Context( { star: null } );
   for ( const [ m, p, o ] of [ [ marks, pool, {} ], [ marks, pool, { selected: 0 } ], [ [ marks[0] ], withResidue, {} ], [ pair, starless, {} ] ] )
      assert.equal( Plain( P.MLRMarksStar( m, p, Object.assign( { context: ctx1 }, o ) ) ),
                    Plain( old.MLRMarksStar( m, p, Object.assign( { context: ctx1 }, o ) ) ) );
   // the scene is hard: M11k's rule took the estimated source (no star)
   const m11k = MarksAt( "0d77370" );
   assert.ok( m11k !== null, "M11k's MLRMarks.js from git (0d77370)" );
   assert.equal( m11k.MLRMarksStar( marks, pool, { context: ctx2 } ).star, null, "M11k: the estimated source, no star" );
} );

Test( "marksReference: the middle mark, then a pair, then the centre ghost scaled by K/K_g, a saved offset, the star; each start its own centre", () =>
{
   const N = 4850/610;
   const one = [ At( 1, 0 ) ];
   const pair = [ At( 1, 0 ), At( -1, 0 ) ];
   const middle = { x: CENTRE.x + 5, y: CENTRE.y - 3 };
   // 1. the middle mark wins over a pair and over everything after it
   const gm = P.MLRMarksGeometry( pair, Context( { rules: 2, middle, ghost: { cx: STAR.x + 9, cy: STAR.y, R0: 900 } } ) );
   assert.equal( gm.centre.from, "middle" );
   assert.ok( gm.centre.x === middle.x && gm.centre.y === middle.y );
   assert.equal( Labels( gm ), "(1,0) (-1,0)" );
   const gm1 = P.MLRMarksGeometry( one, Context( { rules: 2, middle, star: null } ) );
   assert.equal( gm1.centre.from, "middle" );
   assert.ok( gm1.canFit, "one mark and a middle fit on narrowband" );
   // 2. a pair, with the reference point in reach
   const offset = { x: CENTRE.x - STAR.x, y: CENTRE.y - STAR.y };
   const g68 = { cx: STAR.x + 0.68*offset.x, cy: STAR.y + 0.68*offset.y, R0: 0.68*K/(2*N) };
   assert.equal( P.MLRMarksGeometry( pair, Context( { rules: 2, ghost: g68 } ) ).centre.from, "pair" );
   // 3. the centre ghost of a surface at 0.68 of K: its offset scaled by
   // about 1/0.68, which lands on the pattern's middle
   const r68 = P.MLRMarksGeometry( one, Context( { rules: 2, ghost: g68 } ) );
   assert.equal( r68.centre.from, "ghost" );
   assert.ok( Math.abs( r68.reference.factor*0.68 - 1 ) < 0.02, "factor " + r68.reference.factor );
   assert.ok( Math.hypot( r68.centre.x - CENTRE.x, r68.centre.y - CENTRE.y ) < 6, "centre " + Plain( r68.centre ) );
   assert.ok( Math.abs( r68.K/K - 1 ) < 0.005, "K " + r68.K );
   // at 0.95 of K, and with no focal ratio: the factor is 1
   const g95 = { cx: STAR.x + 0.95*offset.x, cy: STAR.y + 0.95*offset.y, R0: 0.95*K/(2*N) };
   const r95 = P.MLRMarksGeometry( one, Context( { rules: 2, ghost: g95 } ) );
   assert.equal( r95.reference.factor, 1 );
   assert.ok( r95.centre.x === g95.cx && r95.centre.y === g95.cy );
   const rN = P.MLRMarksGeometry( one, Context( { rules: 2, ghost: g68, focalRatio: 0 } ) );
   assert.equal( rN.reference.factor, 1 );
   assert.ok( rN.centre.x === g68.cx && rN.centre.y === g68.cy );
   // the band forced open (markGhostBand Infinity): the factor 1
   assert.equal( P.MLRMarksGeometry( one, Context( { rules: 2, ghost: g68, ghostBand: Infinity } ) ).reference.factor, 1 );
   // a saved offset of this filter, scaled by K/K_saved; else another
   // filter's; this filter's wins
   const saved = { x: offset.x/1.1, y: offset.y/1.1, K: K/1.1 };
   const rs = P.MLRMarksGeometry( one, Context( { rules: 2, patternOffset: saved } ) );
   assert.equal( rs.centre.from, "saved" );
   // (three rounds of K and the reference point: the factor within 0.1 %)
   assert.ok( Math.abs( rs.reference.factor/(rs.K/saved.K) - 1 ) < 1e-3, "factor " + rs.reference.factor );
   assert.ok( Math.hypot( rs.centre.x - CENTRE.x, rs.centre.y - CENTRE.y ) < 6, "centre " + Plain( rs.centre ) );
   const other = { x: 0, y: 0, K: K };
   const ra = P.MLRMarksGeometry( one, Context( { rules: 2, patternOffsetAny: saved } ) );
   assert.equal( ra.centre.from, "saved" );
   assert.ok( Math.abs( ra.centre.x - rs.centre.x ) < 1e-9 );
   const both = P.MLRMarksGeometry( one, Context( { rules: 2, patternOffset: saved, patternOffsetAny: other } ) );
   assert.ok( Math.abs( both.centre.x - rs.centre.x ) < 1e-9, "this filter's offset wins" );
   // the ghost before a saved offset; the star last; nothing without a star
   assert.equal( P.MLRMarksGeometry( one, Context( { rules: 2, ghost: g68, patternOffset: saved } ) ).centre.from, "ghost" );
   assert.equal( P.MLRMarksGeometry( one, Context( { rules: 2 } ) ).centre.from, "star" );
   const nothing = P.MLRMarksGeometry( one, Context( { rules: 2, star: null, patternOffset: saved, ghost: g68 } ) );
   assert.ok( nothing.centre === null && nothing.reference === null && !nothing.canFit );
   // each start of a list has its own centre (one ring of a broadband image)
   const c = { x: 3000, y: 2000 };
   const o = { K: 5540, s: 0.1604, star: c, centre: { x: 2940, y: 2020 } };
   const bctx = Context( { rules: 2, s: 0, star: c, width: 6000, height: 4000, focalRatio: 6.08,
                           ghost: { cx: c.x - 0.68*60, cy: c.y + 0.68*20, R0: 0.68*5540/(2*6.08) } } );
   const gb = P.MLRMarksGeometry( [ Object.assign( At( 1, 0, o ), { ring: 1 } ) ], bctx );
   assert.ok( gb.oneRing && gb.starts.length > 5 );
   // the factor of each start from its own K (1 within the band)
   const Kg = 2*6.08*bctx.ghost.R0;
   let outside = 0;
   for ( const st of gb.starts )
   {
      const q = st.K/Kg;
      const f = (Math.abs( q - 1 ) <= 0.15) ? 1 : q;
      const r = P.MLRMarksReference( bctx, st.K );
      assert.ok( Math.abs( r.x - (c.x + f*(bctx.ghost.cx - c.x)) ) < 1e-9 && Math.abs( r.y - (c.y + f*(bctx.ghost.cy - c.y)) ) < 1e-9 );
      if ( f !== 1 )
         ++outside;
   }
   assert.ok( outside >= 2, outside + " starts with a scaled centre of their own" );
} );

Test( "marksOneRing (hard): one mark in ring 2 of a broadband image with a star is ready, one ring, 11 starts whose ring-2 radius is the mark's; under rules 1 status one and no fit", () =>
{
   const c = { x: 3000, y: 2000 };
   const o = { K: 5540, s: 0.1604, star: c, centre: c };
   const ctx = Context( { s: 0, star: c, width: 6000, height: 4000, focalRatio: 6.08, pitchUm: 3.76 } );
   const mark = { x: At( 2, 0, o ).x + 3, y: At( 2, 0, o ).y - 2, ring: 2 };
   const g = P.MLRMarksGeometry( [ mark ], Object.assign( {}, ctx, { rules: 2 } ) );
   assert.equal( g.status, "ready" );
   assert.ok( g.oneRing === true && g.canFit );
   assert.equal( g.starts.length, 11 );
   const r = Math.hypot( mark.x - c.x, mark.y - c.y );
   for ( const st of g.starts )
      assert.ok( Math.abs( st.K*P.MLRMarksT( 4, st.s ) - r ) < 0.1, "ring 2 at s " + st.s );
   // the outline: the marked ring solid, the others dashed (one ring)
   const out = P.MLRMarksOutline( g, Object.assign( {}, ctx, { rules: 2 } ) );
   assert.ok( out.rims.some( q => q.dashed ) && out.rims.filter( q => q.m*q.m + q.n*q.n === 4 && q.n === 0 ).every( q => !q.dashed ) );
   // rules 1: one mark on broadband cannot be fitted
   const g1 = P.MLRMarksGeometry( [ mark ], ctx );
   assert.equal( g1.status, "one" );
   assert.ok( !g1.canFit && g1.oneRing === undefined );
   // no star and no middle: no reference point, so nothing to fit
   assert.ok( !P.MLRMarksGeometry( [ mark ], Object.assign( {}, ctx, { rules: 2, star: null } ) ).canFit );
   // two marks of one ring about the star: ready too
   const two = P.MLRMarksGeometry( [ At( 1, 0, o ), At( -1, 0, o ) ], Object.assign( {}, ctx, { rules: 2 } ) );
   assert.ok( two.status === "ready" && two.oneRing && two.starts.length === 11 );
   assert.equal( P.MLRMarksGeometry( [ At( 1, 0, o ), At( -1, 0, o ) ], ctx ).status, "needRing" );
} );

Test( "marksGuardK: a fit that stays at the start it chose moves K by under 1 % against that start; rules 1 compares with the outline's K", () =>
{
   const c = { x: 3000, y: 2000 };
   const o = { K: 5540, s: 0.1604, star: c, centre: c };
   const ctx = Context( { s: 0, star: c, width: 6000, height: 4000, focalRatio: 6.08, pitchUm: 3.76 } );
   const marks = [ Object.assign( At( 2, 0, o ), { ring: 2 } ) ];
   const g = P.MLRMarksGeometry( marks, Object.assign( {}, ctx, { rules: 2 } ) );
   const chosen = g.starts.find( st => Math.abs( st.s - 0.20 ) < 1e-9 );
   const L = { K: chosen.K*1.004, s: chosen.s, discRadius: chosen.K/(2*6.08), epsilon: 0, patternCentre: c, star: c, copies: null,
               scan: { peak: { K: chosen.K, s: chosen.s } } };
   const d = P.MLRMarksMoved( g, marks, L );
   assert.ok( Math.abs( d.dK - 0.004 ) < 1e-9, "dK " + d.dK );
   // rules 1's comparison: the outline's K (at the seed's s), far from it
   const g1 = Object.assign( {}, g );
   delete g1.rules;
   const d1 = P.MLRMarksMoved( g1, marks, L );
   assert.ok( Math.abs( d1.dK - (L.K/g.K - 1) ) < 1e-12 && Math.abs( d1.dK ) > 0.1, "the built comparison: " + d1.dK );
   assert.equal( P.MLRMarksGuard( d, 2, 1.5 ).kept, "fit", "weak, not far: stands" );
   assert.equal( P.MLRMarksGuard( d1, 2, 1.5 ).kept, "marks", "the built comparison would discard it" );
} );
