// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness (not shipped)
// ----------------------------------------------------------------------------
// score-m11h.js - Released 2026-12-02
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
 * The marking rows of design section 9.3 (o) (revision 8.16, milestone
 * M11h: marking by hand revised, a sky under each reflection), through the
 * built pipeline in Node. Holds no data and no path: the M42-field masters
 * are read through the local harness of R31 (tests/local/r31/, git-ignored;
 * the data folder is named by the environment variable R31_DIR), and
 * everything written goes to tests/local/output/ (git-ignored).
 *
 *    node tests/local/score-m11h.js [core=<dir>]
 *         [rows=sii,oiii,oiiiOne,ha,haMiddle,blue,skies,pictures]
 *
 * Each master is detected once as the dialog does with the focal ratio
 * typed (f/7.95); every entry is then applied alone through
 * MLRPipelineApplyMarked(), as Fit pattern does, with every lattice fit
 * timed (with and without the sky under each reflection).
 *
 * 1. SII: marks at (3067, 2506) and (1349, 788); the first alone with the
 *    star; each as rules 1 and rules 2: equal, K within 0.1 % of 9457.2,
 *    the centre within 2 px of (1349.0, 2506.7), not weak, no second fit
 *    (since M11j with markedVaneFew false; at the defaults rules 2 finds
 *    the vane shadows: K within 0.2 % of the switch off).
 * 2. OIII, two marks on one side, (2628, 2500) and (3920, 2500): rules 1 as
 *    M11g (a pair at their midpoint); rules 2: rings 1 and 2, the centre
 *    from the centre ghost scaled, the first fit discarded, the second
 *    within 0.15 disc radii of the marks, K within 2 % of 9460, the centre
 *    within 15 px of the star plus SII's fitted offset scaled, not weak.
 * 3. OIII, one mark: (2628, 2500); (3920, 2500) with ring 2; both clicked
 *    20 to 30 px off: K within 2 % (exact clicks) or 4 %, each fit within
 *    0.15 disc radii of its marks.
 * 4. H-alpha, one mark (3036, 2492) and the star: no ghost edge; the first
 *    fit discarded; the second within 0.15 disc radii, weak; the disc
 *    within 3 % of 572; K recorded.
 * 5. H-alpha with the middle given (1349, 2492): K within 1.5 % of 9460,
 *    the centre within 5 px of the mark; and with SII's offset as the saved
 *    offset of another filter (patternOffsetAny): within 3 % and 20 px.
 * 6. Blue, one mark (3260, 2490) with ring 2: rules 1 no fit; rules 2 the
 *    second fit within 0.15 disc radii, weak; s and K recorded; the change
 *    of K against the chosen start under 1 %.
 * 7. The removal under both skies: SII marked, today's sky and the sky
 *    under each reflection (forced on every fit of the entry): the residual
 *    per disc in the footprint (|median inside 0.8 R - median of the ring
 *    1.1 to 1.3 R| over the noise), the fitted disc radius; the sky under
 *    each reflection at most 10 % worse.
 * 8. Time: per entry, the fit with the sky under each reflection against
 *    the plain fit of the same entry (target at most 3 times).
 * 9. Pictures: OIII, H-alpha, Blue before and after with the fitted
 *    outline, the marks and the middle.
 *
 * Writes tests/local/output/scores-m11h.txt and scores-m11h.json, and the
 * pictures under tests/local/output/m11h/.
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );

const ROOT = path.resolve( __dirname, "..", ".." );
const OUT = path.join( __dirname, "output" );
const M11H = path.join( OUT, "m11h" );
fs.mkdirSync( M11H, { recursive: true } );

const args = {};
for ( const a of process.argv.slice( 2 ) )
{
   const m = /^([A-Za-z0-9]+)=(.*)$/.exec( a );
   if ( m !== null )
      args[m[1]] = m[2];
}
const ROWS = (args.rows || "sii,oiii,oiiiOne,ha,haMiddle,blue,skies,pictures").split( "," );
const lines = [];
const T0 = Date.now();
function Log( text )
{
   const line = "[" + ((Date.now() - T0)/1000).toFixed( 0 ) + " s] " + text;
   lines.push( line );
   console.log( line );
   fs.writeFileSync( path.join( OUT, "scores-m11h.txt" ), lines.join( "\n" ) + "\n" );
}
const report = { rows: [], times: [] };
function Row( row, sample, pass, text )
{
   report.rows.push( { row, sample, pass, text } );
   Log( (pass === null ? "      " : pass ? "PASS  " : "FAIL  ") + row + " | " + sample + " | " + text );
   fs.writeFileSync( path.join( OUT, "scores-m11h.json" ), JSON.stringify( report, null, 1 ) );
}

