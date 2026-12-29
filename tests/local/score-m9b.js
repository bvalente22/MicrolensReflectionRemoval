// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness (not shipped)
// ----------------------------------------------------------------------------
// score-m9b.js - Released 2026-11-30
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
 * The M9b rows of design section 9.3 (revision 8.1, with R12 and R14), read
 * from the report.json files that tests/local/run-real.js saved, side by
 * side for M8 (runs "<sample>"), M9 ("<sample>-m9") and M9b
 * ("<sample>-m9b"). The target and the pass/fail are those of M9b; the M8
 * and M9 columns are the same quantity from the older runs where they ran.
 *
 *    node tests/local/score-m9b.js
 *
 * Writes tests/local/output/scores-m9b.txt and scores-m9b.json (private,
 * git-ignored). Optionally (--cos4) it also measures, for every M9b run,
 * the lattice score with the cos^4 factor on and off with the fitted
 * geometry held (design 4.7: the default falls back to off if any real
 * image scores more than 1 % lower with it on).
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const PJSRNode = require( "../../tools/pjsr-node.js" );
const XISF = require( "../../tools/xisf-node.js" );

const ROOT = path.resolve( __dirname, "..", ".." );
const OUT = path.join( __dirname, "output" );
const C = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const SAMPLES = JSON.parse( fs.readFileSync( path.join( __dirname, "samples.json" ), "utf8" ) ).samples;

function Load( run )
{
   const f = path.join( OUT, run, "report.json" );
   return fs.existsSync( f ) ? JSON.parse( fs.readFileSync( f, "utf8" ) ) : null;
}

function F( v, d )
{
   if ( v === null || v === undefined || !(typeof v === "number") || !isFinite( v ) )
      return "-";
   return v.toFixed( (d === undefined) ? 1 : d );
}

function Src( r )
{
   return (r !== null && r.report !== undefined && r.report.length > 0) ? r.report[0] : null;
}

function Lat( r )
{
   const s = Src( r );
   return (s !== null && s.lattices.length > 0) ? s.lattices[0] : null;
}

function Hole( L )
{
   if ( L === null )
      return NaN;
   const NA = L.discRadius/Math.sqrt( L.discRadius*L.discRadius + L.K*L.K );
   return C.MLRPupilRadiusOnAxis( L.K, NA, L.epsilon );
}

function Offset( r )
{
   const s = Src( r );
   return (s === null) ? null : { x: s.patternCentre.x - s.x, y: s.patternCentre.y - s.y };
}

function Ghosts( r )
{
   const s = Src( r );
   return (s !== null && Array.isArray( s.ghost )) ? s.ghost : [];
}

function Removed( r )
{
   return Ghosts( r ).filter( g => g.selected && g.accepted );
}

function GhostText( g, cp )
{
   const radii = (g.perChannel || []).map( p => F( p.radius ) ).join( "/" );
   const d = (cp !== null && g.cx !== undefined) ? Math.hypot( g.cx - cp.x, g.cy - cp.y ) : NaN;
   return "R " + radii + (g.epsilon > 0 ? " eps " + F( g.epsilon, 2 ) : "") + " z " + F( g.edgeZ, 1 ) +
          " at " + F( d ) + " px from cp" + (g.selected && g.accepted ? " REMOVED" : " (" + (g.note || "not removed") + ")");
}

function Flatness( g )
{
   const t = g.tests || {};
   return (t.flatness || []).filter( v => v !== null ).map( v => F( v.ratio, 2 ) ).join( "/" );
}

// ----------------------------------------------------------------------------

const s_rows = [];

/*
 * One criterion: values per milestone (functions of a report), the target,
 * and the M9b verdict (true, false or null = reported only).
 */
function Row( sample, group, criterion, target, value, pass )
{
   const vals = {};
   for ( const m of [ "m8", "m9", "m9b" ] )
   {
      const r = s_runs[sample][m];
      let v = "-";
      if ( r !== null )
         try
         {
            v = value( r, m );
         }
         catch ( x )
         {
            v = "(n/a)";
         }
      vals[m] = (v === undefined || v === null) ? "-" : String( v );
   }
   let verdict = null;
   const r = s_runs[sample].m9b;
   if ( r !== null && pass !== null )
      try
      {
         verdict = pass( r ) ? "pass" : "FAIL";
      }
      catch ( x )
      {
         verdict = "FAIL";
      }
   else if ( pass !== null )
      verdict = "n/r";
   s_rows.push( { sample, group, criterion, target, m8: vals.m8, m9: vals.m9, m9b: vals.m9b, verdict: verdict || "info" } );
}

const s_runs = {};

