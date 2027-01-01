// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRRunRecord.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.45
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The run log's records (milestone M11q; design 7.34, D213 to D225): pure
 * functions from plain state. The clock, the file and the console are
 * pi/MLRRunLog.js's; nothing here reads or changes what the tool computes.
 *
 * A run log is a file of JSON lines, one record per line, each
 * { "t": seconds since the log opened, "e": type, ... }. The types:
 *
 *    start      MLRRunRecordStart()     the tool, the image, the header
 *                                       values the tool reads, every
 *                                       control's [ min, max, default ]
 *    detect     MLRRunRecordDetect()    a detection: its settings, the
 *                                       plan, what was found
 *    action     MLRRunRecordAction()    a button: what it was given, what
 *                                       it changed, what is found now
 *    analysis   MLRRunRecordAnalysis()  Analyse: every reflection's row
 *    change     MLRRunRecordChange()    hand changes, folded (D217)
 *    apply      MLRRunRecordApply()     Apply: what was written
 *    fitRecord  MLRRunRecordFit()       after an Apply (D330): every
 *                                       reflection as fitted and as applied;
 *                                       with of: "report", as it was when a
 *                                       report was made
 *    note       MLRRunRecordNote()      the user's note, or the log's own
 *    step       MLRRunRecordStep()      a long step begins (D449): the last
 *                                       line when PixInsight ended in it
 *    said       MLRRunRecordSaid()      what the window's status line says
 *    error      MLRRunRecordError()     an error outside a button
 *    state      MLRRunRecordState()     how all was set when a report was made
 *    end        MLRRunRecordEnd()       the whole adjust, the display, the
 *                                       render times
 *
 * A change is found by difference (D217): MLRRunRecordDiff() of two
 * MLRAdjustToJSON() texts is a list of [ path, from, to ], the path the
 * JSON's own keys joined by "/" (an array compared and written whole; null
 * where a side has no such key), and MLRRunRecordFold() folds the states
 * seen at the renders into one pending change. MLRRunRecordLine() makes
 * the line: numbers to six significant figures (integers as they are), a
 * value that is not finite as null, a field that is null or empty left
 * out, ASCII only; an "adjust" is written as it is, so that it reads back
 * as the icon's form.
 */

#ifndef __MLRRunRecord_js
#define __MLRRunRecord_js

#include "MLRAdjust.js"
#include "MLRMetadata.js"
#include "MLRPipeline.js"
#include "MLRReflections.js"

#define MLR_RUNLOG_QUIET_S        2           // a change is written this long after the last one, s
#define MLR_RUNLOG_MAX_BYTES      1048576     // one log stops growing here (apply and end are still written)
#define MLR_RUNLOG_KEEP_FILES     200         // the folder keeps the newest 200 logs ...
#define MLR_RUNLOG_KEEP_BYTES     20971520    // ... and at most 20 MB of them
#define MLR_RUNLOG_MAX_FAILURES   3           // failed writes in a row that turn the log off
#define MLR_RUNLOG_FORMAT         1
#define MLR_RUNLOG_ID_MAX         40          // characters of the image id in the file name
#define MLR_RUNLOG_TRACE_MOST     12          // functions of an error's stack that are kept
#define MLR_RUNLOG_NAMES_MOST     150         // names of header keywords

var MLR_RUNLOG_ABOUT = "MicrolensReflectionRemoval run log: one JSON record per line, t in seconds from the start; " +
                       "kept on this computer; nothing is sent";

/*
 * The header values a log holds (D223): the keywords and properties that
 * MLRReadMetadata() consults, TELESCOP (the remembered focal ratio's key),
 * PIERSIDE (the plan's saved offset) and OBJECT. Nothing else of the header.
 */
var MLR_RUNLOG_HEADER_KEYWORDS = [ "XPIXSZ", "YPIXSZ", "PIXSIZE", "PIXSIZE1", "PIXSIZE2", "XBINNING", "YBINNING", "FOCALLEN",
                                   "APTDIA", "FOCRATIO", "FILTER", "INSTRUME", "TELESCOP", "BAYERPAT", "COLORTYP", "XBAYROFF",
                                   "YBAYROFF", "WBPPCROP", "PIERSIDE", "OBJECT" ];
var MLR_RUNLOG_HEADER_PROPERTIES = [ "Instrument:Sensor:XPixelSize", "Instrument:Sensor:YPixelSize",
                                     "Instrument:Camera:XBinning", "Instrument:Camera:YBinning",
                                     "Instrument:Telescope:FocalLength", "Instrument:Telescope:Aperture",
                                     "Instrument:Filter:Name", "Instrument:Camera:Name" ];

// ----------------------------------------------------------------------------
// The line
// ----------------------------------------------------------------------------

/*
 * A value made ready for the line: numbers to six significant figures
 * (an integer as it is), not finite as null; typed arrays as arrays; in an
 * object a field that is null, undefined, "" or an empty array or object
 * left out (in an array it stays, as null). Under a key "adjust" (verbatim)
 * nothing is rounded or left out. Returns undefined for a value to leave out.
 */
function MLRRunRecordClean( v, verbatim )
{
   if ( v === undefined || typeof v === "function" )
      return undefined;
   if ( v === null )
      return null;
   if ( typeof v === "number" )
   {
      if ( !isFinite( v ) )
         return null;
      return (verbatim || Number.isInteger( v )) ? v : Number( v.toPrecision( 6 ) );
   }
   if ( typeof v === "string" || typeof v === "boolean" )
      return v;
   if ( Array.isArray( v ) || ArrayBuffer.isView( v ) )
      return Array.from( v, x =>
      {
         const c = MLRRunRecordClean( x, verbatim );
         return (c === undefined) ? null : c;
      } );
   if ( typeof v === "object" )
   {
      const out = {};
      for ( const k of Object.keys( v ) )
      {
         const c = MLRRunRecordClean( v[k], verbatim || k === "adjust" );
         if ( c === undefined )
            continue;
         if ( !verbatim && k !== "adjust" && MLRRunRecordEmpty( c ) )
            continue;
         out[k] = c;
      }
      return out;
   }
   return undefined;
}

/*
 * True for null, "", [] and {}.
 */
function MLRRunRecordEmpty( c )
{
   if ( c === null || c === "" )
      return true;
   if ( Array.isArray( c ) )
      return c.length === 0;
   return typeof c === "object" && Object.keys( c ).length === 0;
}