// ----------------------------------------------------------------------------
// The core: the working tree's (a copy)
// ----------------------------------------------------------------------------

function CopyCore()
{
   if ( args.core )
      return path.resolve( args.core );
   const dir = path.join( M11H, "core-m11h" );
   fs.rmSync( dir, { recursive: true, force: true } );
   fs.mkdirSync( path.join( dir, "tests", "local" ), { recursive: true } );
   fs.cpSync( path.join( ROOT, "src" ), path.join( dir, "src" ), { recursive: true } );
   fs.mkdirSync( path.join( dir, "tools" ), { recursive: true } );
   for ( const f of fs.readdirSync( path.join( ROOT, "tools" ) ) )
      if ( f.endsWith( ".js" ) )
         fs.copyFileSync( path.join( ROOT, "tools", f ), path.join( dir, "tools", f ) );
   for ( const f of [ "node-entry.js", "MLRLatency.js" ] )
      fs.copyFileSync( path.join( __dirname, f ), path.join( dir, "tests", "local", f ) );
   return dir;
}

const core = CopyCore();
Log( "core " + path.relative( ROOT, core ) );
const C = require( path.join( core, "tools", "pjsr-node.js" ) ).Load( path.join( core, "tests", "local", "node-entry.js" ) ).context;
const PNG = require( path.join( ROOT, "tools", "png-node.js" ) );
const R31 = require( path.join( __dirname, "r31", "r31-common.js" ) );

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

const F = ( x, d ) => (typeof x === "number" && x === x) ? x.toFixed( d === undefined ? 2 : d ) : "-";
const NONE = { corrected: false, mask: null, grid: false };
const SII = { K: 9457.2, disc: 574.5, centre: { x: 1349.0, y: 2506.7 } };
const REF_K = 9460;
const HA_DISC = 572;

/*
 * A master detected as the dialog does with the focal ratio typed.
 */
const s_masters = {};
function Master( filter )
{
   if ( s_masters[filter] !== undefined )
      return s_masters[filter];
   const s = R31.Read( filter );
   const plan = R31.PlanOf( C, s, "dialogF" );
   const maps = C.MLRBuildMaps( s.channels, s.width, s.height, plan.pipeline.factor );
   const options = Object.assign( {}, plan.pipeline, { maps, outputs: NONE } );
   const t = process.hrtime.bigint();
   const result = C.MLRRunPipeline( s.channels, s.width, s.height, options );
   const seconds = Number( process.hrtime.bigint() - t )/1e9;
   C.MLRPipelineKeepBase( result );
   Log( filter + ": " + s.width + " x " + s.height + "; detection " + F( seconds, 1 ) + " s, " + result.lattices.length +
        " lattice(s) accepted" );
   s_masters[filter] = { s, plan, options, result };
   return s_masters[filter];
}

/*
 * The dialog's star for marks (MLRMarksStar() on the marking pool, as
 * ui/MLRMarking.js builds it).
 */
function DialogStar( m, marks, rules )
{
   const r = m.result;
   const pool = [];
   // the detection's sources (each entry is applied alone: an earlier
   // entry's source is not in the pool; 2026-12-03)
   for ( const q of C.MLRPipelineKeepBase( r ).sources )
      pool.push( { x: q.x, y: q.y, id: q.id, kind: "source", estimated: q.estimated === true,
                   brightness: (q.lattices.length > 0) ? (q.lattices[0].sumZ || 0) : 0 } );
   for ( const c of (r.located.candidates || []) )
   {
      if ( [ "star", "spikes", "residue" ].indexOf( c.kind ) < 0 && c.kind !== undefined )
         continue;
      if ( !(c.x === c.x) || pool.some( p => Math.hypot( p.x - c.x, p.y - c.y ) <= 8 ) )
         continue;
      pool.push( { x: c.x, y: c.y, id: null, kind: c.kind || "star", estimated: false, brightness: c.flux || 0 } );
   }
   const lc = r.located.context;
   const fo = lc.fitOptions || {};
   const context = { star: null, s: (lc.s > 0) ? lc.s : 0, pitchUm: lc.pitchUm, sRange: fo.sRange || null,
                     focalRatio: lc.focalRatio, obstruction: lc.obstruction, obstructionUnknown: lc.obstructionUnknown,
                     width: lc.width, height: lc.height, sensorCentre: lc.sensorCentre, tiltBound: lc.tiltBound };
   if ( rules === 2 )
      context.rules = 2;
   const pick = C.MLRMarksStar( marks.map( q => ( { x: q[0], y: q[1], ring: q[2] || 0 } ) ), pool,
                                { clicked: -1, selected: -1, context } );
   return (pick.star !== null) ? [ pick.star.x, pick.star.y ] : null;
}