function Common( sample )
{
   Row( sample, "run", "pipeline time", "recorded (s)", r => F( r.timings.pipeline, 0 ) + " s", null );
   Row( sample, "stage 0", "image flags", "per design 7.1",
        r => (r.imageFlags === undefined || r.imageFlags === null) ? "-" :
             [ "warped", "starless", "registered", "singleSub" ].filter( k => r.imageFlags[k] === true ).join( "," ) +
             " orientations " + r.imageFlags.mixedOrientations, null );
   Row( sample, "lattice", "accepted (z, how)", "yes",
        r => { const L = Lat( r ); return (L === null) ? "none" : L.accepted + " z " + F( L.z, 2 ) +
               (L.zScan !== undefined && L.zScan !== L.z ? " (scan " + F( L.zScan, 2 ) + ")" : "") + " " +
               (L.acceptedBy || "firstPass") + (L.secondPassTrigger ? "/" + L.secondPassTrigger : ""); },
        r => Lat( r ) !== null && Lat( r ).accepted );
   Row( sample, "pupil", "edge width / hole edge / tail", "reported",
        r => { const L = Lat( r ); return (L === null || L.edgeWidth === undefined) ? "-" :
               F( L.edgeWidth ) + " / " + ((L.holeEdgeWidth >= 0) ? F( L.holeEdgeWidth ) : "tied") + " px / tail " +
               ((L.edgeTail > 0) ? F( L.edgeTail, 2 ) + " x " + F( L.edgeTailLength ) + " px" : "none"); }, null );
   Row( sample, "pupil", "vane shadows", "rendered only where measured",
        r => { const L = Lat( r ); if ( L === null ) return "-";
               if ( L.vaneRule !== undefined && L.vaneRule !== null )
                  return (L.vaneRule.rendered ? "rendered" : "none") + ", depth " + F( L.vaneRule.depth, 2 ) + " z " + F( L.vaneRule.z, 1 ) +
                         (L.vaneRule.reason ? " (" + L.vaneRule.reason + ")" : "");
               const G = r.lattices.find( q => q.id === L.id );
               return (G && G.vanes) ? G.vanes.mode || "model" : "none"; }, null );
   Row( sample, "kappa", "kappa (used, F, sigma)", "rule of 4.2",
        r => { const L = Lat( r ); if ( L === null ) return "-"; const k = L.kappaFit || {};
               return F( L.kappa, 4 ) + " (would be " + F( (k.value !== undefined) ? k.value : k.kappa, 4 ) + ", used " + k.used +
                      ", F " + F( (k.F !== undefined) ? k.F : k.gain, 1 ) + ", sigma " + F( k.sigma, 4 ) +
                      (k.oneSided ? ", oneSided" : "") + (k.glass && k.glass.kappa !== undefined ? ", glass " + F( k.glass.kappa, 4 ) : "") + ")"; },
        null );
   Row( sample, "tilt", "reflector tilt f (used, F, from)", "fitted or held by the gate",
        r => { const L = Lat( r ); if ( L === null || !L.tiltFit ) return "-"; const t = L.tiltFit;
               return F( t.value, 3 ) + " +/- " + F( t.sigma, 3 ) + " used " + t.used + " F " + F( t.F, 1 ) + " from " + t.from +
                      (t.gate ? " (" + t.gate + ")" : ""); }, null );
   Row( sample, "copies", "lattice copies", "per 7.17 (R14)",
        r => { const L = Lat( r ); if ( L === null || !L.copiesFit ) return "not tried";
               const c = L.copiesFit; return (c.tried ? "tried" : "not tried") + ", accepted " + c.accepted +
               (c.kind ? ", " + c.kind : "") + (c.label ? " (" + c.label + ")" : "") + ", sep " + F( c.separation ) +
               ", F " + F( c.F, 1 ) + (c.reason ? ", " + c.reason : ""); }, null );
   Row( sample, "second lattice", "second lattice", "decided by the rule (7.6)",
        r => { const s = Src( r ); if ( s === null ) return "-";
               const extra = s.lattices.slice( 1 ).filter( q => q.accepted );
               const cand = (s.secondLatticeCandidates || []).map( c => "K " + F( c.K, 0 ) + " z " + F( c.z, 1 ) + " " + c.note );
               return (extra.length > 0 ? extra.map( q => "ACCEPTED K " + F( q.K, 0 ) + " z " + F( q.z, 1 ) +
                                                        " surface " + q.surface + (q.corroboratedBy ? " corroborated" : "") ).join( "; " ) : "none") +
                      (cand.length > 0 ? "; candidates: " + cand.join( "; " ) : ""); }, null );
   Row( sample, "source", "source (method, sigma)", "per 7.7",
        r => { const s = Src( r ); return (s === null) ? "-" : "(" + F( s.x ) + ", " + F( s.y ) + ") " + s.method + " +/- " +
               F( s.sigma ) + (s.estimated ? " estimated" : "") + (s.confirm ? " confirm" : "") +
               ((s.inconsistent || []).length > 0 ? " inconsistent " + s.inconsistent.join( "," ) : ""); }, null );
   Row( sample, "source", "association radius (tiltBound 0.03)", "reported",
        r => { const s = Src( r ); return (s === null || !s.associationRadius) ? "-" : F( s.associationRadius ) + " px"; }, null );
   Row( sample, "ghost", "zero orders (radius per channel, z, distance)", "per 7.13",
        r => { const s = Src( r ); const cp = (s !== null) ? s.patternCentre : null;
               return Ghosts( r ).map( g => GhostText( g, cp ) ).join( "; " ) || "none"; }, null );
   Row( sample, "ghost", "removed ghosts: step re-measured / original", "within +/-25 % (30 % warped)",
        r => Removed( r ).map( g => "R0 " + F( g.R0 ) + ": " + Flatness( g ) ).join( "; " ) || "none removed", null );
}