/*
 * One record as one line of ASCII JSON (no line feed inside: JSON escapes
 * it), without the line feed.
 */
function MLRRunRecordLine( record )
{
   const c = MLRRunRecordClean( record, false );
   return JSON.stringify( (c !== undefined && c !== null) ? c : {} ).replace( /[\u007f-\uffff]/g,
      ch => "\\u" + ("000" + ch.charCodeAt( 0 ).toString( 16 )).slice( -4 ) );
}

// ----------------------------------------------------------------------------
// Changes by difference (D217)
// ----------------------------------------------------------------------------

function MLRRunRecordIsObject( v )
{
   return v !== null && typeof v === "object" && !Array.isArray( v );
}

/*
 * True for an array whose elements are all plain objects (the list of
 * marked patterns): walked by index. Any other array (a nudge, an area, a
 * list of marks or stars) is compared and written whole.
 */
function MLRRunRecordIsObjectList( v )
{
   return Array.isArray( v ) && v.every( MLRRunRecordIsObject );
}

/*
 * The difference of two adjusts (MLRAdjustToJSON() texts, or their parsed
 * objects): [ [ path, from, to ] ] in the order of a's keys, then b's new
 * ones. Objects, and lists of objects by index, are walked to their leaves
 * (a whole object added or removed gives a path per leaf); any other array
 * is compared and written whole; from or to is null where that side has no
 * such key. Equal adjusts give [].
 */
function MLRRunRecordDiff( a, b )
{
   const A = (typeof a === "string") ? JSON.parse( a ) : ((a !== null && a !== undefined) ? a : {});
   const B = (typeof b === "string") ? JSON.parse( b ) : ((b !== null && b !== undefined) ? b : {});
   const out = [];
   MLRRunRecordDiffWalk( A, B, "", out );
   return out;
}

function MLRRunRecordDiffWalk( a, b, path, out )
{
   const Has = ( o, k ) => o !== null && o !== undefined && Object.prototype.hasOwnProperty.call( o, k );
   const keys = [];
   if ( Array.isArray( a ) || Array.isArray( b ) )
   {
      const n = Math.max( Array.isArray( a ) ? a.length : 0, Array.isArray( b ) ? b.length : 0 );
      for ( let i = 0; i < n; ++i )
         keys.push( String( i ) );
   }
   else
   {
      if ( MLRRunRecordIsObject( a ) )
         keys.push( ...Object.keys( a ) );
      if ( MLRRunRecordIsObject( b ) )
         for ( const k of Object.keys( b ) )
            if ( !Has( a, k ) )
               keys.push( k );
   }
   for ( const k of keys )
   {
      const p = (path.length > 0) ? path + "/" + k : k;
      const va = Has( a, k ) ? a[k] : undefined;
      const vb = Has( b, k ) ? b[k] : undefined;
      const Walkable = ( v, other ) => v === undefined || v === null ||
                                       (MLRRunRecordIsObject( other ) ? MLRRunRecordIsObject( v ) :
                                        (MLRRunRecordIsObjectList( other ) ? MLRRunRecordIsObjectList( v ) : false));
      const deep = (MLRRunRecordIsObject( va ) || MLRRunRecordIsObjectList( va ) ||
                    MLRRunRecordIsObject( vb ) || MLRRunRecordIsObjectList( vb )) &&
                   (MLRRunRecordIsObject( va ) || MLRRunRecordIsObjectList( va ) ? Walkable( vb, va ) : Walkable( va, vb ));
      if ( deep )
         MLRRunRecordDiffWalk( va, vb, p, out );
      else
      {
         const fa = (va === undefined) ? null : va;
         const fb = (vb === undefined) ? null : vb;
         if ( JSON.stringify( fa ) !== JSON.stringify( fb ) )
            out.push( [ p, fa, fb ] );
      }
   }
}

/*
 * The pending change after one more state seen (D217): pending (null, or
 * { text, n, t0, t1, via }), written (the adjust text last written), text
 * (the state seen), t (seconds), via ("keys", "drag" or null). A state equal
 * to the last one leaves pending as it is (the same object); else n counts
 * it, t1 is its time and via the last one given.
 */
function MLRRunRecordFold( pending, written, text, t, via )
{
   const has = pending !== null && pending !== undefined;
   if ( text === (has ? pending.text : written) )
      return has ? pending : null;
   const v = (typeof via === "string" && via.length > 0) ? via : null;
   if ( !has )
      return { text, n: 1, t0: t, t1: t, via: v };
   return { text, n: pending.n + 1, t0: pending.t0, t1: t, via: (v !== null) ? v : pending.via };
}

/*
 * The change record of a pending change against the text last written, or
 * null when nothing differs (a value moved and put back).
 */
function MLRRunRecordChange( pending, written )
{
   if ( pending === null || pending === undefined )
      return null;
   const set = MLRRunRecordDiff( written, pending.text );
   if ( set.length === 0 )
      return null;
   const r = { e: "change" };
   if ( pending.via !== null && pending.via !== undefined )
      r.via = pending.via;
   r.n = pending.n;
   r.dur = Math.round( 10*(pending.t1 - pending.t0) )/10;
   r.set = set;
   return r;
}

// ----------------------------------------------------------------------------
// start
// ----------------------------------------------------------------------------

/*
 * A header value as the log holds it: a number where the text is one,
 * else the text without its FITS quotes; null when empty.
 */
function MLRRunRecordHeaderValue( value )
{
   if ( typeof value === "number" || typeof value === "boolean" )
      return value;
   const t = MLRKeywordText( value );
   if ( t === null || t.length === 0 )
      return null;
   const x = Number( t );
   return (/^[-+]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][-+]?[0-9]+)?$/.test( t ) && isFinite( x )) ? x : t;
}

/*
 * The header values of MLR_RUNLOG_HEADER_KEYWORDS and _PROPERTIES that are
 * present (the first non-empty one of a name): { NAME: value }.
 */
function MLRRunRecordHeader( keywords, properties )
{
   const out = {};
   for ( const k of (keywords || []) )
   {
      const name = String( k.name || "" ).trim().toUpperCase();
      if ( MLR_RUNLOG_HEADER_KEYWORDS.indexOf( name ) < 0 || out[name] !== undefined )
         continue;
      const v = MLRRunRecordHeaderValue( k.value );
      if ( v !== null )
         out[name] = v;
   }
   const ids = MLR_RUNLOG_HEADER_PROPERTIES.map( p => p.toUpperCase() );
   for ( const p of (properties || []) )
   {
      const i = ids.indexOf( String( p.id || "" ).toUpperCase() );
      if ( i < 0 || out[MLR_RUNLOG_HEADER_PROPERTIES[i]] !== undefined )
         continue;
      const v = MLRRunRecordHeaderValue( p.value );
      if ( v !== null )
         out[MLR_RUNLOG_HEADER_PROPERTIES[i]] = v;
   }
   return out;
}