/*
 * One entry applied alone (Fit pattern): { L, src, report, seconds, fits,
 * dropped, plain, sky } with every MLRFitLattice() call timed. forceSky:
 * every fit of the entry with the sky under each reflection (row 7).
 */
function Marked( m, name, e, forceSky, extraOptions )
{
   const marks = e.marks.map( q => [ q[0], q[1], q[2] || 0 ] );
   const entry = { marks, star: (e.star !== undefined) ? e.star : DialogStar( m, marks, e.rules ), starBy: "auto", fit: null };
   if ( e.rules === 2 )
      entry.rules = 2;
   if ( e.middle !== undefined )
      entry.middle = e.middle.slice();
   const fit0 = C.MLRFitLattice;
   const opts0 = C.MLRLocateFitOptions;
   const fits = [];
   C.MLRFitLattice = function( work, o )
   {
      const t = process.hrtime.bigint();
      const r = fit0.apply( this, arguments );
      fits.push( { seconds: Number( process.hrtime.bigint() - t )/1e9, discSky: (o || {}).discSky === true,
                   held: (o || {}).maxEvaluations === 0 } );
      return r;
   };
   if ( forceSky )
      C.MLRLocateFitOptions = ( context, extra ) => opts0( context, Object.assign( {}, extra || {}, { discSky: true } ) );
   // the marks alone (2027-01-01): since D339 the detection finds the SII
   // pattern by itself, its star 8.6 px from the marks' (no match), so that
   // the marks would be fitted on maps with the pattern already out
   const found = C.MLRPipelineKeepBase( m.result ).sources.map( q => [ q.x, q.y ] );
   let r;
   const t = process.hrtime.bigint();
   try
   {
      r = C.MLRPipelineApplyMarked( m.s.channels, m.s.width, m.s.height, m.result,
                                    C.MLRNewAdjust( Object.assign( { marked: [ entry ] }, (found.length > 0) ? { deleted: found } : {} ) ),
                                    Object.assign( {}, m.options, extraOptions || {} ) );
   }
   finally
   {
      C.MLRFitLattice = fit0;
      C.MLRLocateFitOptions = opts0;
   }
   const seconds = Number( process.hrtime.bigint() - t )/1e9;
   const src = m.result.sources.find( q => q.marked === true ) || null;
   const L = (src !== null) ? src.lattices[0] : null;
   const plain = fits.filter( q => !q.discSky && !q.held );
   const sky = fits.filter( q => q.discSky && !q.held );
   // the star the entry names (the source's estimate may sit elsewhere)
   const star = (entry.star !== null) ? { x: entry.star[0], y: entry.star[1] } : ((src !== null) ? { x: src.x, y: src.y } : null);
   const out = { name, entry, L, src, star, seconds, fits, dropped: r.dropped, adjust: r.adjust,
                 plain: (plain.length > 0) ? plain[0].seconds : NaN, sky: (sky.length > 0) ? sky[0].seconds : NaN };
   report.times.push( { name, seconds, fits } );
   Log( name + ": " + Text( out ) );
   return out;
}