function SourceRow( sample, truth, tol, method )
{
   Row( sample, "source", "source vs truth", "(" + truth[0] + ", " + truth[1] + ") +/- " + tol + " px, " + method,
        r => { const s = Src( r ); return (s === null) ? "-" : F( Math.hypot( s.x - truth[0], s.y - truth[1] ), 2 ) + " px, " + s.method; },
        r => { const s = Src( r ); return s !== null && Math.hypot( s.x - truth[0], s.y - truth[1] ) <= tol && s.method === method; } );
}

function EstimatedSourceRow( sample, truth )
{
   Row( sample, "source", "estimated source: truth within 2.5 sigma", "(" + truth[0] + ", " + truth[1] + ") +/- 1.5 px",
        r => { const s = Src( r ); if ( s === null ) return "-"; const d = Math.hypot( s.x - truth[0], s.y - truth[1] );
               return F( d ) + " px off, sigma " + F( s.sigma ) + " (" + F( d/Math.max( s.sigma, 1e-9 ), 2 ) + " sigma), " + s.method +
                      (s.estimated ? " estimated" : ""); },
        r => { const s = Src( r ); return s !== null && s.estimated === true && s.method !== "star" &&
               Math.hypot( s.x - truth[0], s.y - truth[1] ) <= 2.5*Math.sqrt( s.sigma*s.sigma + 1.5*1.5 ); } );
}

function Range( sample, group, criterion, target, get, lo, hi, d )
{
   Row( sample, group, criterion, target, r => F( get( r ), d ), r => { const v = get( r ); return v >= lo && v <= hi; } );
}

function Within( sample, group, criterion, ref, tol, get, d, relative )
{
   const target = ref + (relative ? " +/- " + (100*tol) + " %" : " +/- " + tol);
   Row( sample, group, criterion, target,
        r => { const v = get( r ); return F( v, d ) + (relative ? " (" + F( 100*(v/ref - 1), 2 ) + " %)" : ""); },
        r => { const v = get( r ); return relative ? Math.abs( v/ref - 1 ) <= tol : Math.abs( v - ref ) <= tol; } );
}

function OffsetRow( sample, ref, tol, label )
{
   Row( sample, "geometry", label || "pattern centre - source", "(" + ref[0] + ", " + ref[1] + ") +/- " + tol + " px",
        r => { const o = Offset( r ); return (o === null) ? "-" : "(" + F( o.x ) + ", " + F( o.y ) + "), off by " +
               F( Math.hypot( o.x - ref[0], o.y - ref[1] ) ); },
        r => { const o = Offset( r ); return o !== null && Math.hypot( o.x - ref[0], o.y - ref[1] ) <= tol; } );
}

function OrderRow( sample, m, n, ref, tol )
{
   Row( sample, "geometry", "order (" + m + "," + n + ") from the pattern centre", ref + " +/- " + tol + " px",
        r => { const L = Lat( r ); if ( L === null ) return "-"; const p = C.MLRPlateMap( m*L.s, n*L.s, L.K );
               return F( Math.hypot( p.x, p.y ) ); },
        r => { const L = Lat( r ); const p = C.MLRPlateMap( m*L.s, n*L.s, L.K ); return Math.abs( Math.hypot( p.x, p.y ) - ref ) <= tol; } );
}

// ----------------------------------------------------------------------------

function Sirius()
{
   const s = "sirius";
   Common( s );
   Row( s, "acceptance", "accepted in R only", "R yes; G, B no",
        r => { const L = Lat( r ); return (L === null) ? "-" : L.channels.map( c => c.accepted ).join( "/" ); },
        r => { const c = Lat( r ).channels; return c[0].accepted && !c[1].accepted && !c[2].accepted; } );
   for ( const [ k, ref, tol ] of [ [ 0, 905, 25 ], [ 1, 1886, 20 ], [ 2, 3057, 20 ] ] )
      Within( s, "geometry", "ladder order " + (k + 1), ref, tol, r => Lat( r ).ladder[k], 1 );
   Range( s, "geometry", "disc radius", "400 to 415 px", r => Lat( r ).discRadius, 400, 415 );
   OffsetRow( s, [ 36, -12 ], 5 );
   SourceRow( s, [ 5405.2, 3007.6 ], 0.5, "star" );
   Row( s, "kappa", "kappa held at 0 (s fitted: R13)", "0 exactly", r => F( Lat( r ).kappa, 4 ), r => Lat( r ).kappa === 0 );
   Row( s, "pupil", "no tail kept", "none", r => (Lat( r ).edgeTail > 0) ? "tail kept" : "none", r => !(Lat( r ).edgeTail > 0) );
   Row( s, "copies", "no copies", "none", r => (Lat( r ).copies === null || Lat( r ).copies === undefined) ? "none" : "copies",
        r => Lat( r ).copies === null || Lat( r ).copies === undefined );
   // the ghost (design 9.3; radii per R12: mid-ramp R 349, G 349, B 342 +/- 5)
   const Disc = r => Ghosts( r ).find( g => g.R0 >= 320 && g.R0 <= 370 ) || null;
   Row( s, "ghost", "338/350 px disc found in 2-D, radii R/G/B", "R12: 349/349/342 +/- 5 (design: 350/338/337)",
        r => { const g = Disc( r ); return (g === null) ? "none" : (g.perChannel || []).map( p => F( p.radius ) ).join( "/" ); },
        r => { const g = Disc( r ); const want = [ 349, 349, 342 ];
               return g !== null && g.perChannel.every( ( p, c ) => Math.abs( p.radius - want[c] ) <= 5 ); } );
   Row( s, "ghost", "disc centre - star", "(+34.3, -5.5) +/- 3 px",
        r => { const g = Disc( r ); const q = Src( r ); return (g === null) ? "-" : "(" + F( g.cx - q.x ) + ", " + F( g.cy - q.y ) + ")"; },
        r => { const g = Disc( r ); const q = Src( r ); return g !== null && Math.hypot( g.cx - q.x - 34.3, g.cy - q.y + 5.5 ) <= 3; } );
   Row( s, "ghost", "the disc removed, flat within +/-25 %", "removed; every removed edge 0.75 to 1.25 or within 2 sigma",
        r => { const g = Disc( r ); return (g === null) ? "-" : (g.selected && g.accepted ? "removed" : "not removed") + ", flat " + Flatness( g ); },
        r => { const g = Disc( r ); return g !== null && g.selected && g.accepted && g.tests.flat === true; } );
   Row( s, "ghost", "the 400 px component (R12: a threshold case)", "found; removed where confirmed (z >= 4)",
        r => { const g = Ghosts( r ).find( q => q.R0 >= 385 && q.R0 <= 415 ); return (g === undefined) ? "none" : GhostText( g, Src( r ).patternCentre ); },
        null );
   Row( s, "ghost", "259 and 470 px not selected", "not removed",
        r => Removed( r ).filter( g => Math.abs( g.R0 - 259 ) <= 15 || Math.abs( g.R0 - 470 ) <= 15 ).length + " removed",
        r => Removed( r ).filter( g => Math.abs( g.R0 - 259 ) <= 15 || Math.abs( g.R0 - 470 ) <= 15 ).length === 0 );
   Row( s, "ghost", "interiorRatio per channel", "reported",
        r => { const g = Disc( r ); return (g === null) ? "-" : (g.perChannel || []).map( p => F( p.interiorRatio, 2 ) ).join( "/" ); }, null );
}

