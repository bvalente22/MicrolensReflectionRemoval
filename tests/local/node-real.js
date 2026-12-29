// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness, Node side (not shipped)
// ----------------------------------------------------------------------------
// node-real.js - Released 2026-11-29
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
 * The core pipeline on one private sample in Node (milestone M9): the same
 * plan as the PixInsight session (MLRPlanRun() on the file's keywords,
 * properties and history), the core functions on whole channels read with
 * tools/xisf-node.js. A development and timing tool next to the PixInsight
 * harness (run-real.js); the PixInsight run stays the reference result.
 *
 *    node tests/local/node-real.js <sample> [stage=ghost|pipeline|latency]
 *         [factor=<bF>] [file=<path>] [key=value ...]
 *
 * file=<path> (M11g) reads that XISF file instead of the sample's entry in
 * samples.json (a private master that has no entry); <sample> is then only
 * the name of the output folder. Paths are given on the command line and
 * never written to a tracked file.
 *
 * stage ghost     the ghost-edge stage of design 7.5 alone, about a given
 *                 star (star=x,y,rCore), tiers 0.12 and 0.30, crop maps
 * stage pipeline  MLRRunPipeline() (lattices, ghosts, removal), report JSON
 * stage latency   the timings of design 7.15 on the fitted result
 * stage marked    (M11h) the detection, then each marked entry of
 *                 entries=<json list> applied alone through
 *                 MLRPipelineApplyMarked(), as the dialog's Fit does: an
 *                 entry is { name, marks: [ [ x, y, ring ] ], rules,
 *                 middle, star, options }; without star, the dialog's
 *                 choice (MLRMarksStar() on the marking pool); options
 *                 are added to the pipeline's for that entry. Every
 *                 lattice fit is timed, with or without the sky under
 *                 each reflection; ref=<K> gives the reference K. M11j:
 *                 the vane shadows and the few rule's record of each
 *                 fit; vaneCheck=1 adds each reflection's vane amount
 *                 footprint (VaneFootprint()).
 *
 * Everything written is derived from private data and goes to
 * tests/local/output/<sample>-node/ (git-ignored).
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const PJSRNode = require( "../../tools/pjsr-node.js" );
const XISF = require( "../../tools/xisf-node.js" );

const ROOT = path.resolve( __dirname, "..", ".." );

function Args()
{
   const out = { sample: process.argv[2], stage: "pipeline" };
   for ( const a of process.argv.slice( 3 ) )
   {
      const m = /^([A-Za-z]+)=(.*)$/.exec( a );
      if ( m !== null )
         out[m[1]] = m[2];
   }
   return out;
}

function Load()
{
   return PJSRNode.Load( path.join( ROOT, "tests", "local", "node-entry.js" ) ).context;
}

function ReadSample( name, given )
{
   const config = (given !== undefined) ? {} :
                  JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "local", "samples.json" ), "utf8" ) ).samples[name];
   if ( config === undefined )
      throw new Error( "unknown sample " + name );
   const file = (given !== undefined) ? path.resolve( given ) : path.join( ROOT, config.file );
   const header = XISF.ReadXISFHeader( file );
   const image = header.images[0];
   const channels = [];
   for ( let c = 0; c < image.channels; ++c )
      channels.push( XISF.ReadXISFChannel( file, image, c ) );
   return { config, file, image, channels, width: image.width, height: image.height };
}