/*
 * Each field of a table of [ min, max, default ] as its own copy.
 */
function MLRRunRecordRanges( table )
{
   const out = {};
   for ( const k of Object.keys( table ) )
      out[k] = table[k].slice();
   return out;
}

/*
 * The start record. o: version (VERSION, such as "1.0.1"), build (the commit
 * of a published copy; none: the development tree, dev: true; D331), pi
 * (PixInsight's version), platform, kind ("dialog", "headless"), at (ISO
 * time, UTC), utcOffsetMin, image { id, file, width, height, channels,
 * preview ([ x0, y0, x1, y1 ] of a preview target) }, keywords
 * ([ { name, value } ]), properties ([ { id, value } ]), adjust (the
 * adjust the session starts with; written only when not at the defaults).
 * D449, D450: tool (the script, where it is another than the main one: kind
 * "glow", "compare"), computer, tools, history (the names of the image's
 * steps), pixels (per channel: median, p01, p99, max, zero).
 */
function MLRRunRecordStart( o )
{
   const version = String( (o.version !== undefined && o.version !== null) ? o.version : "" );
   const r = { e: "start", about: MLR_RUNLOG_ABOUT, format: MLR_RUNLOG_FORMAT, version };
   if ( typeof o.build === "string" && o.build.length > 0 )
      r.build = o.build;
   else
      r.dev = true;
   r.tool = o.tool;
   r.pi = o.pi;
   r.platform = o.platform;
   // D449: the computer, the star removal tools
   r.computer = o.computer;
   r.tools = o.tools;
   r.kind = o.kind;
   r.at = o.at;
   r.utcOffsetMin = o.utcOffsetMin;
   const im = o.image || {};
   r.image = { id: im.id, file: (typeof im.file === "string" && im.file.length > 0) ? im.file : null, width: im.width,
               height: im.height, channels: im.channels, preview: Array.isArray( im.preview ) ? im.preview.slice() : null };
   r.header = MLRRunRecordHeader( o.keywords, o.properties );
   // D449: a value the tool did not find may stand under another name
   r.headerNames = MLRRunRecordNames( o.keywords );
   r.history = o.history;
   r.pixels = o.pixels;
   if ( r.kind !== "glow" && r.kind !== "compare" )
   {
      r.controls = MLRRunRecordRanges( MLR_ADJUST_RANGES );
      r.reflection = MLRRunRecordRanges( MLR_REFLECTION_FIELDS );
      r.floor = MLRRunRecordRanges( MLR_ADJUST_FLOOR_FIELDS );
   }
   if ( o.adjust !== undefined && o.adjust !== null )
   {
      const text = MLRAdjustToJSON( o.adjust );
      if ( text !== MLRAdjustToJSON( {} ) )
         r.adjust = JSON.parse( text );
   }
   return r;
}

// ----------------------------------------------------------------------------
// detect, and what was found
// ----------------------------------------------------------------------------

/*
 * The settings a detection ran with: p, the session's plan options (the
 * Telescope row, the profile chosen, the areas, the stacking); plan,
 * MLRPlanRun()'s result (or null). No path: the stacking log's numbers only
 * (D102).
 */
function MLRRunRecordSettings( p, plan )
{
   const o = p || {};
   const s = (plan !== null && plan !== undefined) ? plan.summary : null;
   const out = {
      focalRatio: (s !== null && s.focalRatio > 0) ? s.focalRatio : ((o.focalRatio > 0) ? o.focalRatio : null),
      focalRatioFrom: (s !== null) ? s.focalRatioFrom : null,
      obstruction: (typeof o.obstruction === "number") ? o.obstruction : "auto",
      camera: (s !== null) ? s.camera : null,
      train: (s !== null) ? s.train : null
   };
   if ( typeof o.trainId === "string" )
      out.trainChosen = o.trainId;
   const areas = (o.exclusion !== undefined && o.exclusion !== null && Array.isArray( o.exclusion.areas )) ?
                 o.exclusion.areas.map( a => Array.from( a ) ) : [];
   if ( areas.length > 0 || o.nebulaRetry === false )
      out.exclude = { areas, auto: o.nebulaRetry !== false };
   if ( o.stacking !== undefined && o.stacking !== null )
      out.stacking = JSON.parse( MLRStackingToJSON( o.stacking ) );
   // D313: how many other filters, never their names
   // (D469: or that the tool chose them; the survey pictures by their ids)
   if ( o.others !== undefined && o.others !== null && o.others.auto === true )
      out.others = { auto: true, tool: o.others.tool || "" };
   else if ( o.others !== undefined && o.others !== null && Array.isArray( o.others.views ) )
      out.others = Object.assign( { images: o.others.views.length, tool: o.others.tool || "" }, Array.isArray( o.others.pictures ) ? { pictures: o.others.pictures.slice() } : {} );
   // D340: whether the survey pictures are taken by the tool itself
   if ( o.surveys !== undefined && o.surveys !== null )
      out.surveys = true;
   return out;
}

/*
 * What the plan chose (from its summary): the filter, the sampling, the
 * fit's scale, the seeds, the crop, the vane angles, and where each header
 * value came from.
 */
function MLRRunRecordPlan( plan )
{
   const s = plan.summary || {};
   return {
      ready: plan.ready === true, filter: s.filter, pitchUm: s.pitchUm, binning: s.binning, sImgUm: s.sImgUm,
      factor: s.factor, seeds: s.seeds, crop: s.crop, vanes: s.vanes, vanesFrom: s.vanesFrom, savedResult: s.savedResult,
      from: s.sources
   };
}

/*
 * What a result holds (D216), trimmed from what the reports read
 * (MLRSourceReport(), MLRLatticeGeometryReport(), MLRGhostReport()): no new
 * measurement. Every lattice of allLattices, as MLR:Geometry lists them;
 * used: it is among result.lattices, the ones the removal draws (a fit
 * that a later one of its source replaced stays listed, used false). plan:
 * for its warnings (or null).
 */