function IC2220()
{
   const s = "ic2220";
   Common( s );
   Range( s, "geometry", "K", "6400 to 6530 px", r => Lat( r ).K, 6400, 6530 );
   Range( s, "geometry", "epsilon", "0.38 to 0.46 (R9)", r => Lat( r ).epsilon, 0.38, 0.46, 3 );
   OffsetRow( s, [ -104, 51 ], 20 );
   SourceRow( s, [ 1571.9, 3060.8 ], 1, "star" );
   Row( s, "edge model", "(i) one lattice: mid-edge radii 183/436 +/- 12, edgeWidth 80-130 px; or (ii) copies",
        "either, reported with the other's F",
        r => { const L = Lat( r ); const c = L.copiesFit || {};
               return (c.accepted ? "(ii) copies " + c.kind + " sep " + F( c.separation ) :
                       "(i) one lattice: radii " + F( Hole( L ) ) + "/" + F( L.discRadius ) + ", edge " + F( L.edgeWidth )) +
                      "; copies " + (c.tried ? "tried F " + F( c.F, 1 ) + (c.reason ? " (" + c.reason + ")" : "") : "not tried"); },
        r => { const L = Lat( r ); const c = L.copiesFit || {};
               if ( c.accepted ) return c.separation >= 55 && c.separation <= 95;
               return Math.abs( Hole( L ) - 183 ) <= 12 && Math.abs( L.discRadius - 436 ) <= 12 && L.edgeWidth >= 80 && L.edgeWidth <= 130; } );
   Row( s, "ghost", "no ghost", "none removed", r => Removed( r ).length + " removed", r => Removed( r ).length === 0 );
   Row( s, "second lattice", "no second lattice", "none", r => Src( r ).lattices.filter( q => q.accepted ).length - 1 + " extra",
        r => Src( r ).lattices.filter( q => q.accepted ).length === 1 );
}