function Text( x )
{
   if ( x.L === null )
      return "no lattice (" + x.dropped.join( "; " ) + "); " + F( x.seconds, 1 ) + " s";
   const L = x.L;
   const R = L.markedReport;
   return "K " + F( L.K, 1 ) + ", s " + F( L.s, 4 ) + ", disc " + F( L.discRadius, 1 ) + ", centre (" + F( L.patternCentre.x, 1 ) + ", " +
          F( L.patternCentre.y, 1 ) + "), star (" + F( x.star.x, 1 ) + ", " + F( x.star.y, 1 ) + "); centre from " + R.centreFrom +
          ((R.centreFactor !== undefined) ? " x" + F( R.centreFactor, 3 ) : "") + ", kept " + R.kept + ", " + F( R.moved.maxPx, 0 ) +
          " px / " + F( R.moved.maxRadii, 3 ) + " R from the marks, dK " + F( 100*R.moved.dK, 2 ) + " %, sumZ " + F( L.sumZ, 1 ) +
          ", ratio " + F( R.ratio ) + ", weak " + R.weak + ", second " + JSON.stringify( R.second || null ) + ", discSky " +
          (L.discSky === true) + "; " + F( x.seconds, 1 ) + " s (fits " + x.fits.map( q => F( q.seconds, 1 ) + (q.discSky ? " sky" : "") +
          (q.held ? " held" : "") ).join( ", " ) + ")";
}

const Second = x => x.L !== null && x.L.markedReport.second !== null && x.L.markedReport.second !== undefined;
const Stood = x => Second( x ) && x.L.markedReport.second.stood === true;
const Near = ( x, R ) => x.L !== null && x.L.markedReport.moved.maxRadii <= (R || 0.15);
const Dk = ( L, K ) => L.K/K - 1;
const Dc = ( L, p ) => Math.hypot( L.patternCentre.x - p.x, L.patternCentre.y - p.y );
const Same = ( a, b ) => a.L !== null && b.L !== null && Object.is( a.L.K, b.L.K ) && Object.is( a.L.s, b.L.s ) &&
                         JSON.stringify( a.L.patternCentre ) === JSON.stringify( b.L.patternCentre ) && Object.is( a.L.sumZ, b.L.sumZ );

// the time row: every entry with both fits
function TimeRows()
{
   for ( const t of report.times )
   {
      const plain = t.fits.filter( q => !q.discSky && !q.held );
      const sky = t.fits.filter( q => q.discSky && !q.held );
      if ( plain.length > 0 && sky.length > 0 )
      {
         const ratio = sky[0].seconds/plain[0].seconds;
         Row( "Time", t.name, ratio <= 3, "the fit with the sky under each reflection " + F( sky[0].seconds, 1 ) + " s against " +
              F( plain[0].seconds, 1 ) + " s: " + F( ratio, 2 ) + " times" );
      }
   }
   Log( "sky counters " + JSON.stringify( C.MLRDiscSkyCounters() ) );
}

// ----------------------------------------------------------------------------
// The rows
// ----------------------------------------------------------------------------

let siiFit = null;
const SII_TWO = [ [ 3067, 2506, 0 ], [ 1349, 788, 0 ] ];
const SII_ONE = [ [ 3067, 2506, 0 ] ];