function MLRRunRecordFound( result, plan )
{
   const r = result || {};
   const XY = q => (q !== null && q !== undefined) ? [ q.x, q.y ] : null;
   const sources = (r.sources || []).map( s => ( {
      id: s.id, x: s.x, y: s.y, sigma: s.sigma, method: s.method, inFrame: s.inFrame, saturated: s.saturated,
      estimated: s.estimated === true, added: s.added === true, marked: s.marked === true } ) );
   const lattices = (r.allLattices || []).map( L => ( {
      id: L.id, source: (L.sourceId !== undefined) ? L.sourceId : null, surface: L.surface || 1, accepted: L.accepted === true,
      used: (r.lattices || []).indexOf( L ) >= 0,
      acceptedBy: (typeof L.acceptedBy === "string") ? L.acceptedBy : ((L.accepted === true) ? "firstPass" : null),
      forced: L.forced === true, marked: L.marked === true,
      refused: (typeof L.refused === "string") ? L.refused : null, K: L.K, s: L.s, discRadius: L.discRadius,
      epsilon: L.epsilon, kappa: L.kappa || 0, edgeWidth: L.edgeWidth, z: L.z, zFirstPass: L.zFirstPass, score: L.score,
      nullScore: L.nullScore,
      // M11t (design 7.37, D258): the turned null on its own weights (null
      // where the colour rule did not run)
      nullScoreOwn: (typeof L.nullScoreOwn === "number") ? L.nullScoreOwn : null,
      // D360 (design 7.72): the evidence of its reflections one by one (null
      // where it was not measured)
      evidence: (L.evidence !== undefined && L.evidence !== null) ? L.evidence.value : null,
      channelsAccepted: (L.perChannel || []).filter( pc => pc.accepted ).map( pc => pc.channel ),
      seed: (typeof L.seed === "string") ? L.seed : null, maxOrder: L.maxOrder, centre: XY( L.patternCentre ),
      copies: (L.copies !== undefined && L.copies !== null) ? L.copies.map( c => [ c.dx, c.dy, c.weight ] ) : [],
      // D341: the groups whose brightness their edges gave, not the fit
      byEdges: (L.byEdges !== undefined) ? L.byEdges.map( e => ( { cls: e.cls, ratio: e.ratio, light: e.light, was: e.was } ) ) : undefined,
      vanes: (L.vanes !== undefined && L.vanes !== null) ?
             // D292: and how far beside the middle, in disc radii (null: through it)
             // (D293: assumed: the profile's, not seen in the image)
             { anglesDeg: Array.from( L.vanes.anglesDeg || [] ), depth: L.vanes.depth, width: L.vanes.width,
               from: L.vanes.source, shift: MLRVaneShift( L.vanes ), assumed: L.vanes.assumed === true } : null } ) );
   const ghosts = [];
   for ( const s of (r.sources || []) )
      for ( const g of (s.ghosts || []) )
         ghosts.push( {
            id: g.id, source: s.id, R0: g.R0, centre: XY( g.centre ), epsilon: g.epsilon, edgeZ: g.edgeZ,
            accepted: g.accepted === true, selected: g.selected === true, forced: g.forced === true,
            surface: (g.surface !== undefined) ? g.surface : null, heightMm: g.heightMm } );
   const noSource = (r.noSource || []).map( e => ( {
      star: XY( e.star ), K: e.K, discRadius: e.discRadius, z: e.z, ratio: e.ratio, state: MLRNoSourceState( r, e ) } ) );
   const warnings = ((plan !== null && plan !== undefined) ? (plan.warnings || []) : []).concat( r.warnings || [] );
   const out = { sources, lattices, ghosts, noSource, warnings };
   // D339: the search by edges, a line for each star it was made about
   if ( r.located !== null && r.located !== undefined && Array.isArray( r.located.edgeSearch ) )
      out.edgeSearch = r.located.edgeSearch.map( e => ( {
         star: XY( e.star ), K: e.K, s: e.s, discRadius: e.discRadius, centre: XY( e.centre ), ratio: e.ratio, restRatio: e.restRatio,
         neighbour: e.neighbour, found: e.found, stays: e.stays, nullRatio: e.nullRatio, accepted: e.accepted } ) );
   return out;
}

/*
 * The detect record. o: how ("first", "again", "harder", "asOne": D333), ok, seconds,
 * cancelled, error (its text), problems (of a failed run), plan
 * (MLRPlanRun()'s, or null), planOptions (the session's options.plan),
 * timings (the session's stage times), found (MLRRunRecordFound(), only
 * when ok), kept (the notes of the per-reflection values kept or dropped),
 * surveys (D340: the session's surveys, or null).
 * The set of what it changed in the adjust is added by the log.
 */
function MLRRunRecordDetect( o )
{
   const r = { e: "detect", how: o.how, ok: o.ok === true };
   if ( o.cancelled === true )
      r.cancelled = true;
   else
      MLRRunRecordFault( r, o.error );
   if ( !r.ok && Array.isArray( o.problems ) )
      r.problems = o.problems.map( String );
   r.seconds = o.seconds;
   r.timings = Object.assign( {}, o.timings || {} );
   r.settings = MLRRunRecordSettings( o.planOptions, o.plan );
   if ( o.plan !== null && o.plan !== undefined )
      r.plan = MLRRunRecordPlan( o.plan );
   r.kept = (o.kept || []).slice();
   if ( o.surveys !== undefined && o.surveys !== null )
      r.surveys = { state: o.surveys.state, kind: o.surveys.kind, pictures: o.surveys.pictures, left: o.surveys.left, second: o.surveys.second,
                    seconds: o.surveys.seconds };
   // D469: how much of the nebula each of the other pictures shows; no names
   if ( Array.isArray( o.judged ) )
      r.judged = o.judged.map( q => ( { survey: q.survey ? String( q.of || "" ) : "", like: (typeof q.like === "number" && isFinite( q.like )) ? Math.round( 1000*q.like )/1000 : null,
                                        used: q.used === true } ) );
   // D461: whether the image had to be plate solved here
   if ( o.solved !== undefined && o.solved !== null )
      r.solved = { ok: o.solved.ok === true, reason: String( o.solved.reason || "" ), seconds: o.solved.seconds };
   r.set = null;
   if ( r.ok && o.found !== undefined && o.found !== null )
      r.found = o.found;
   return r;
}

// ----------------------------------------------------------------------------
// action, analysis, apply, note, end
// ----------------------------------------------------------------------------