function Sub( s, ha )
{
   const R = ha ? { src: [ 4838.4, 3149.6 ], K: 18816.9, X1: 3335.7, X1tol: 5, Ro: 1137.8, Ri: 617.2, eps: 0.543, off: [ -52.4, 225.1 ] } :
                  { src: [ 4868.9, 3171.1 ], K: 19037.6, X1: 2557.9, X1tol: 4, Ro: 1153.4, Ri: 623.3, eps: 0.541, off: [ -102.4, -38.0 ] };
   Common( s );
   Row( s, "stage 0", "singleSub raised", "yes", r => (r.imageFlags || {}).singleSub, r => r.imageFlags.singleSub === true );
   SourceRow( s, R.src, 2, "star" );
   Within( s, "geometry", "K", R.K, 0.0015, r => Lat( r ).K, 1, true );
   Within( s, "geometry", "first order from the pattern centre", R.X1, R.X1tol, r => Lat( r ).ladder[0], 1 );
   Within( s, "geometry", "outer radius (step)", R.Ro, 0.005, r => Lat( r ).discRadius, 1, true );
   Within( s, "geometry", "hole radius (step)", R.Ri, 0.008, r => Hole( Lat( r ) ), 1, true );
   Within( s, "geometry", "epsilon", R.eps, 0.006, r => Lat( r ).epsilon, 4 );
   OffsetRow( s, R.off, 5 );
   // design 9.3: if the edge profile does not bring the size rows inside
   // their tolerances, the shortfall is reported against the offsets R10
   // expects of a least-squares template, which then become the reference
   Row( s, "geometry", "size against R10's least-squares template (the fallback reference)",
        "outer +5 to +15 px, hole -4 to -8 px, eps about -0.009, first order -0.15 to -0.28 %",
        r => { const L = Lat( r ); return "outer " + F( L.discRadius - R.Ro ) + " px, hole " + F( Hole( L ) - R.Ri ) + " px, eps " +
               F( L.epsilon - R.eps, 4 ) + ", first order " + F( 100*(L.ladder[0]/R.X1 - 1), 2 ) + " %"; },
        r => { const L = Lat( r ); const o = L.discRadius - R.Ro; const h = Hole( L ) - R.Ri; const x = L.ladder[0]/R.X1 - 1;
               return o >= 5 && o <= 15 && h >= -8 && h <= -4 && x >= -0.0028 && x <= -0.0015; } );
   if ( ha )
   {
      Row( s, "kappa", "kappa: two radii, used only at F >= 9", "reported", r => F( Lat( r ).kappa, 4 ), null );
      const D = r => Ghosts( r ).find( g => g.R0 >= 1080 && g.R0 <= 1170 ) || null;
      Row( s, "ghost", "Ha donut about cp (15 px): edges 1123 +/- 20 and 626 +/- 15, both confirmed, removed",
           "found, removed, flat +/-25 %",
           r => { const g = D( r ); const cp = Src( r ).patternCentre; return (g === null) ? "none" : GhostText( g, cp ) +
                  ", hole " + F( g.R0*(g.epsilon || 0) ) + ", flat " + Flatness( g ); },
           r => { const g = D( r ); const cp = Src( r ).patternCentre;
                  return g !== null && Math.abs( g.R0 - 1123 ) <= 20 && Math.abs( g.R0*g.epsilon - 626 ) <= 15 &&
                         Math.hypot( g.cx - cp.x, g.cy - cp.y ) <= 15 && g.selected && g.accepted && g.tests.flat === true; } );
      Row( s, "second lattice", "none", "none", r => Src( r ).lattices.filter( q => q.accepted ).length - 1 + " extra",
           r => Src( r ).lattices.filter( q => q.accepted ).length === 1 );
   }
   else
   {
      Range( s, "kappa", "OIII kappa used, -0.06 to -0.12", "-0.06 to -0.12", r => Lat( r ).kappa, -0.12, -0.06, 4 );
      const A = r => Ghosts( r ).find( g => g.R0 >= 760 && g.R0 <= 820 ) || null;
      Row( s, "ghost", "OIII annulus: outer 780-800, hole 410 +/- 15 (0.52 +/- 0.04), within 20 px of cp, removed",
           "found, removed, flat +/-25 %",
           r => { const g = A( r ); const cp = Src( r ).patternCentre; return (g === null) ? "none" : GhostText( g, cp ) +
                  ", hole " + F( g.R0*(g.epsilon || 0) ) + ", flat " + Flatness( g ); },
           r => { const g = A( r ); const cp = Src( r ).patternCentre;
                  return g !== null && g.R0 >= 780 && g.R0 <= 800 && Math.abs( g.R0*g.epsilon - 410 ) <= 15 &&
                         Math.hypot( g.cx - cp.x, g.cy - cp.y ) <= 20 && g.selected && g.accepted && g.tests.flat === true; } );
      Row( s, "ghost", "the 1156 px donut not removed unless its edge is confirmed", "reported",
           r => { const g = Ghosts( r ).find( q => q.R0 >= 1120 && q.R0 <= 1190 ); return (g === undefined) ? "none" : GhostText( g, Src( r ).patternCentre ); },
           null );
      Row( s, "second lattice", "none within 0.75-1.35 K; the 24.2 mm candidate decided by the rule (R12: rejected)",
           "none accepted in 0.75-1.35 K",
           r => { const q = Src( r ).lattices.slice( 1 ).filter( x => x.accepted ); return q.length + " extra" +
                  q.map( x => " K " + F( x.K, 0 ) ).join( "" ); },
           r => Src( r ).lattices.slice( 1 ).filter( x => x.accepted && x.K/Lat( r ).K >= 0.75 && x.K/Lat( r ).K <= 1.35 ).length === 0 );
   }
   Row( s, "copies", "never tried on a single sub", "not tried", r => (Lat( r ).copiesFit && Lat( r ).copiesFit.tried) ? "tried" : "not tried",
        r => !(Lat( r ).copiesFit && Lat( r ).copiesFit.tried) );
}