if ( ROWS.indexOf( "sii" ) >= 0 || ROWS.indexOf( "skies" ) >= 0 || ROWS.indexOf( "oiii" ) >= 0 || ROWS.indexOf( "haMiddle" ) >= 0 )
{
   const m = Master( "SII" );
   const a1 = Marked( m, "SII two marks, rules 1", { marks: SII_TWO } );
   const a2 = Marked( m, "SII two marks, rules 2", { marks: SII_TWO, rules: 2 } );
   const b1 = Marked( m, "SII one mark and the star, rules 1", { marks: SII_ONE } );
   const b2 = Marked( m, "SII one mark and the star, rules 2", { marks: SII_ONE, rules: 2 } );
   siiFit = a2;
   if ( ROWS.indexOf( "sii" ) >= 0 )
   {
      // M11j (design 7.30, D154): under rules 2 the vane rule for few
      // reflections finds SII's shadows (43.4 and 133.2 degrees), which move
      // K by about 0.12 %: M11h's statements hold with markedVaneFew false;
      // the default is held to score-m11j.js's row 1 (K within 0.2 % of the
      // fit without shadows)
      const a2f = Marked( m, "SII two marks, rules 2, markedVaneFew false", { marks: SII_TWO, rules: 2 }, false, { markedVaneFew: false } );
      const b2f = Marked( m, "SII one mark and the star, rules 2, markedVaneFew false", { marks: SII_ONE, rules: 2 }, false,
                          { markedVaneFew: false } );
      for ( const [ x, y, z ] of [ [ a1, a2f, a2 ], [ b1, b2f, b2 ] ] )
      {
         Row( "SII, marked", "SII", Same( x, y ) && Math.abs( Dk( y.L, SII.K ) ) < 0.001 && Dc( y.L, SII.centre ) < 2 &&
              !y.L.markedReport.weak && !Second( y ),
              x.name.replace( ", rules 1", "" ) + ": rules 1 and 2 (markedVaneFew false) " + (Same( x, y ) ? "equal" : "DIFFER") +
              "; K " + F( 100*Dk( y.L, SII.K ), 3 ) + " %, centre " + F( Dc( y.L, SII.centre ), 1 ) + " px, ratio " +
              F( y.L.markedReport.ratio, 0 ) + ", weak " + y.L.markedReport.weak + ", second fit " + Second( y ) );
         const vanes = z.L !== null && z.L.vanes !== null && z.L.vanes !== undefined && z.L.vanes.mode !== "mask";
         Row( "SII, marked", "SII", z.L !== null && y.L !== null && Math.abs( z.L.K/y.L.K - 1 ) < 0.002 && Dc( z.L, SII.centre ) < 2 &&
              !z.L.markedReport.weak && !Second( z ),
              x.name.replace( ", rules 1", "" ) + ", rules 2 at the defaults (M11j): vanes " +
              (vanes ? z.L.vanes.anglesDeg.map( a => F( a, 1 ) ).join( "/" ) : "none") + "; K " + F( 100*(z.L.K/y.L.K - 1), 3 ) +
              " % against the switch off, centre " + F( Dc( z.L, SII.centre ), 1 ) + " px, weak " + z.L.markedReport.weak +
              ", second fit " + Second( z ) );
      }
   }
   if ( ROWS.indexOf( "skies" ) >= 0 )
   {
      // 7. the removal under both skies
      const sky = Marked( m, "SII two marks, rules 2, every fit with the sky under each reflection", { marks: SII_TWO, rules: 2 }, true );
      const today = Residual( m, a2 );
      const plane = Residual( m, sky );
      Row( "The removal, both skies", "SII", plane.mean <= 1.1*today.mean,
           "residual per disc " + F( today.mean, 2 ) + " (today's sky, disc " + F( a2.L.discRadius, 1 ) + ") against " +
           F( plane.mean, 2 ) + " (a plane under each, disc " + F( sky.L.discRadius, 1 ) + "), over " + today.n + " and " + plane.n +
           " discs, in noise units" );
   }
}

/*
 * The residual of the removal per disc of a marked fit: |median inside 0.8
 * R - median of the ring 1.1 to 1.3 R| over the ring's noise (MAD), every
 * order up to 3 wholly in the frame; { mean, n }.
 */
function Residual( m, x )
{
   const W = m.s.width;
   const H = m.s.height;
   const r = m.result;
   const plan = C.MLRPipelineRemovalPlan( r.sources, r.lattices, W, H, m.s.channels.length, Object.assign( {}, m.options, { adjust: x.adjust } ) );
   const corrected = C.MLRApplyRemoval( m.s.channels, W, H, plan, { skyModels: r.located.skyModels } ).channels[0];
   const L = x.L;
   const g = C.MLRLatticeGeometry( L );
   const st = C.MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
   const R = L.discRadius;
   const Median = a =>
   {
      const b = Float64Array.from( a ).sort();
      return (b.length > 0) ? b[b.length >> 1] : NaN;
   };
   const values = [];
   for ( let mm = -3; mm <= 3; ++mm )
      for ( let nn = -3; nn <= 3; ++nn )
      {
         if ( mm === 0 && nn === 0 )
            continue;
         const p = C.MLROrderPosition( mm, nn, g, st.a0, st.b0 );
         const cx = L.star.x + p.x;
         const cy = L.star.y + p.y;
         if ( cx - 1.3*R < 0 || cy - 1.3*R < 0 || cx + 1.3*R >= W || cy + 1.3*R >= H )
            continue;
         const inside = [];
         const ring = [];
         const step = Math.max( 1, Math.round( R/60 ) );
         for ( let y = Math.round( cy - 1.3*R ); y <= cy + 1.3*R; y += step )
            for ( let xx = Math.round( cx - 1.3*R ); xx <= cx + 1.3*R; xx += step )
            {
               const d = Math.hypot( xx - cx, y - cy )/R;
               const v = corrected[y*W + xx];
               if ( d < 0.8 )
                  inside.push( v );
               else if ( d >= 1.1 && d <= 1.3 )
                  ring.push( v );
            }
         const mr = Median( ring );
         const noise = 1.4826*Median( ring.map( v => Math.abs( v - mr ) ) );
         if ( noise > 0 )
            values.push( Math.abs( Median( inside ) - mr )/noise );
      }
   return { mean: values.reduce( ( a, b ) => a + b, 0 )/Math.max( 1, values.length ), n: values.length };
}