/*
 * The action record of a button. o: name, info (what it was given),
 * seconds, cancelled, error (its text), found (MLRRunRecordFound() when the
 * result was rebuilt, else null). The log adds set.
 */
function MLRRunRecordAction( o )
{
   const r = { e: "action", name: o.name };
   if ( o.info !== undefined && o.info !== null )
      r.info = JSON.parse( JSON.stringify( o.info ) );
   if ( o.seconds > 0 )
      r.seconds = o.seconds;
   if ( o.cancelled === true )
      r.cancelled = true;
   MLRRunRecordFault( r, o.error );
   r.set = null;
   if ( o.found !== undefined && o.found !== null )
      r.found = o.found;
   return r;
}

/*
 * An analysis's rows (D218): every reflection's row of MLRAnalysisTable(),
 * made by the table's own code and trimmed to the fields of design 7.34,
 * whether or not the table would be null now (the adjust it was made for
 * is its adjustKey). No sectors, subsets tried or lines.
 */
function MLRRunRecordAnalysisRows( analysis )
{
   if ( analysis === null || analysis === undefined || !Array.isArray( analysis.rows ) )
      return [];
   const table = MLRAnalysisTable( analysis, MLRAdjustFromJSON( analysis.adjustKey ) );
   if ( table === null )
      return [];
   return table.rows.map( t =>
   {
      const row = {
         source: t.source, key: t.key, label: t.label, verdict: t.verdict, stale: t.stale === true, left: t.left,
         level: t.level, body: t.body, edge: t.edge, vane: t.vane, contrast: t.contrast, suggestion: t.suggestion,
         marks: t.marks
      };
      if ( t.vaneMeasured !== undefined )
         row.vaneMeasured = { value: t.vaneMeasured.value, error: t.vaneMeasured.error, why: t.vaneMeasured.why };
      const em = t.edgesMeasured;
      if ( em !== undefined && em !== null )
      {
         row.edgesMeasured = { state: em.state, values: em.values, floors: em.floors, suggested: em.suggested,
                               refused: em.refused === true, gain: em.gain, fine: em.fine === true, onNebula: em.onNebula === true };
         if ( em.amount !== undefined && em.amount !== null )
            row.edgesMeasured.amount = { value: em.amount.value, floor: em.amount.floor, reason: em.amount.reason,
                                         suggested: em.amount.suggested };
         if ( em.placeMeasured !== undefined && em.placeMeasured !== null )
            row.edgesMeasured.place = { value: em.placeMeasured.value, floor: em.placeMeasured.floor,
                                        reason: em.placeMeasured.reason, suggested: em.placeMeasured.suggested };
      }
      return row;
   } );
}

/*
 * The analysis record. o: analysis (MLRAnalyseReflections()'s, or null when
 * cancelled), finely (Analyse finely was pressed), seconds, cancelled,
 * applied ({ set, kept, reflections } of MLRApplySuggestions()). The log
 * adds set.
 */
function MLRRunRecordAnalysis( o )
{
   const an = o.analysis;
   const r = { e: "analysis" };
   r.fine = an !== null && an !== undefined && an.fine !== undefined && an.fine !== null && an.fine.ran === true;
   if ( o.finely === true )
      r.finely = true;
   r.seconds = o.seconds;
   if ( o.cancelled === true )
      r.cancelled = true;
   if ( an !== null && an !== undefined )
   {
      r.summary = (an.summary || []).slice();
      r.rows = MLRRunRecordAnalysisRows( an );
   }
   if ( o.applied !== undefined && o.applied !== null )
      r.applied = { set: o.applied.set, kept: o.applied.kept, reflections: o.applied.reflections };
   r.set = null;
   return r;
}

/*
 * The apply record. o: result (MLRSession.writeOutputs()'s, or null), mode
 * ("replace", "newWindow"), mask (its mode, or null), grid, seconds, error.
 */
function MLRRunRecordApply( o )
{
   const res = (o.result !== undefined) ? o.result : null;
   const r = { e: "apply", ok: res !== null && res.ok === true };
   if ( res !== null && Array.isArray( res.problems ) && res.problems.length > 0 )
      r.problems = res.problems.map( String );
   else if ( o.error !== undefined && o.error !== null )
      MLRRunRecordFault( r, o.error ).problems = [ String( o.error ) ];
   r.mode = o.mode;
   if ( typeof o.mask === "string" )
      r.mask = o.mask;
   if ( o.grid === true )
      r.grid = true;
   r.seconds = o.seconds;
   if ( res !== null && res.windows !== undefined && res.windows !== null )
   {
      const w = res.windows;
      const ids = [ w.corrected, w.mask ].concat( Object.keys( w.masks || {} ).map( k => w.masks[k] ), [ w.grid ] );
      r.windows = ids.filter( ( id, i ) => typeof id === "string" && id.length > 0 && ids.indexOf( id ) === i );
   }
   if ( res !== null && res.removal !== undefined && res.removal !== null )
   {
      const m = res.removal;
      r.removal = { changed: m.changed, clamped: m.clamped, replaced: m.replaced, lifted: m.lifted, floor: m.floor };
   }
   return r;
}

// ----------------------------------------------------------------------------
// fitRecord (D330)
// ----------------------------------------------------------------------------

#define MLR_RUNLOG_FIT_FORMAT     1

/*
 * The optics as numbers: plan, MLRPlanRun()'s (or null); obstruction and the
 * vanes' angles as given ("auto" and none when the fit decided). The filter by
 * its class, never by its name.
 */
function MLRRunRecordOptics( plan )
{
   const s = (plan !== null && plan !== undefined && plan.summary) || {};
   const m = (plan !== null && plan !== undefined && plan.metadata) || {};
   const f = (plan !== null && plan !== undefined && plan.filter) || s.filter || {};
   const known = MLR_FILTER_TABLE.some( q => q.id === f.id );
   return {
      focalRatio: s.focalRatio, focalRatioFrom: s.focalRatioFrom, focalMm: m.focalLengthMm, apertureMm: m.apertureMm,
      pitchUm: s.pitchUm, binning: s.binning, sImgUm: s.sImgUm, obstruction: (typeof s.obstruction === "number") ? s.obstruction : "auto",
      vanes: s.vanes, filter: known ? f.id : ((f.kind === "narrowband") ? "narrowband" : ((f.kind === "broadband") ? "broadband" : "other")),
      lambdaNm: f.lambdaNm, bandNm: f.bandwidthNm };
}