function Plan( C, s, args )
{
   const props = (s.image.properties || []).filter( p => typeof p.value === "string" || typeof p.value === "number" ||
                                                          typeof p.value === "boolean" );
   const history = [];
   for ( const p of props )
      if ( p.id === "PixInsight:ProcessingHistory" )
         for ( const id of C.MLRHistoryIdsFromXML( p.value ) )
            history.push( id );
   const planOptions = {};
   if ( s.config.train !== undefined )
      planOptions.trains = C.MLRSeedOpticalTrains().concat( [ C.MLRNewOpticalTrain( s.config.train ) ] );
   if ( s.config.pipeline !== undefined )
      planOptions.pipeline = JSON.parse( JSON.stringify( s.config.pipeline ) );
   if ( args.factor !== undefined )
      planOptions.factor = Number( args.factor );
   return C.MLRPlanRun( {
      width: s.width, height: s.height, channelCount: s.channels.length, colour: s.channels.length > 1,
      keywords: s.image.keywords.map( k => ( { name: k.name, value: k.value, comment: k.comment } ) ),
      properties: props.map( p => ( { id: p.id, value: p.value } ) ), history }, planOptions );
}

/*
 * M10: a heartbeat hook that records the gaps between calls (Node clock):
 * start(), beat( label ), report( log ). Installed in the core with
 * MLRSetHeartbeat(); withStack records the caller at both ends of a gap
 * over 0.25 s (slow; diagnosis only).
 */