if ( ROWS.indexOf( "oiii" ) >= 0 || ROWS.indexOf( "oiiiOne" ) >= 0 || ROWS.indexOf( "pictures" ) >= 0 )
{
   const m = Master( "OIII" );
   const side = [ [ 2628, 2500, 0 ], [ 3920, 2500, 0 ] ];
   if ( ROWS.indexOf( "oiii" ) >= 0 || ROWS.indexOf( "pictures" ) >= 0 )
   {
      const x1 = Marked( m, "OIII two marks on one side, rules 1", { marks: side } );
      const x2 = Marked( m, "OIII two marks on one side, rules 2", { marks: side, rules: 2 } );
      // the star plus SII's fitted offset, scaled to this K
      let expect = null;
      if ( siiFit !== null && siiFit.L !== null && x2.L !== null )
      {
         const f = x2.L.K/siiFit.L.K;
         expect = { x: x2.star.x + f*(siiFit.L.patternCentre.x - siiFit.star.x), y: x2.star.y + f*(siiFit.L.patternCentre.y - siiFit.star.y) };
      }
      Row( "OIII, two marks on one side", "OIII", x1.L !== null && x1.L.markedReport.centreFrom === "pair", "rules 1: " +
           ((x1.L !== null) ? "centre from " + x1.L.markedReport.centreFrom + ", K " + F( x1.L.K, 1 ) + ", kept " + x1.L.markedReport.kept : "no lattice") );
      const ok = x2.L !== null && JSON.stringify( x2.L.markedReport.marks ) === "[[1,0],[2,0]]" && x2.L.markedReport.centreFrom === "ghost" &&
                 Stood( x2 ) && Near( x2 ) && Math.abs( Dk( x2.L, REF_K ) ) < 0.02 && !x2.L.markedReport.weak &&
                 (expect === null || Dc( x2.L, expect ) < 15);
      Row( "OIII, two marks on one side", "OIII", ok, "rules 2: " + ((x2.L !== null) ? "labels " + JSON.stringify( x2.L.markedReport.marks ) +
           ", centre from " + x2.L.markedReport.centreFrom + " x" + F( x2.L.markedReport.centreFactor, 3 ) + ", start centre " +
           JSON.stringify( x2.L.markedReport.start.centre ) + "; first fit " +
           (Second( x2 ) ? F( x2.L.markedReport.second.first.maxPx, 0 ) + " px" : "kept") + "; " + F( x2.L.markedReport.moved.maxPx, 0 ) +
           " px from the marks; K " + F( 100*Dk( x2.L, REF_K ), 2 ) + " %; centre " +
           ((expect !== null) ? F( Dc( x2.L, expect ), 1 ) + " px from (" + F( expect.x, 1 ) + ", " + F( expect.y, 1 ) + ")" : "-") +
           "; ratio " + F( x2.L.markedReport.ratio ) : "no lattice") );
      Picture( m, x2, "oiii" );
   }
   if ( ROWS.indexOf( "oiiiOne" ) >= 0 )
      for ( const c of [ { name: "(2628, 2500)", marks: [ [ 2628, 2500, 0 ] ], tol: 0.02 },
                         { name: "(3920, 2500) ring 2", marks: [ [ 3920, 2500, 2 ] ], tol: 0.02 },
                         { name: "(2628, 2500) clicked 25 px off", marks: [ [ 2648, 2515, 0 ] ], tol: 0.04 },
                         { name: "(3920, 2500) ring 2 clicked 25 px off", marks: [ [ 3900, 2485, 2 ] ], tol: 0.04 } ] )
      {
         const x = Marked( m, "OIII one mark " + c.name, { marks: c.marks, rules: 2 } );
         Row( "OIII, one mark", "OIII", x.L !== null && Math.abs( Dk( x.L, REF_K ) ) < c.tol && Near( x ),
              c.name + ": " + ((x.L !== null) ? "K " + F( 100*Dk( x.L, REF_K ), 2 ) + " %, " + F( x.L.markedReport.moved.maxPx, 0 ) +
                                                " px from the mark" : "no lattice") );
      }
}