/*
 * The values of a reflection as the user left them (adjust.reflections), with
 * by, who set each group; null for none.
 */
function MLRRunRecordOwn( adjust, sourceId, key )
{
   const map = (adjust.reflections || {})[sourceId] || {};
   const R = Number( key.slice( 1 ) );
   const k = (map[key] !== undefined || key.charAt( 0 ) !== "G") ? key :
             Object.keys( map ).find( q => q.charAt( 0 ) === "G" && Math.abs( Number( q.slice( 1 ) ) - R ) <= Math.max( 2, 0.02*R ) );
   return (k !== undefined && map[k] !== undefined) ? map[k] : null;
}

/*
 * The fit record (D330; design 7.34, R61 section 5.2): one line at each Apply
 * that puts what the tool fitted beside what was applied, reflection by
 * reflection, so that no reader has to replay the session. Numbers only:
 * no pixel, no name of an image, an object, a telescope or a camera, no path,
 * no date, no place on the sky.
 *
 * o: version, result (the pipeline's), plan (MLRPlanRun()'s, or null), adjust
 * (as applied), width, height, channels, edges ({ pattern: MLRFitEdges()'s
 * result }: this session's), others (how many other images told the nebula;
 * 0 without), left (what they left of it, a share).
 *
 * optics      MLRRunRecordOptics()
 * controls    those of the whole pattern away from their defaults
 * patterns    source ("S1"), surface; star: its place in the frame (shares of
 *             its width and height); K, s, R (disc radius, px), hole (share of
 *             R), edge (px), kappa, z, order, centre (the pattern's middle from
 *             the star, in R), light (per channel, of each class of
 *             reflections), sky (per channel: level and noise), vanes; stack:
 *             the donuts' places and shares, their edges, vanes and profile
 *             where Fit edges or Find stacked reflections ran; and
 *             reflections: those that reach into the frame:
 *                o       the order, "m,n"
 *                at      its middle from the star, in R
 *                fit     Fit edges' numbers (place, hole and light)
 *                drawn   drawn so (absent without a fit)
 *                gain    how much better its edges came off, chi-square
 *                error   how well its light is known, a share (D324)
 *                set     as applied: what was changed on it, by whom
 * around      the reflections around a star: source, R, at, hole, light (per
 *             channel), fit (Fit edges' numbers), error, drawn, set
 */
function MLRRunRecordFit( o )
{
   const result = o.result || {};
   const adjust = (o.adjust !== null && o.adjust !== undefined) ? o.adjust : MLRNewAdjust( {} );
   const W = o.width;
   const H = o.height;
   const nc = o.channels || 1;
   const P = ( x, d ) => (typeof x === "number" && isFinite( x )) ? Number( x.toFixed( d ) ) : null;
   const Lit = x => (x > 0 || x < 0) ? Number( x.toPrecision( 4 ) ) : 0;
   const plan = MLRPipelineRemovalPlan( result.sources || [], result.lattices || [], W, H, nc, { adjust } );
   const skies = (result.located || {}).skyModels || [];

   const controls = {};
   for ( const k of Object.keys( MLR_ADJUST_RANGES ) )
      if ( adjust[k] !== undefined && adjust[k] !== MLR_ADJUST_RANGES[k][2] )
         controls[k] = adjust[k];

   const patterns = plan.items.map( item =>
   {
      const L = (result.lattices || []).find( q => q.id === item.lattice.id && q.sourceId === item.lattice.sourceId ) || item.lattice;
      const key = L.sourceId + ((L.surface === 2) ? "#2" : "");
      const R = L.discRadius;
      const stack = (adjust.stacks || {})[key];
      const E = (stack !== undefined) ? stack.edges : undefined;
      // the fit of this session, unless other numbers were loaded since
      const run = (o.edges || {})[key];
      const same = run !== undefined && run !== null && run.found === true && E !== undefined &&
                   JSON.stringify( MLRNewAdjust( { stacks: { [key]: run.stack } } ).stacks[key].edges ) === JSON.stringify( E );
      const geometry = MLRLatticeGeometry( L );
      const star = MLRStarForPatternCentre( L.star.x, L.star.y, L.patternCentre.x, L.patternCentre.y, L.K );
      const reflections = [];
      item.classes.forEach( ( c, j ) =>
      {
         if ( !item.amplitudes.some( a => a[j] > 0 ) )
            return;
         for ( const [ m, n ] of c.orders )
         {
            const at = MLROrderPosition( m, n, geometry, star.a0, star.b0 );
            if ( at === null )
               continue;
            const x = L.star.x + at.x;
            const y = L.star.y + at.y;
            if ( x < -R || y < -R || x > W + R || y > H + R )
               continue;
            const order = m + "," + n;
            const q = { o: order, at: [ P( at.x/R, 2 ), P( at.y/R, 2 ) ] };
            // D342: added by hand, its brightness (D341: the groups' own are in light)
            if ( c.added === true )
               q.added = Array.from( item.amplitudes, a => Lit( a[j] ) );
            if ( E !== undefined && E.orders[order] !== undefined )
               q.fit = E.orders[order];
            if ( stack !== undefined )
               q.drawn = stack.orders.indexOf( order ) >= 0;
            const row = same ? run.rows.find( r => r.order === order ) : undefined;
            if ( row !== undefined )
            {
               q.gain = P( row.gain, 0 );
               q.error = P( row.sigma, 3 );
            }
            q.set = MLRRunRecordOwn( adjust, L.sourceId, MLRAdjustReflectionKey( L, m, n ) );
            reflections.push( q );
         }
      } );
      const v = (L.vanes !== undefined && L.vanes !== null) ? L.vanes : null;
      const light = [];
      for ( const pc of (L.perChannel || []) )
         light[pc.channel] = Array.from( pc.amplitudes, Lit );
      return {
         source: L.sourceId, surface: L.surface || 1, marked: L.marked === true || undefined, forced: L.forced === true || undefined,
         star: [ P( L.star.x/W, 2 ), P( L.star.y/H, 2 ) ], K: P( L.K, 1 ), s: P( L.s, 5 ), R: P( R, 1 ), hole: P( L.epsilon || 0, 3 ),
         edge: P( L.edgeWidth, 1 ), kappa: P( L.kappa || 0, 4 ), z: P( L.z, 1 ), order: L.maxOrder,
         centre: [ P( (L.patternCentre.x - L.star.x)/R, 3 ), P( (L.patternCentre.y - L.star.y)/R, 3 ) ],
         // D341: the groups whose brightness their edges gave
         byEdges: (L.byEdges !== undefined) ? L.byEdges.map( e => [ e.cls, P( e.ratio, 2 ), Lit( e.was ) ] ) : undefined,
         copies: (L.copies !== undefined && L.copies !== null) ? L.copies.length : null, light: Array.from( light, a => a || [] ),
         sky: skies.map( m => (m !== null && m !== undefined) ? [ Lit( MLRSkyModelValue( m, W/2, H/2 ) ), Lit( m.pixelSigma ) ] : null ),
         vanes: (v !== null) ? { angles: Array.from( v.anglesDeg || [], a => P( a, 1 ) ), depth: P( v.depth, 3 ), width: P( v.width, 4 ), from: v.source,
                                 shift: MLRVaneShift( v ), assumed: v.assumed === true || undefined } : null,
         // orders and the reflections around the star are listed by themselves
         stack: (stack !== undefined) ? { copies: stack.copies, hole: stack.hole, outer: stack.outer, vanes: stack.vanes,
                                          edges: (E !== undefined) ? Object.assign( {}, E, { orders: null, ghosts: null, around: null } ) : null,
                                          starless: (same && run.starless === true) || undefined } : null,
         reflections };
   } );

   const around = [];
   for ( const s of (result.sources || []) )
      for ( const g of MLRAdjustGhosts( s, adjust ) )
      {
         const drawn = MLRAdjustGhostSelected( g, adjust );
         if ( !drawn && g.accepted !== true )
            continue;
         const key = MLRAdjustGhostKey( g );
         const d = MLRAdjustGhostDonut( g, adjust );
         const c = g.centre || { x: s.x, y: s.y };
         const fit = (d !== null) ? Object.assign( {}, d, { at: null, amounts: null, sigma: null, R: null } ) : null;
         const amounts = (d !== null) ? d.amounts : (g.perChannel || []).map( pc => (pc.accepted || g.forced) ? pc.amplitude : 0 );
         const most = Math.max( 0, ...amounts );
         around.push( { source: s.id, R: P( (d !== null) ? d.R : g.R0, 1 ), at: [ P( (c.x - s.x)/g.R0, 3 ), P( (c.y - s.y)/g.R0, 3 ) ],
                        hole: P( g.epsilon || 0, 3 ), light: amounts.map( Lit ), fit,
                        error: (d !== null && d.sigma > 0 && most > 0) ? P( d.sigma/most, 3 ) : null, drawn,
                        set: MLRRunRecordOwn( adjust, s.id, key ) } );
      }

   const others = (o.others > 0) ? { images: o.others, left: P( o.left, 2 ) } : null;
   if ( others !== null && Array.isArray( o.light ) )
      others.light = o.light.map( v => P( v, 3 ) );
   return { e: "fitRecord", format: MLR_RUNLOG_FIT_FORMAT, version: String( o.version || "" ), optics: MLRRunRecordOptics( o.plan ),
            frame: [ W, H, nc ], others, controls, patterns, around };
}