function Master( s, ha )
{
   const R = ha ? { src: [ 4754.7, 3168.0 ], K: 18807.0, orders: [ [ 1, 0, 3334 ], [ 1, 1, 4794 ] ], Ro: 1140.8, Ri: 619.2, eps: 0.5435,
                    cp: [ 4708.6, 3393.8 ] } :
                  { src: [ 4764.9, 3145.8 ], K: 19051.1, orders: [ [ 1, 0, 2560 ], [ 1, 1, 3652 ], [ 2, 0, 5263 ] ], Ro: 1156.0,
                    Ri: 622.5, eps: 0.5392, cp: [ 4655.1, 3123.2 ] };
   Common( s );
   Row( s, "stage 0", "warped and starless raised", "both", r => JSON.stringify( { warped: (r.imageFlags || {}).warped, starless: (r.imageFlags || {}).starless } ),
        r => r.imageFlags.warped === true && r.imageFlags.starless === true );
   Within( s, "geometry", "K", R.K, 0.002, r => Lat( r ).K, 1, true );
   for ( const [ m, n, ref ] of R.orders )
      OrderRow( s, m, n, ref, 15 );
   Within( s, "geometry", "outer radius", R.Ro, 0.007, r => Lat( r ).discRadius, 1, true );
   Within( s, "geometry", "hole radius", R.Ri, 0.010, r => Hole( Lat( r ) ), 1, true );
   Within( s, "geometry", "epsilon", R.eps, 0.008, r => Lat( r ).epsilon, 4 );
   Row( s, "geometry", "pattern centre", "(" + R.cp[0] + ", " + R.cp[1] + ") +/- 10 px",
        r => { const q = Src( r ).patternCentre; return "(" + F( q.x ) + ", " + F( q.y ) + "), off by " + F( Math.hypot( q.x - R.cp[0], q.y - R.cp[1] ) ); },
        r => { const q = Src( r ).patternCentre; return Math.hypot( q.x - R.cp[0], q.y - R.cp[1] ) <= 10; } );
   EstimatedSourceRow( s, R.src );
   Row( s, "source", "no residue patch becomes a source", "the source is not a star",
        r => Src( r ).method, r => Src( r ).method !== "star" );
   if ( ha )
   {
      const D = r => Ghosts( r ).find( g => g.R0 >= 1080 && g.R0 <= 1170 ) || null;
      Row( s, "ghost", "donut found about cp with no star, removed, +/-30 %", "removed",
           r => { const g = D( r ); return (g === null) ? "none" : GhostText( g, Src( r ).patternCentre ) + ", flat " + Flatness( g ); },
           r => { const g = D( r ); return g !== null && g.selected && g.accepted; } );
   }
   else
   {
      const A = r => Ghosts( r ).find( g => g.R0 >= 760 && g.R0 <= 820 ) || null;
      Row( s, "ghost", "780 px annulus found and removed with no star, +/-30 %", "removed",
           r => { const g = A( r ); return (g === null) ? "none" : GhostText( g, Src( r ).patternCentre ) + ", flat " + Flatness( g ); },
           r => { const g = A( r ); return g !== null && g.selected && g.accepted; } );
      Row( s, "second lattice", "the 0.87-0.90 lattices (M8 K 17138, M9 16496) rejected", "none accepted",
           r => { const q = Src( r ).lattices.slice( 1 ).filter( x => x.accepted ); return q.length + " extra" + q.map( x => " K " + F( x.K, 0 ) ).join( "" ); },
           r => Src( r ).lattices.slice( 1 ).filter( x => x.accepted ).length === 0 );
   }
   Row( s, "copies", "never tried on a warped master", "not tried", r => (Lat( r ).copiesFit && Lat( r ).copiesFit.tried) ? "tried" : "not tried",
        r => !(Lat( r ).copiesFit && Lat( r ).copiesFit.tried) );
}

function Seeded( s, truth )
{
   Row( s, "source", "seeded with the sub's offset: method offset or spikes within 20 px (6 px if spikes)",
        "(" + truth[0] + ", " + truth[1] + ")",
        r => { const q = Src( r ); return (q === null) ? "-" : F( Math.hypot( q.x - truth[0], q.y - truth[1] ) ) + " px, " + q.method +
               " +/- " + F( q.sigma ); },
        r => { const q = Src( r ); const d = Math.hypot( q.x - truth[0], q.y - truth[1] );
               return (q.method === "offset" && d <= 20) || (q.method === "spikes" && d <= 6); } );
   Row( s, "lattice", "accepted", "yes", r => { const L = Lat( r ); return (L === null) ? "none" : String( L.accepted ); },
        r => Lat( r ) !== null && Lat( r ).accepted );
}