if ( ROWS.indexOf( "ha" ) >= 0 || ROWS.indexOf( "haMiddle" ) >= 0 || ROWS.indexOf( "pictures" ) >= 0 )
{
   const m = Master( "Ha" );
   const one = [ [ 3036, 2492, 0 ] ];
   if ( ROWS.indexOf( "ha" ) >= 0 || ROWS.indexOf( "pictures" ) >= 0 )
   {
      const x = Marked( m, "H-alpha one mark and the star, rules 2", { marks: one, rules: 2 } );
      const ok = x.L !== null && x.L.markedReport.centreFrom !== "ghost" && Stood( x ) && Near( x ) && x.L.markedReport.weak &&
                 Math.abs( x.L.discRadius/HA_DISC - 1 ) < 0.03;
      Row( "H-alpha, one mark", "Ha", ok, (x.L !== null) ? "centre from " + x.L.markedReport.centreFrom + "; first fit " +
           (Second( x ) ? F( x.L.markedReport.second.first.maxPx, 0 ) + " px" : "kept") + ", the second " +
           F( x.L.markedReport.moved.maxPx, 0 ) + " px, weak " + x.L.markedReport.weak + " (sumZ " + F( x.L.sumZ, 1 ) + "); K " +
           F( x.L.K, 1 ) + " (" + F( 100*Dk( x.L, REF_K ), 2 ) + " %); disc " + F( x.L.discRadius, 1 ) : "no lattice" );
      Picture( m, x, "ha" );
   }
   if ( ROWS.indexOf( "haMiddle" ) >= 0 )
   {
      const mid = [ 1349, 2492 ];
      const x = Marked( m, "H-alpha one mark and the middle, rules 2", { marks: one, rules: 2, middle: mid } );
      Row( "H-alpha, the middle given", "Ha", x.L !== null && Math.abs( Dk( x.L, REF_K ) ) < 0.015 &&
           Dc( x.L, { x: mid[0], y: mid[1] } ) < 5, (x.L !== null) ? "K " + F( 100*Dk( x.L, REF_K ), 2 ) + " %, centre " +
           F( Dc( x.L, { x: mid[0], y: mid[1] } ), 1 ) + " px from the mark" : "no lattice" );
      // the saved route: SII's fitted offset as another filter's saved one
      if ( siiFit !== null && siiFit.L !== null )
      {
         const saved = { x: siiFit.L.patternCentre.x - siiFit.star.x, y: siiFit.L.patternCentre.y - siiFit.star.y, K: siiFit.L.K };
         // a marked fit reads the saved offset from the detection's context,
         // where the plan puts it (MLRPlanRun()); given to the marked fit's
         // options it was never seen (2026-12-03: the row's first run). The
         // marked fits' cache, kept per detection, does not hold the offset:
         // a fresh one for this fit, which would else be the first row's
         const lc = m.result.located.context;
         const keep = [ lc.patternOffsetAny, m.result.markedCache ];
         lc.patternOffsetAny = saved;
         m.result.markedCache = {};
         let y;
         try
         {
            y = Marked( m, "H-alpha one mark, SII's offset saved", { marks: one, rules: 2 } );
         }
         finally
         {
            lc.patternOffsetAny = keep[0];
            m.result.markedCache = keep[1];
         }
         Row( "H-alpha, the saved route", "Ha", y.L !== null && y.L.markedReport.centreFrom === "saved" &&
              Math.abs( Dk( y.L, REF_K ) ) < 0.03 && Dc( y.L, { x: mid[0], y: mid[1] } ) < 20,
              (y.L !== null) ? "centre from " + y.L.markedReport.centreFrom + ", K " + F( 100*Dk( y.L, REF_K ), 2 ) + " %, centre " +
              F( Dc( y.L, { x: mid[0], y: mid[1] } ), 1 ) + " px from (1349, 2492)" : "no lattice" );
      }
   }
}