/*
 * A note: the user's (by "user") or the log's own (by "log").
 */
function MLRRunRecordNote( text, by )
{
   return { e: "note", text: String( text ), by: (by === "log") ? "log" : "user" };
}

/*
 * A text without the folders of the paths in it; the files' names stay, and so
 * does an address on the network (https:...). A path is a drive or a server's
 * name, or one of the usual folders of macOS and Linux, then folders up to the
 * last separator; the folders may hold spaces.
 */
function MLRRunRecordNoFolders( text )
{
   return String( text ).replace( /\b[A-Za-z]:[\\\/](?:[^\\\/:*?"<>|\r\n]*[\\\/])*/g, "" )
                        .replace( /(^|[^:\\\/\w])[\\\/]{2}[^\\\/\s:*?"<>|]+[\\\/](?:[^\\\/:*?"<>|\r\n]*[\\\/])*/g, "$1" )
                        .replace( /(^|[\s"'(=,;])[\/](?:Users|home|Volumes|mnt|media|private|tmp|var|opt|root|data)[\/](?:[^\/:"<>|\r\n]*[\/])*/g, "$1" );
}

/*
 * D313 (the owner, 2026-12-25), D456: a text of the window without the names of
 * the other filters' images: "image 1" and so on, in the order of names, for
 * each where it stands as a whole word.
 */
function MLRRunRecordNoNames( text, names )
{
   return names.map( ( name, k ) => ( { name: String( name ), k } ) ).filter( q => q.name.length > 0 )
               .sort( ( a, b ) => b.name.length - a.name.length )
               .reduce( ( t, q ) => t.replace( new RegExp( "(^|[^A-Za-z0-9_])" + q.name.replace( /[^A-Za-z0-9_]/g, "\\$&" ) + "(?![A-Za-z0-9_])", "g" ),
                                               "$1image " + (q.k + 1) ), String( text ) );
}

/*
 * D449: where in the code an error was thrown: the functions of its stack,
 * innermost first, each with its line and column, without the script's folder. []
 * for a thrown text. PixInsight counts the lines of all the script's files
 * joined, without the empty ones, and the columns from each line's first
 * character: the function's name and the column lead to the place.
 */
function MLRRunRecordTrace( error )
{
   if ( error === null || error === undefined || typeof error.stack !== "string" )
      return [];
   const out = [];
   for ( const line of error.stack.split( "\n" ) )
   {
      const m = /^\s*at (?:(.*?) \()?(?:.*?):([0-9]+):([0-9]+)\)?\s*$/.exec( line );
      if ( m !== null && out.length < MLR_RUNLOG_TRACE_MOST )
         out.push( ((m[1] !== undefined) ? m[1] : "(top)") + " " + m[2] + ":" + m[3] );
   }
   return out;
}

/*
 * Puts an error (an Error, or a text; null: none) into a record: error, trace.
 */
function MLRRunRecordFault( r, error )
{
   if ( error === null || error === undefined )
      return r;
   r.error = MLRRunRecordNoFolders( error );
   const trace = MLRRunRecordTrace( error );
   if ( trace.length > 0 )
      r.trace = trace;
   return r;
}

/*
 * An error that no button's record holds: where (the control and its event).
 */
function MLRRunRecordError( error, where )
{
   return MLRRunRecordFault( { e: "error", where: String( where ) }, (error !== null && error !== undefined) ? error : "unknown" );
}

/*
 * A long step that begins: its title and what the busy display says of it.
 */
function MLRRunRecordStep( name, step )
{
   return { e: "step", name: String( name ), step: (step !== undefined && step !== null) ? String( step ) : null };
}

/*
 * What the window said: place "status" (its status line; not written), or the
 * part of it that said it.
 */
function MLRRunRecordSaid( text, place )
{
   return { e: "said", in: (place !== undefined && place !== "status") ? String( place ) : null, text: MLRRunRecordNoFolders( text ) };
}

/*
 * D448: how everything was set when a report was made: a plain object.
 */
function MLRRunRecordState( state )
{
   return { e: "state", state: JSON.parse( JSON.stringify( state ) ) };
}

/*
 * The names of an image's header keywords, once each, without their values.
 */
function MLRRunRecordNames( keywords )
{
   const out = [];
   for ( const k of (keywords || []) )
   {
      const name = String( k.name ).toUpperCase();
      if ( name.length > 0 && name !== "COMMENT" && name !== "HISTORY" && out.indexOf( name ) < 0 && out.length < MLR_RUNLOG_NAMES_MOST )
         out.push( name );
   }
   return out;
}

/*
 * Per render kind (a draft render as "<kind> draft"): { count, median,
 * longest } of the dialog's latency list ([ { kind, seconds, draft } ]).
 */
function MLRRunRecordLatency( list )
{
   const by = {};
   for ( const q of (list || []) )
   {
      if ( q === null || q === undefined || !(q.seconds >= 0) )
         continue;
      const k = String( q.kind || "render" ) + ((q.draft === true) ? " draft" : "");
      (by[k] = by[k] || []).push( q.seconds );
   }
   const out = {};
   for ( const k of Object.keys( by ).sort() )
   {
      const v = by[k].slice().sort( ( a, b ) => a - b );
      out[k] = { count: v.length, median: v[(v.length - 1) >> 1], longest: v[v.length - 1] };
   }
   return out;
}

/*
 * The end record. o: outcome ("applied", "closed", "failed"), during (what
 * was running when the dialog was closed), cancelled, seconds, adjust (the
 * session's adjust: written whole, as MLRAdjustToJSON() writes it),
 * analysisCurrent, display { view, preset, stretch, outlines, opacity,
 * presets, views }, latency (the dialog's list), counts (records per type,
 * this one included). state: a plain object in the adjust's place (the two
 * smaller windows).
 */
function MLRRunRecordEnd( o )
{
   const r = { e: "end", outcome: o.outcome };
   if ( typeof o.during === "string" && o.during.length > 0 )
      r.during = o.during;
   if ( o.cancelled === true )
      r.cancelled = true;
   r.seconds = o.seconds;
   if ( o.state !== undefined )
      r.state = JSON.parse( JSON.stringify( o.state ) );
   else
      r.adjust = JSON.parse( MLRAdjustToJSON( (o.adjust !== undefined && o.adjust !== null) ? o.adjust : {} ) );
   if ( o.analysisCurrent !== undefined && o.analysisCurrent !== null )
      r.analysisCurrent = o.analysisCurrent === true;
   if ( o.display !== undefined && o.display !== null )
      r.display = JSON.parse( JSON.stringify( o.display ) );
   if ( o.latency !== undefined && o.latency !== null )
      r.latency = MLRRunRecordLatency( o.latency );
   // D390: what the tool could not keep for the next session, and why
   if ( Array.isArray( o.notKept ) && o.notKept.length > 0 )
      r.notKept = o.notKept.map( t => String( t ) );
   r.counts = Object.assign( {}, o.counts || {} );
   return r;
}

// ----------------------------------------------------------------------------
// The file name and the folder's limits
// ----------------------------------------------------------------------------

/*
 * The name of a session's log (D214): mlr-<YYYYMMDD>-<HHMMSS>-<id>.jsonl
 * from when { year, month (1 to 12), day, hours, minutes, seconds } (local
 * time) and the image id cut to 40 characters of [A-Za-z0-9_] (others as
 * "_"), with -2, -3, ... added while the name is in existing (names; the
 * comparison ignores case).
 */
function MLRRunLogFileName( when, id, existing )
{
   const P = ( n, w ) => ("0000" + Math.max( 0, Math.floor( n ) )).slice( -w );
   let clean = String( (id !== undefined && id !== null) ? id : "" ).replace( /[^A-Za-z0-9_]/g, "_" ).slice( 0, MLR_RUNLOG_ID_MAX );
   if ( clean.length === 0 )
      clean = "image";
   const base = "mlr-" + P( when.year, 4 ) + P( when.month, 2 ) + P( when.day, 2 ) + "-" + P( when.hours, 2 ) +
                P( when.minutes, 2 ) + P( when.seconds, 2 ) + "-" + clean;
   const taken = (existing || []).map( s => String( s ).toLowerCase() );
   let name = base + ".jsonl";
   for ( let k = 2; taken.indexOf( name.toLowerCase() ) >= 0; ++k )
      name = base + "-" + k + ".jsonl";
   return name;
}

/*
 * The logs to delete when a session starts (D219): of list ([ { name, size
 * } ]), the files named mlr-*.jsonl beyond the newest keepFiles or beyond
 * keepBytes together, oldest first (the names sort by time). Nothing else
 * is ever returned.
 */
function MLRRunLogPrune( list, keepFiles, keepBytes )
{
   const maxFiles = (keepFiles > 0) ? keepFiles : MLR_RUNLOG_KEEP_FILES;
   const maxBytes = (keepBytes > 0) ? keepBytes : MLR_RUNLOG_KEEP_BYTES;
   const files = (list || []).filter( f => f !== null && f !== undefined && /^mlr-.*\.jsonl$/.test( String( f.name ) ) )
                             .slice().sort( ( a, b ) => (a.name < b.name) ? 1 : ((a.name > b.name) ? -1 : 0) );
   const out = [];
   let bytes = 0;
   for ( let i = 0; i < files.length; ++i )
   {
      bytes += (files[i].size > 0) ? files[i].size : 0;
      if ( i >= maxFiles || bytes > maxBytes )
         out.push( files[i].name );
   }
   return out.reverse();
}

#endif   // __MLRRunRecord_js

// ----------------------------------------------------------------------------
// EOF MLRRunRecord.js - Released 2027-01-01
// ----------------------------------------------------------------------------