function R14( s, file )
{
   const truth = JSON.parse( fs.readFileSync( path.join( ROOT, file ), "utf8" ) );
   Common( s );
   const star = truth.star_xy;
   if ( truth.r14_measured !== undefined && truth.r14_measured !== null )
   {
      const m = truth.r14_measured;
      const off = m.centre_sensor_frame.edges_fitted;
      Within( s, "geometry", "K (R14)", m.K_px, 0.005, r => Lat( r ).K, 1, true );
      OffsetRow( s, [ Math.round( off[0] ), Math.round( off[1] ) ], 8, "pattern centre - star (R14, own frame)" );
      Row( s, "edge model", "one lattice, no copies; mid-edge radii " + m.mid_edge_radii_edges_fitted.map( v => v.toFixed( 0 ) ).join( "/" ) +
           " +/- 12; ramps ~" + m.ramp_full_width_hole_outer.map( v => v.toFixed( 0 ) ).join( "/" ) + " px", "one lattice, no copies",
           r => { const L = Lat( r ); return "radii " + F( Hole( L ) ) + "/" + F( L.discRadius ) + ", edge " + F( L.edgeWidth ) +
                  (L.holeEdgeWidth >= 0 ? " (hole " + F( L.holeEdgeWidth ) + ")" : "") + ", copies " +
                  ((L.copiesFit && L.copiesFit.accepted) ? "ACCEPTED" : "none"); },
           r => { const L = Lat( r ); return !(L.copiesFit && L.copiesFit.accepted) &&
                  Math.abs( Hole( L ) - m.mid_edge_radii_edges_fitted[0] ) <= 12 && Math.abs( L.discRadius - m.mid_edge_radii_edges_fitted[1] ) <= 12; } );
   }
   else
   {
      const p = truth.parts.map( q => q.pattern_centre_minus_star_in_this_frame.soft_edge_fit );
      Row( s, "copies", "a real flip pair: copies at (" + p.map( q => q.map( v => v.toFixed( 0 ) ).join( ", " ) ).join( ") and (" ) +
           ") px, 52.6 px apart", "accepted with centres within 10 px, or reported with F",
           r => { const L = Lat( r ); const c = L.copiesFit || {}; if ( !c.accepted ) return "not accepted (" + (c.tried ? "tried, F " + F( c.F, 1 ) +
                  ", sep " + F( c.separation ) + (c.reason ? ", " + c.reason : "") : "not tried") + ")";
                  return c.kind + " " + c.label + ", centres " + (c.centres || []).map( q => "(" + F( q.x - star[0] ) + ", " + F( q.y - star[1] ) + ")" ).join( " " ) +
                         ", sep " + F( c.separation ) + ", weights " + (c.weights || []).map( w => F( w, 2 ) ).join( "/" ); },
           r => { const c = Lat( r ).copiesFit || {}; if ( !c.accepted ) return false;
                  return (c.centres || []).every( q => p.some( t => Math.hypot( q.x - star[0] - t[0], q.y - star[1] - t[1] ) <= 10 ) ); } );
      const one = truth.single_lattice_fit_of_the_sum.soft_edge_fit;
      OffsetRow( s, [ Math.round( one[0] ), Math.round( one[1] ) ], 20, "single-lattice offset (R14 (" + one.map( v => v.toFixed( 0 ) ).join( ", " ) + "))" );
   }
   SourceRow( s, star, 2, "star" );
}

// ----------------------------------------------------------------------------
// cos^4 on and off (design 4.7), the fitted geometry held
// ----------------------------------------------------------------------------

/*
 * A plain FITS reader for the raw subs (BITPIX 16 with BZERO, one plane),
 * scaled to [0,1] as PixInsight reads 16-bit integers (divided by 65535).
 */
function ReadFITS( file )
{
   const buf = fs.readFileSync( file );
   const card = {};
   let off = 0;
   for ( ;; off += 2880 )
   {
      let end = false;
      for ( let k = 0; k < 36; ++k )
      {
         const line = buf.toString( "latin1", off + 80*k, off + 80*(k + 1) );
         const key = line.slice( 0, 8 ).trim();
         if ( key === "END" )
         {
            end = true;
            break;
         }
         if ( line[8] === "=" )
            card[key] = line.slice( 10 ).split( "/" )[0].trim();
      }
      if ( end )
         break;
   }
   off += 2880;
   const W = parseInt( card.NAXIS1, 10 );
   const H = parseInt( card.NAXIS2, 10 );
   if ( parseInt( card.BITPIX, 10 ) !== 16 )
      throw new Error( "ReadFITS(): only BITPIX 16" );
   const bzero = parseFloat( card.BZERO || "0" );
   const bscale = parseFloat( card.BSCALE || "1" );
   const out = new Float32Array( W*H );
   for ( let i = 0; i < W*H; ++i )
      out[i] = (bzero + bscale*buf.readInt16BE( off + 2*i ))/65535;
   return { width: W, height: H, channels: [ out ] };
}

function ReadChannels( file )
{
   if ( /\.fits?$/i.test( file ) )
      return ReadFITS( file );
   const h = XISF.ReadXISFHeader( file );
   const im = h.images[0];
   const channels = [];
   for ( let c = 0; c < im.channels; ++c )
      channels.push( XISF.ReadXISFChannel( file, im, c ) );
   return { width: im.width, height: im.height, channels };
}

function Cos4( sample, r )
{
   const L = r.lattices.find( q => q.accepted );
   if ( L === undefined )
      return null;
   const config = SAMPLES[sample];
   const file = path.join( ROOT, config.file );
   const img = ReadChannels( file );
   const factor = r.plan.factor;
   const maps = C.MLRBuildMaps( img.channels, img.width, img.height, factor );
   const p = r.planDetail.pipeline;
   const base = { star: L.star, focalRatio: p.focalRatio, obstruction: p.obstruction, sImgUm: p.sImgUm, pitchUm: p.pitchUm,
                  s: p.s, vanes: (L.vanes !== null && L.vanes !== undefined) ? p.vanes : null, maxLattices: 1, maxEvaluations: 0, fitCopies: false, acceptRefinedPupil: false,
                  fitEdgeProfile: false, fitReflectorTilt: false, vaneMode: "m9", kappaRule: "m9", fitDistortion: false,
                  referenceChannel: r.referenceChannel };
   const out = {};
   for ( const on of [ true, false ] )
   {
      const init = Object.assign( {}, L, { obliquity: on } );
      const fit = C.MLRFitLattice( maps, Object.assign( {}, base, { initial: init, discObliquity: on } ) );
      out[on ? "on" : "off"] = fit.lattices[0].score;
   }
   out.change = out.on/out.off - 1;
   return out;
}