function HeartbeatMeter( C, withStack )
{
   const { performance } = require( "node:perf_hooks" );
   const m = { calls: 0, t0: 0, last: 0, lastLabel: "start", lastStack: "", gaps: [], counts: {} };
   function Where()
   {
      return String( new Error().stack ).split( "\n" ).slice( 3, 7 ).map( l => l.trim().replace( /^at /, "" ) )
                                         .map( l => l.replace( /\(.*[\\/]/, "(" ) ).join( " < " );
   }
   m.beat = function( label )
   {
      const t = performance.now();
      const gap = (t - m.last)/1000;
      const l = (typeof label === "string" && label.length > 0) ? label : "(none)";
      const here = withStack ? Where() : "";
      m.counts[l] = (m.counts[l] || 0) + 1;
      ++m.calls;
      if ( gap > 0.25 )
         m.gaps.push( { gap, from: m.lastLabel, to: l, at: (t - m.t0)/1000, fromStack: m.lastStack, toStack: here } );
      m.last = t;
      m.lastLabel = l;
      m.lastStack = here;
   };
   m.start = function()
   {
      m.t0 = m.last = performance.now();
      C.MLRSetHeartbeat( m.beat );
   };
   m.report = function( log )
   {
      C.MLRSetHeartbeat( null );
      const seconds = (performance.now() - m.t0)/1000;
      m.beat( "end" );
      m.gaps.sort( ( a, b ) => b.gap - a.gap );
      log( "heartbeat: " + m.calls + " calls in " + seconds.toFixed( 1 ) + " s (" + (m.calls/seconds).toFixed( 0 ) +
           " a second); longest gap " + ((m.gaps.length > 0) ? m.gaps[0].gap.toFixed( 2 ) : "<0.25") + " s; " +
           m.gaps.length + " gaps over 0.25 s, " + m.gaps.filter( g => g.gap > 1 ).length + " over 1 s" );
      for ( const g of m.gaps.slice( 0, 15 ) )
         log( "   " + g.gap.toFixed( 2 ) + " s at " + g.at.toFixed( 1 ) + " s: " + g.from + " -> " + g.to +
              (withStack ? "\n        from " + g.fromStack + "\n        to   " + g.toStack : "") );
      log( "   calls by label: " + Object.keys( m.counts ).sort( ( a, b ) => m.counts[b] - m.counts[a] )
                                         .map( k => k + " " + m.counts[k] ).join( ", " ) );
   };
   return m;
}

function Main()
{
   const args = Args();
   const C = Load();
   const T0 = Date.now();
   const s = ReadSample( args.sample, args.file );
   const outDir = path.join( ROOT, "tests", "local", "output", args.sample + "-node" + (args.tag ? "-" + args.tag : "") );
   fs.mkdirSync( outDir, { recursive: true } );
   const plan = Plan( C, s, args );
   const log = t => console.log( "[" + ((Date.now() - T0)/1000).toFixed( 1 ) + " s] " + t );
   log( args.sample + ": " + s.width + "x" + s.height + "x" + s.channels.length + ", plan ready " + plan.ready );
   if ( args.stage === "ghost" )
   {
      const st = args.star.split( "," ).map( Number );
      const maps = C.MLRBuildMaps( s.channels, s.width, s.height, plan.pipeline.factor );
      const sky = C.MLRLocateSkyModels( maps );
      const levels = C.MLRSaturationLevels( s.channels );
      for ( const tiers of [ [ 0.12 ], [ 0.30 ] ] )
      {
         const t = Date.now();
         const r = C.MLRMeasureSourceGhost( s.channels, s.width, s.height, { x: st[0], y: st[1], rCore: st[2] }, {
            focalRatio: plan.pipeline.focalRatio, obstruction: plan.pipeline.obstruction, sImgUm: plan.pipeline.sImgUm,
            skyModels: sky, levels, offsetTiers: tiers } );
         log( "tier " + tiers[0] + ": factor " + r.search.factor + ", crop " + JSON.stringify( r.crop ) + ", " +
              ((Date.now() - t)/1000).toFixed( 1 ) + " s" );
         const es = r.search.edgeSearch;
         for ( const c of es.candidates )
            log( "   candidate R " + (c.R*r.search.factor).toFixed( 1 ) + " z " + c.z.toFixed( 1 ) + " circularity " +
                 c.circularity.toFixed( 2 ) );
         for ( const c of es.rejected )
            log( "   rejected R " + (c.R*r.search.factor).toFixed( 1 ) + " z " + c.z.toFixed( 1 ) + " circularity " +
                 c.circularity.toFixed( 2 ) + " used " + (c.fit ? c.fit.used : "-") );
         const zc = [];
         for ( let k = 0; k < es.radii.length; ++k )
            if ( es.radii[k]*r.search.factor > 240 && es.radii[k]*r.search.factor < 520 )
               zc.push( (es.radii[k]*r.search.factor).toFixed( 0 ) + ":" +
                        ((es.zCurve[k] === es.zCurve[k]) ? es.zCurve[k].toFixed( 1 ) : "-") );
         log( "   zCurve " + zc.join( " " ) );
         for ( const e of r.edges )
            log( "   R0 " + e.R0.toFixed( 1 ) + " centre - star (" + e.dx.toFixed( 1 ) + ", " + e.dy.toFixed( 1 ) + ") z " +
                 e.z.toFixed( 1 ) + " isGhost " + e.isGhost + " per channel R " +
                 e.perChannel.map( p => (p.R0 === p.R0 ? p.R0.toFixed( 1 ) : "-") + (p.counted ? "*" : "") + " z " +
                                        (p.z === p.z ? p.z.toFixed( 1 ) : "-") + " w " + p.edgeWidth.toFixed( 1 ) ).join( ", " ) );
      }
      return;
   }
   if ( args.stage === "pipeline" || args.stage === "latency" || args.stage === "marked" )
   {
      const t = Date.now();
      const maps = C.MLRBuildMaps( s.channels, s.width, s.height, plan.pipeline.factor );
      log( "maps " + ((Date.now() - t)/1000).toFixed( 1 ) + " s" );
      const extra = {};
      for ( const k of Object.keys( args ) )
         if ( [ "sample", "stage", "factor", "tag", "heartbeat", "file", "entries", "ref", "vaneCheck" ].indexOf( k ) < 0 )
            extra[k] = JSON.parse( args[k] );
      // heartbeat=1 or heartbeat=stack (M10): how long the core goes between
      // two heartbeats (a stage report counts as one, as in the dialog); with
      // "stack", where each long gap started and ended
      const meter = (args.heartbeat !== undefined) ? HeartbeatMeter( C, args.heartbeat === "stack" ) : null;
      const options = Object.assign( {}, plan.pipeline, extra, {
         maps, outputs: { corrected: false, mask: null, grid: false },
         progress: ( stage, done, total ) =>
         {
            log( "   " + stage + " " + done + "/" + total );
            if ( meter !== null )
               meter.beat( "stage:" + stage );
         } } );
      const t1 = Date.now();
      if ( meter !== null )
         meter.start();
      const result = C.MLRRunPipeline( s.channels, s.width, s.height, options );
      log( "pipeline " + ((Date.now() - t1)/1000).toFixed( 1 ) + " s" );
      if ( meter !== null )
         meter.report( log );
      const report = { sample: args.sample, timings: { pipeline: (Date.now() - t1)/1000 }, report: result.report,
                       warnings: result.warnings, candidates: result.located ? result.located.candidates : [],
                       ghost: result.ghostReport || null };
      fs.writeFileSync( path.join( outDir, "report.json" ), JSON.stringify( report, null, 1 ) );
      log( JSON.stringify( result.report, null, 1 ).slice( 0, 6000 ) );
      // M11g: what the detection tried first, the retry, the lattices kept
      if ( result.located !== null && result.located !== undefined )
      {
         const fits = result.located.candidates.filter( c => c.kind === "star" || c.kind === "retry" );
         log( "focal ratio " + options.focalRatio + "; star fits: " + fits.map( c => c.kind + " (" + c.x.toFixed( 1 ) + ", " +
              c.y.toFixed( 1 ) + ") z " + Number( c.z ).toFixed( 2 ) + (c.flatTopStar ? " flat top" : "") +
              (c.accepted ? " accepted" : "") ).join( "; " ) );
         const det = result.located.detection;
         if ( det !== undefined && det.brightest !== undefined && det.brightest !== null )
            log( "brightest (" + det.brightest.x + ", " + det.brightest.y + ") flux " + det.brightest.flux.toFixed( 1 ) );
         if ( result.retry !== undefined )
            log( "retry: " + JSON.stringify( result.retry ) );
         for ( const L of result.lattices )
            log( "lattice " + L.id + ": K " + L.K.toFixed( 1 ) + ", disc " + L.discRadius.toFixed( 1 ) + ", centre (" +
                 L.patternCentre.x.toFixed( 1 ) + ", " + L.patternCentre.y.toFixed( 1 ) + "), z " + L.z.toFixed( 2 ) +
                 ", score/null " + (L.score/L.nullScore).toFixed( 1 ) + ", sumZ " + L.sumZ.toFixed( 1 ) +
                 (L.exclusion !== undefined ? ", area " + L.exclusion : "") +
                 (L.notMeasured !== undefined ? ", not measured " + JSON.stringify( L.notMeasured ) : "") +
                 (L.discSizeAssumed !== undefined ? ", disc size assumed " + L.discSizeAssumed : "") );
      }
      if ( args.stage === "marked" )
         Marked( C, s, plan, options, result, args, outDir, log );
      if ( args.stage === "latency" )
      {
         const { performance } = require( "node:perf_hooks" );
         const lat = C.MLRMeasureLatency( s.channels, s.width, s.height, result, { log, clock: () => performance.now()/1000 } );
         fs.writeFileSync( path.join( outDir, "latency.json" ), JSON.stringify( lat, null, 1 ) );
         log( JSON.stringify( lat, null, 1 ) );
      }
   }
}

/*
 * M11h (design 9.3 (o)): each marked entry applied alone to the detection's
 * result (MLRPipelineApplyMarked(), the plan's options as the session's
 * applyMarked()), every MLRFitLattice() call timed.
 */
function Marked( C, s, plan, options, result, args, outDir, log )
{
   const entries = JSON.parse( args.entries );
   const ref = (args.ref !== undefined) ? Number( args.ref ) : NaN;
   const F = ( x, d ) => (typeof x === "number" && x === x) ? x.toFixed( (d === undefined) ? 2 : d ) : "-";
   // the dialog's pool (MLRMarkingPool()) and context (MLRMarkingContext())
   const pool = [];
   for ( const q of result.sources )
      pool.push( { x: q.x, y: q.y, id: q.id, kind: "source", estimated: q.estimated === true,
                   brightness: (q.lattices.length > 0) ? (q.lattices[0].sumZ || 0) : 0 } );
   for ( const c of (result.located.candidates || []) )
   {
      if ( [ "star", "spikes", "residue" ].indexOf( c.kind ) < 0 && c.kind !== undefined )
         continue;
      if ( !(c.x === c.x) || pool.some( p => Math.hypot( p.x - c.x, p.y - c.y ) <= 8 ) )
         continue;
      pool.push( { x: c.x, y: c.y, id: null, kind: c.kind || "star", estimated: false, brightness: c.flux || 0 } );
   }
   const lc = result.located.context;
   const fo = lc.fitOptions || {};
   const context = { star: null, s: (lc.s > 0) ? lc.s : 0, pitchUm: lc.pitchUm, sRange: fo.sRange || null,
                     focalRatio: lc.focalRatio, obstruction: lc.obstruction, obstructionUnknown: lc.obstructionUnknown,
                     width: lc.width, height: lc.height, sensorCentre: lc.sensorCentre, tiltBound: lc.tiltBound };
   log( "pool: " + pool.slice( 0, 6 ).map( p => p.kind + " (" + F( p.x, 1 ) + ", " + F( p.y, 1 ) + ") " + F( p.brightness, 1 ) )
                                  .join( "; " ) );
   // every lattice fit timed
   const fit0 = C.MLRFitLattice;
   let fits = [];
   C.MLRFitLattice = function( work, o )
   {
      const t = process.hrtime.bigint();
      const r = fit0.apply( this, arguments );
      fits.push( { seconds: Number( process.hrtime.bigint() - t )/1e9, discSky: (o || {}).discSky === true,
                   held: (o || {}).maxEvaluations === 0 } );
      return r;
   };
   const out = [];
   try
   {
      for ( const e of entries )
      {
         const marks = e.marks.map( m => ( { x: m[0], y: m[1], ring: m[2] || 0 } ) );
         let star = (e.star !== undefined) ? e.star : null;
         let starBy = "click";
         if ( star === null )
         {
            const pick = C.MLRMarksStar( marks, pool, { clicked: -1, selected: -1,
                                                        context: Object.assign( {}, context, (e.rules === 2) ? { rules: 2 } : {} ) } );
            star = (pick.star !== null) ? [ pick.star.x, pick.star.y ] : null;
            starBy = "auto";
         }
         const entry = { marks: e.marks.map( m => [ m[0], m[1], m[2] || 0 ] ), star, starBy, fit: null };
         if ( e.rules === 2 )
            entry.rules = 2;
         if ( e.middle !== undefined && e.middle !== null )
            entry.middle = e.middle.slice();
         fits = [];
         const t = process.hrtime.bigint();
         const r = C.MLRPipelineApplyMarked( s.channels, s.width, s.height, result, C.MLRNewAdjust( { marked: [ entry ] } ),
                                             Object.assign( {}, options, e.options || {} ) );
         const seconds = Number( process.hrtime.bigint() - t )/1e9;
         const src = result.sources.find( q => q.marked === true ) || null;
         const L = (src !== null) ? src.lattices[0] : null;
         const row = { name: e.name, entry, seconds, fits: fits.slice(), dropped: r.dropped, info: r.entries[0] };
         if ( L !== null )
         {
            const R = L.markedReport;
            row.lattice = { K: L.K, s: L.s, discRadius: L.discRadius, centre: [ L.patternCentre.x, L.patternCentre.y ],
                            star: [ src.x, src.y ], sumZ: L.sumZ, z: L.z, discSky: L.discSky === true };
            row.report = R;
         }
         out.push( row );
         fs.writeFileSync( path.join( outDir, "marked.json" ), JSON.stringify( out, null, 1 ) );
         const plain = fits.filter( q => !q.discSky && !q.held );
         const sky = fits.filter( q => q.discSky && !q.held );
         log( e.name + ": " + ((L === null) ? "no lattice; " + r.dropped.join( "; " ) :
              "K " + F( L.K, 1 ) + ((ref > 0) ? " (" + F( 100*(L.K/ref - 1), 2 ) + " %)" : "") + ", s " + F( L.s, 4 ) +
              ", disc " + F( L.discRadius, 1 ) + ", centre (" + F( L.patternCentre.x, 1 ) + ", " + F( L.patternCentre.y, 1 ) +
              "), star (" + F( src.x, 1 ) + ", " + F( src.y, 1 ) + ") " + starBy + ", sumZ " + F( L.sumZ, 1 ) + ", ratio " +
              F( L.markedReport.ratio ) + ", weak " + L.markedReport.weak + ", kept " + L.markedReport.kept + ", discSky " +
              (L.discSky === true)) + "; " + F( seconds, 1 ) + " s" );
         if ( L !== null )
         {
            const R = L.markedReport;
            log( "   centre from " + R.centreFrom + " factor " + F( R.centreFactor, 3 ) + " start " + JSON.stringify( R.start ) +
                 ", labels " + JSON.stringify( R.marks ) + ", one ring " + R.oneRing + ", moved " + JSON.stringify( R.moved ) +
                 ", second " + JSON.stringify( R.second ) );
         }
         // M11j (design 7.30): the vane shadows and the rule's record, and
         // with vaneCheck=1 each reflection's vane amount footprint
         if ( L !== null )
         {
            const v = (L.vanes !== null && L.vanes !== undefined && L.vanes.mode !== "mask") ? L.vanes : null;
            const few = (L.vaneRule !== null && L.vaneRule !== undefined) ? L.vaneRule.few : undefined;
            log( "   vanes: " + ((v !== null) ? v.anglesDeg.map( a => F( a, 2 ) ).join( "/" ) + " width " + F( v.width, 3 ) + " depth " +
                                F( v.depth, 2 ) + " flank " + F( v.flank, 3 ) : "none") +
                 ((few !== undefined) ? "; few " + few.code + " (" + few.discs + " discs, " + few.lines + " lines), together z " +
                                        F( few.z ) + ", alone " + (few.alone || []).map( z => F( z ) ).join( "/" ) + ", depth " +
                                        F( few.depth ) + ", passed " + few.passed + (few.reason ? " (" + few.reason + ")" : "") : "") );
            log( "   sentence: " + C.MLRVaneRuleText( L ) );
            if ( args.vaneCheck !== undefined && v !== null )
               VaneFootprint( C, s, result, src, L, log );
         }
         log( "   fits: " + fits.map( q => F( q.seconds, 1 ) + " s" + (q.discSky ? " sky" : "") + (q.held ? " held" : "") ).join( ", " ) +
              ((plain.length > 0 && sky.length > 0) ? "; sky/plain " + F( sky[0].seconds/plain[0].seconds, 2 ) : "") );
         log( "   sky counters (cumulative) " + JSON.stringify( C.MLRDiscSkyCounters() ) );
      }
   }
   finally
   {
      C.MLRFitLattice = fit0;
   }
}

/*
 * M11j (design 7.30, D161): each reflection of the marked lattice drawn with
 * its own vane amount, on a grid of 2 px: the share of its footprint that
 * changes at 0; the samples outside its own footprint that change at 0,
 * 0.5, 1.5 and 2 (0 expected); the share of the change at 0 in its strips
 * (samples whose change is over 5 % of the largest); the layer at 0.5 and
 * 1.5 off the straight line through 0 and 1, in % of the largest change.
 */
function VaneFootprint( C, s, result, src, L, log )
{
   const W = s.width;
   const H = s.height;
   const tile = C.MLRNewTile( 0, 0, Math.ceil( W/2 ), Math.ceil( H/2 ), 2 );
   const Plan = adjust => C.MLRPipelineRemovalPlan( result.sources, result.lattices, W, H, 1, { adjust: C.MLRNewAdjust( adjust ) } );
   const plan0 = Plan( {} );
   const item = plan0.items.findIndex( it => it.lattice.sourceId === src.id );
   if ( item < 0 )
      return;
   const Layer = ( plan, order ) => C.MLRRenderLatticeLayer( plan, tile, (order !== undefined) ? { only: { kind: "disc", item, order } } : {} )[0];
   const base = Layer( plan0 );
   const g = C.MLRLatticeGeometry( L );
   const st = C.MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
   const R = L.discRadius;
   const amp = plan0.items[item].amplitudes[0];
   const classes = plan0.items[item].classes;
   for ( let j = 0; j < classes.length; ++j )
      for ( const [ m, n ] of classes[j].orders )
      {
         if ( !(amp[j] > 0) )
            continue;
         const p = C.MLROrderPosition( m, n, g, st.a0, st.b0 );
         const cx = L.star.x + p.x;
         const cy = L.star.y + p.y;
         if ( cx < -0.5*R || cy < -0.5*R || cx > W + 0.5*R || cy > H + 0.5*R )
            continue;
         const key = C.MLRAdjustReflectionKey( L, m, n );
         const order = m + "," + n;
         const own1 = Layer( plan0, order );
         let foot = 0;
         for ( let q = 0; q < own1.length; ++q )
            foot += (own1[q] !== 0) ? 1 : 0;
         const cut = cx - R < 0 || cy - R < 0 || cx + R > W || cy + R > H;
         const outside = [];
         const own = {};
         let changed0 = 0;
         let strips = 0;
         for ( const v of [ 0, 0.5, 1.5, 2 ] )
         {
            const plan = Plan( { reflections: { [src.id]: { [key]: { vane: v } } } } );
            const whole = Layer( plan );
            own[v] = Layer( plan, order );
            let out = 0;
            for ( let q = 0; q < whole.length; ++q )
               if ( whole[q] !== base[q] && own1[q] === 0 && own[v][q] === 0 )
                  ++out;
            outside.push( out );
            if ( v === 0 )
            {
               let top = 0;
               let total = 0;
               for ( let q = 0; q < whole.length; ++q )
               {
                  const d = Math.abs( whole[q] - base[q] );
                  top = Math.max( top, d );
                  total += d;
                  if ( own1[q] !== 0 && own[v][q] !== own1[q] )
                     ++changed0;
               }
               let inStrips = 0;
               for ( let q = 0; q < whole.length; ++q )
               {
                  const d = Math.abs( whole[q] - base[q] );
                  if ( d > 0.05*top )
                     inStrips += d;
               }
               strips = (total > 0) ? inStrips/total : NaN;
            }
         }
         let scale = 0;
         for ( let q = 0; q < own1.length; ++q )
            scale = Math.max( scale, Math.abs( own1[q] - own[0][q] ) );
         const Off = v =>
         {
            let worst = 0;
            for ( let q = 0; q < own1.length; ++q )
               worst = Math.max( worst, Math.abs( (own[v][q] - own[0][q]) - v*(own1[q] - own[0][q]) ) );
            return (scale > 0) ? 100*worst/scale : NaN;
         };
         log( "   vane amount, (" + m + "," + n + ")" + (cut ? " cut by the frame" : "") + ": " +
              ((foot > 0) ? (100*changed0/foot).toFixed( 1 ) : "-") + " % of its footprint changes at 0; outside its footprint " +
              outside.join( ", " ) + " samples change at 0, 0.5, 1.5, 2; " + (100*strips).toFixed( 1 ) +
              " % of the change in its strips; off the line at 0.5 and 1.5 by " + Off( 0.5 ).toFixed( 2 ) + " % and " +
              Off( 1.5 ).toFixed( 2 ) + " %" );
      }
}

// run as a script; required as a module, it gives its helpers (M10b: the
// interior scoring of tests/local/r15)
if ( require.main === module )
   Main();
else
   module.exports = { Load, ReadSample, Plan };

// ----------------------------------------------------------------------------
// EOF node-real.js - Released 2026-11-29