if ( ROWS.indexOf( "blue" ) >= 0 || ROWS.indexOf( "pictures" ) >= 0 )
{
   const m = Master( "Blue" );
   const one = [ [ 3260, 2490, 2 ] ];
   const x1 = Marked( m, "Blue one mark ring 2, rules 1", { marks: one } );
   const x2 = Marked( m, "Blue one mark ring 2, rules 2", { marks: one, rules: 2 } );
   Row( "Blue, one mark", "Blue", x1.L === null, "rules 1: " + ((x1.L === null) ? "no fit (" + x1.dropped.join( "; " ) + ")" : "a fit") );
   const ok = x2.L !== null && x2.L.markedReport.oneRing === true && Stood( x2 ) && Near( x2 ) && x2.L.markedReport.weak &&
              Math.abs( x2.L.markedReport.moved.dK ) < 0.01;
   Row( "Blue, one mark", "Blue", ok, "rules 2: " + ((x2.L !== null) ? "one ring " + x2.L.markedReport.oneRing + ", " +
        x2.L.markedReport.start.starts + " starts; " + F( x2.L.markedReport.moved.maxPx, 0 ) + " px from the mark, weak " +
        x2.L.markedReport.weak + "; s " + F( x2.L.s, 4 ) + ", K " + F( x2.L.K, 1 ) + ", dK against the chosen start " +
        F( 100*x2.L.markedReport.moved.dK, 2 ) + " %" : "no lattice") );
   Picture( m, x2, "blue" );
}

TimeRows();

/*
 * Before and after a marked fit, binned 4 times, with the fitted outline
 * (orange), the marks (white) and the middle (cyan) when given.
 */
function Picture( m, x, tag )
{
   if ( ROWS.indexOf( "pictures" ) < 0 || x.L === null )
      return;
   const W = m.s.width;
   const H = m.s.height;
   const b = 4;
   const bw = Math.floor( W/b );
   const bh = Math.floor( H/b );
   const r = m.result;
   const plan = C.MLRPipelineRemovalPlan( r.sources, r.lattices, W, H, m.s.channels.length, Object.assign( {}, m.options, { adjust: x.adjust } ) );
   const corrected = C.MLRApplyRemoval( m.s.channels, W, H, plan, { skyModels: r.located.skyModels } ).channels[0];
   const before = R31.Bin( m.s.channels[0], W, H, b, "mean" ).data;
   const after = R31.Bin( corrected, W, H, b, "mean" ).data;
   const lo = R31.Percentile( before, 0.05, 7 );
   const hi = R31.Percentile( before, 0.995, 7 );
   const Put = ( px, X, Y, c ) =>
   {
      const xx = Math.round( X/b );
      const yy = Math.round( Y/b );
      if ( xx >= 0 && xx < bw && yy >= 0 && yy < bh )
      {
         px[3*(yy*bw + xx)] = c[0];
         px[3*(yy*bw + xx) + 1] = c[1];
         px[3*(yy*bw + xx) + 2] = c[2];
      }
   };
   const Draw = data =>
   {
      const px = Buffer.alloc( 3*bw*bh );
      for ( let i = 0; i < bw*bh; ++i )
      {
         let v = (data[i] - lo)/(hi - lo);
         v = Math.max( 0, Math.min( 1, Math.asinh( 50*((v === v) ? v : 0) )/Math.asinh( 50 ) ) );
         px[3*i] = px[3*i + 1] = px[3*i + 2] = Math.round( 255*v );
      }
      for ( const rim of C.MLRLatticeOutline( x.L, W, H ).rims )
         for ( let k = 0; k + 1 < rim.points.length; k += 2 )
            Put( px, rim.points[k], rim.points[k + 1], [ 255, 160, 0 ] );
      for ( const q of x.entry.marks )
         for ( let d = -40; d <= 40; ++d )
         {
            Put( px, q[0] + d, q[1], [ 255, 255, 255 ] );
            Put( px, q[0], q[1] + d, [ 255, 255, 255 ] );
         }
      if ( x.entry.middle !== undefined )
         for ( let k = 0; k < 64; ++k )
            Put( px, x.entry.middle[0] + 40*Math.cos( k*Math.PI/32 ), x.entry.middle[1] + 40*Math.sin( k*Math.PI/32 ), [ 0, 220, 255 ] );
      return px;
   };
   PNG.WritePNG( path.join( M11H, tag + "-before.png" ), bw, bh, 3, Draw( before ) );
   PNG.WritePNG( path.join( M11H, tag + "-after.png" ), bw, bh, 3, Draw( after ) );
   Row( "Pictures for the owner", tag, null, "tests/local/output/m11h/" + tag + "-before.png, " + tag + "-after.png" );
}

Log( "done in " + ((Date.now() - T0)/60000).toFixed( 1 ) + " min; " + report.rows.filter( r => r.pass === false ).length + " failed" );

// ----------------------------------------------------------------------------
// EOF score-m11h.js - Released 2026-12-02