// ----------------------------------------------------------------------------

function Main()
{
   const cos4 = process.argv.includes( "--cos4" );
   const list = [ [ "sirius", Sirius ], [ "ic2220", IC2220 ], [ "haSub", s => Sub( s, true ) ], [ "oiiiSub", s => Sub( s, false ) ],
                  [ "ha", s => Master( s, true ) ], [ "oiii", s => Master( s, false ) ],
                  [ "ic2220EastApr", s => R14( s, SAMPLES[s].truthFile ) ], [ "ic2220SynFlip", s => R14( s, SAMPLES[s].truthFile ) ],
                  [ "haSeeded", s => Seeded( s, [ 4754.7, 3168.0 ] ) ], [ "oiiiSeeded", s => Seeded( s, [ 4764.9, 3145.8 ] ) ] ];
   const cos4Rows = [];
   for ( const [ s, fn ] of list )
   {
      s_runs[s] = { m8: Load( s ), m9: Load( s + "-m9" ), m9b: Load( s + "-m9b" ) };
      // the M9 core on the raw subs ran in Node in R10 (private products)
      const r10 = { haSub: "core_Ha_raw.json", oiiiSub: "core_OIII_raw.json" }[s];
      if ( s_runs[s].m9 === null && r10 !== undefined )
      {
         const f = path.join( ROOT, "samples", "analysis", "rcos-subs", r10 );
         if ( fs.existsSync( f ) )
            s_runs[s].m9 = Object.assign( { lattices: [], imageFlags: null }, JSON.parse( fs.readFileSync( f, "utf8" ) ) );
      }
      if ( s_runs[s].m9b === null && s_runs[s].m9 === null && s_runs[s].m8 === null )
         continue;
      try
      {
         fn( s );
      }
      catch ( x )
      {
         s_rows.push( { sample: s, group: "error", criterion: "scoring failed", target: "", m8: "", m9: "", m9b: String( x.stack || x ), verdict: "FAIL" } );
      }
      if ( cos4 && s_runs[s].m9b !== null )
         try
         {
            const c = Cos4( s, s_runs[s].m9b );
            if ( c !== null )
               cos4Rows.push( { sample: s, on: c.on, off: c.off, change: c.change } );
         }
         catch ( x )
         {
            cos4Rows.push( { sample: s, error: String( x ) } );
         }
   }
   const lines = [ "MicrolensReflectionRemoval M9b scores (design 9.3 with R12 and R14); private, not for the repository",
                   "Columns: M8 | M9 | M9b (the target and the verdict are M9b's)" ];
   let last = "";
   let pass = 0;
   let fail = 0;
   for ( const r of s_rows )
   {
      if ( r.sample !== last )
      {
         lines.push( "", "== " + r.sample );
         last = r.sample;
      }
      if ( r.verdict === "pass" )
         ++pass;
      if ( r.verdict === "FAIL" )
         ++fail;
      lines.push( "   " + r.verdict.padEnd( 5 ) + " [" + r.group + "] " + r.criterion + "  (target: " + r.target + ")" );
      lines.push( "         M8:  " + r.m8 );
      lines.push( "         M9:  " + r.m9 );
      lines.push( "         M9b: " + r.m9b );
   }
   const pair = ( a, b, label, want, tol ) =>
   {
      const A = Lat( s_runs[a] ? s_runs[a].m9b : null );
      const B = Lat( s_runs[b] ? s_runs[b].m9b : null );
      if ( A === null || B === null )
         return;
      const ratio = A.ladder[0]/B.ladder[0];
      lines.push( "   " + (Math.abs( ratio - want ) <= tol ? "pass " : "FAIL ") + " [wavelength law] " + label + " first-order ratio Ha/OIII " +
                  ratio.toFixed( 4 ) + " (target " + want + " +/- " + tol + "); heights " + F( A.hMm, 3 ) + " and " + F( B.hMm, 3 ) +
                  " mm, " + F( Math.abs( A.hMm - B.hMm ), 3 ) + " mm apart" );
   };
   lines.push( "", "== the contributed pair" );
   pair( "haSub", "oiiiSub", "subs", 1.3041, 0.003 );
   pair( "ha", "oiii", "masters", 1.3035, 0.004 );
   if ( cos4Rows.length > 0 )
   {
      lines.push( "", "== cos^4 factor (design 4.7): lattice score with the fitted geometry held, factor on and off" );
      for ( const c of cos4Rows )
         lines.push( "   " + c.sample + ": " + (c.error ? c.error : "on " + c.on.toFixed( 5 ) + ", off " + c.off.toFixed( 5 ) + ", change " +
                     (100*c.change).toFixed( 2 ) + " %" + ((c.change < -0.01) ? "  (more than 1 % lower: the default goes off)" : "")) );
   }
   lines.push( "", "M9b verdicts: " + pass + " pass, " + fail + " fail (info rows not counted)" );
   fs.writeFileSync( path.join( OUT, "scores-m9b.txt" ), lines.join( "\n" ) + "\n" );
   fs.writeFileSync( path.join( OUT, "scores-m9b.json" ), JSON.stringify( { rows: s_rows, cos4: cos4Rows }, null, 1 ) );
   console.log( lines.join( "\n" ) );
}

Main();

// ----------------------------------------------------------------------------
// EOF score-m9b.js - Released 2026-11-30
