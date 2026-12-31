// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - run log reader (not shipped)
// ----------------------------------------------------------------------------
// read-run-logs.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.35
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Summarises the script's run logs for tuning (milestone M11q; design 7.34,
 * D224). Each session of the dialog, or headless run, writes one
 * mlr-<date>-<time>-<image>.jsonl, a JSON record per line, to the folder
 * MicrolensReflectionRemoval/logs in the home folder. Run it from anywhere:
 *
 *    node tools/read-run-logs.js [folder or files] [--since YYYY-MM-DD]
 *                                [--version text] [--json]
 *    node tools/read-run-logs.js --brief <file>
 *    node tools/read-run-logs.js [folder or files] --fit-records <file or ->
 *
 * The summary: the sessions; detection; per pattern control, in how many
 * sessions it ended away from its default, its mean and median final value
 * there and how many change records it took (records of one value under
 * 10 s apart count once); per reflection group, the suggestions kept,
 * changed (with the mean distance from the suggestion) or cleared, and the
 * values set by hand where Analyse declined, with its verdict and what it
 * had measured; per telescope, how many reflections were fitted, how well
 * their light is known and what was set by hand on them (D330); the buttons;
 * the times. --fit-records writes the last fitRecord line of each session to
 * a file ("-": prints them), and nothing else of the logs: they hold no name,
 * path, date or place on the sky. --brief prints one session in a few
 * kilobytes, to paste into a prompt. Summarise() and Brief() are exported
 * for tests/node/read-run-logs.test.js.
 */

"use strict";

const fs = require( "node:fs" );
const os = require( "node:os" );
const path = require( "node:path" );

const DEFAULT_FOLDER = path.join( os.homedir(), "MicrolensReflectionRemoval", "logs" );
const SAME_CHANGE_S = 10;
const GROUPS = { amount: [ "amount" ], slope: [ "slope", "slopeAngle" ], shape: [ "bowl", "saddle", "saddleAngle" ],
                 nudge: [ "nudge" ], floor: [ "floor" ], vane: [ "vane" ], edges: [ "rim", "edge", "soft", "hole" ],
                 blur: [ "blur" ], holeSize: [ "holeSize" ] };
const PAIRS = [ "nudge", "hole" ];

// ----------------------------------------------------------------------------
// Reading
// ----------------------------------------------------------------------------

/*
 * One log: { file, name, records, bad (lines that did not parse), start,
 * end (null when the session was cut short) }.
 */
function ReadSession( file )
{
   const records = [];
   let bad = 0;
   for ( const line of fs.readFileSync( file, "utf8" ).split( /\r?\n/ ) )
   {
      if ( line.trim().length === 0 )
         continue;
      try
      {
         const r = JSON.parse( line );
         if ( r !== null && typeof r === "object" && typeof r.e === "string" )
            records.push( r );
         else
            ++bad;
      }
      catch ( x )
      {
         ++bad;
      }
   }
   const start = records.find( r => r.e === "start" ) || null;
   const ends = records.filter( r => r.e === "end" );
   return { file, name: path.basename( file ), records, bad, start, end: (ends.length > 0) ? ends[ends.length - 1] : null };
}

/*
 * The sessions of folders and files (the default folder when none), oldest
 * first; options.since (a date, YYYY-MM-DD) and options.version (a text the
 * version holds) filter.
 */
function ReadLogs( inputs, options )
{
   const o = options || {};
   const files = [];
   for ( const p of ((inputs && inputs.length > 0) ? inputs : [ DEFAULT_FOLDER ]) )
      if ( fs.existsSync( p ) && fs.statSync( p ).isDirectory() )
         files.push( ...fs.readdirSync( p ).filter( n => /^mlr-.*\.jsonl$/.test( n ) ).sort().map( n => path.join( p, n ) ) );
      else if ( fs.existsSync( p ) )
         files.push( p );
   return files.map( ReadSession ).filter( s =>
   {
      const at = (s.start !== null && typeof s.start.at === "string") ? s.start.at.slice( 0, 10 ) : "";
      if ( o.since && at < o.since )
         return false;
      return !(o.version && (s.start === null || (s.start.version + " " + (s.start.build || "")).indexOf( o.version ) < 0));
   } );
}

// ----------------------------------------------------------------------------
// The adjust, replayed
// ----------------------------------------------------------------------------

/*
 * The adjust (a parsed MLRAdjustToJSON() object) after a set of
 * [ path, from, to ]: a numeric step makes an array, to null deletes the
 * leaf and any container it leaves empty. Returns a new object.
 */
function ApplyDiff( base, set )
{
   const out = JSON.parse( JSON.stringify( base || {} ) );
   for ( const [ p, , to ] of (set || []) )
   {
      const keys = String( p ).split( "/" );
      const chain = [ out ];
      let o = out;
      for ( let i = 0; i < keys.length - 1; ++i )
      {
         if ( o[keys[i]] === undefined || o[keys[i]] === null )
         {
            if ( to === null )
               break;
            o[keys[i]] = /^[0-9]+$/.test( keys[i + 1] ) ? [] : {};
         }
         o = o[keys[i]];
         chain.push( o );
      }
      if ( chain.length !== keys.length )
         continue;
      const last = keys[keys.length - 1];
      if ( to !== null )
      {
         o[last] = JSON.parse( JSON.stringify( to ) );
         continue;
      }
      if ( Array.isArray( o ) )
         o.splice( Number( last ), 1 );
      else
         delete o[last];
      for ( let i = chain.length - 1; i > 0; --i )
      {
         const c = chain[i];
         if ( (Array.isArray( c ) ? c.length : Object.keys( c ).length) > 0 )
            break;
         if ( Array.isArray( chain[i - 1] ) )
            chain[i - 1].splice( Number( keys[i - 1] ), 1 );
         else
            delete chain[i - 1][keys[i - 1]];
      }
   }
   return out;
}

/*
 * A session replayed: { final (end.adjust, else the start's adjust with
 * every set applied), suggested: Map "S|key|group" -> { values, t } (the
 * last values a suggestion set), rows: Map "S|key" -> the last analysis
 * row }.
 */
function Replay( s )
{
   let adjust = (s.start !== null && s.start.adjust) ? s.start.adjust : {};
   const suggested = new Map;
   const rows = new Map;
   const Note = ( a, t ) =>
   {
      for ( const id of Object.keys( a.reflections || {} ) )
         for ( const key of Object.keys( a.reflections[id] ) )
         {
            const e = a.reflections[id][key];
            for ( const g of Object.keys( e.by || {} ) )
               if ( e.by[g] === "suggested" && GROUPS[g] )
                  suggested.set( id + "|" + key + "|" + g, { values: GroupValues( e, g ), t } );
         }
   };
   Note( adjust, 0 );
   for ( const r of s.records )
   {
      if ( r.e === "analysis" )
         for ( const row of (r.rows || []) )
            rows.set( row.source + "|" + row.key, row );
      if ( Array.isArray( r.set ) && r.set.length > 0 )
      {
         adjust = ApplyDiff( adjust, r.set );
         if ( r.set.some( q => /\/by\//.test( q[0] ) && q[2] === "suggested" ) )
            Note( adjust, r.t );
      }
   }
   return { final: (s.end !== null && s.end.adjust) ? s.end.adjust : adjust, suggested, rows };
}

function GroupValues( entry, g )
{
   const out = {};
   for ( const k of GROUPS[g] )
      if ( entry !== undefined && entry !== null && entry[k] !== undefined )
         out[k] = entry[k];
   return out;
}

/*
 * The mean distance of two value sets of a group (a pair as its length).
 */
function Distance( a, b, g )
{
   const d = GROUPS[g].map( k =>
   {
      const x = (a[k] !== undefined) ? a[k] : null;
      const y = (b[k] !== undefined) ? b[k] : null;
      if ( PAIRS.indexOf( k ) >= 0 )
         return Math.hypot( ((x || [ 0, 0 ])[0]) - ((y || [ 0, 0 ])[0]), ((x || [ 0, 0 ])[1]) - ((y || [ 0, 0 ])[1]) );
      return (x === null && y === null) ? null : Math.abs( (x || 0) - (y || 0) );
   } ).filter( v => v !== null );
   return (d.length > 0) ? d.reduce( ( s, v ) => s + v, 0 )/d.length : 0;
}

/*
 * What Analyse had measured for group g on a row.
 */
function Measured( row, g )
{
   if ( row === undefined || row === null )
      return null;
   const em = row.edgesMeasured;
   if ( g === "vane" && row.vaneMeasured )
      return row.vaneMeasured;
   if ( g === "edges" && em )
      return { state: em.state, values: em.values, suggested: em.suggested, refused: em.refused };
   if ( g === "amount" && em && em.amount )
      return em.amount;
   if ( g === "nudge" && em && em.place )
      return em.place;
   return { left: row.left, level: row.level, body: row.body, edge: row.edge, contrast: row.contrast };
}

// ----------------------------------------------------------------------------
// The summary
// ----------------------------------------------------------------------------

function Median( v )
{
   if ( v.length === 0 )
      return null;
   const s = v.slice().sort( ( a, b ) => a - b );
   return (s.length % 2 === 1) ? s[(s.length - 1) >> 1] : (s[s.length/2 - 1] + s[s.length/2])/2;
}

function Mean( v )
{
   return (v.length > 0) ? v.reduce( ( s, x ) => s + x, 0 )/v.length : null;
}

function Stats( v )
{
   return { count: v.length, median: Median( v ), longest: (v.length > 0) ? Math.max( ...v ) : null };
}

function Get( o, p )
{
   return p.split( "/" ).reduce( ( a, k ) => (a !== undefined && a !== null) ? a[k] : undefined, o );
}

/*
 * D330: the last fit record of each session (as applied last; those of a
 * report are no Apply), without its time in the session.
 */
function FitRecords( sessions )
{
   const out = [];
   for ( const s of sessions )
   {
      const r = s.records.filter( q => q.e === "fitRecord" && q.of !== "report" ).pop();
      if ( r !== undefined )
      {
         const c = Object.assign( {}, r );
         delete c.t;
         out.push( c );
      }
   }
   return out;
}

/*
 * The groups of values set by hand on a reflection (its set).
 */
function ByHand( set )
{
   if ( !set )
      return [];
   return Object.keys( GROUPS ).filter( g => Object.keys( GroupValues( set, g ) ).length > 0 && (set.by || {})[g] !== "suggested" );
}

/*
 * D330: the fit records by telescope (focal ratio, focal length and pixel
 * size): records, filters, reflections (and those drawn with fitted edges),
 * error (the median share its light is known to), hole, hand (reflections
 * with a value of each group set by hand), handAmount (its values).
 */
function FitsByTelescope( list )
{
   const by = new Map;
   for ( const r of list )
   {
      const o = r.optics || {};
      const key = JSON.stringify( [ (o.focalRatio > 0) ? Number( o.focalRatio.toFixed( 1 ) ) : null, (o.focalMm > 0) ? Math.round( o.focalMm ) : null, o.pitchUm || null ] );
      let t = by.get( key );
      if ( t === undefined )
         by.set( key, t = { focalRatio: o.focalRatio, focalMm: o.focalMm, pitchUm: o.pitchUm, records: 0, filters: {}, reflections: 0, fitted: 0,
                            error: [], hole: [], hand: {}, handAmount: [] } );
      ++t.records;
      t.filters[o.filter] = (t.filters[o.filter] || 0) + 1;
      for ( const p of (r.patterns || []) )
         t.hole.push( (p.stack && p.stack.hole) ? p.stack.hole[0]/p.stack.outer[0] : p.hole );
      const rows = (r.patterns || []).reduce( ( a, p ) => a.concat( p.reflections || [] ), [] ).concat( r.around || [] );
      for ( const q of rows )
      {
         ++t.reflections;
         t.fitted += (q.fit !== undefined && q.drawn !== false) ? 1 : 0;
         if ( typeof q.error === "number" )
            t.error.push( q.error );
         for ( const g of ByHand( q.set ) )
         {
            t.hand[g] = (t.hand[g] || 0) + 1;
            if ( g === "amount" )
               t.handAmount.push( q.set.amount );
         }
      }
   }
   return Array.from( by.values(), t => Object.assign( t, { error: Median( t.error ), hole: Median( t.hole ), handAmount: Median( t.handAmount ) } ) );
}

/*
 * The summary of sessions (ReadLogs()'s), as a plain object.
 */
function Summarise( sessions )
{
   const sum = {
      sessions: [], unparsable: 0, noEnd: 0,
      detection: { sessions: 0, runs: {}, failed: 0, cancelled: 0, lattices: 0, latticeZ: [], forced: 0, marked: 0, ghosts: 0,
                   searchHarder: 0, enabled: 0, disabled: 0, marks: 0, seconds: [] },
      controls: {}, other: {}, reflections: {}, fits: FitsByTelescope( FitRecords( sessions ) ), buttons: {},
      times: { detect: null, analyse: null, render: {} }
   };
   const render = {};
   const analyseSeconds = [];
   for ( const g of Object.keys( GROUPS ) )
      sum.reflections[g] = { kept: 0, changed: 0, meanDistance: null, cleared: 0, handDeclined: [], handNotAnalysed: 0, distances: [] };
   for ( const s of sessions )
   {
      const st = s.start || {};
      const last = s.records.length > 0 ? s.records[s.records.length - 1] : { t: 0 };
      const detects = s.records.filter( r => r.e === "detect" );
      const plan = detects.map( r => r.plan ).filter( p => p ).pop();
      sum.unparsable += s.bad;
      if ( s.end === null )
         ++sum.noEnd;
      sum.sessions.push( {
         name: s.name, version: st.version || null, build: st.build || null, kind: st.kind || null, image: (st.image || {}).id || null,
         filter: ((st.header || {}).FILTER !== undefined) ? st.header.FILTER : ((plan && plan.filter) ? plan.filter.name : null),
         outcome: (s.end !== null) ? s.end.outcome : "no end", seconds: (s.end !== null) ? s.end.seconds : last.t,
         records: s.records.length, unparsable: s.bad } );

      // detection
      if ( detects.length > 0 )
         ++sum.detection.sessions;
      for ( const d of detects )
      {
         sum.detection.runs[d.how] = (sum.detection.runs[d.how] || 0) + 1;
         if ( d.how === "harder" )
            ++sum.detection.searchHarder;
         if ( d.cancelled )
            ++sum.detection.cancelled;
         else if ( !d.ok )
            ++sum.detection.failed;
         if ( d.seconds > 0 )
            sum.detection.seconds.push( d.seconds );
      }
      const lastFound = s.records.filter( r => r.found ).map( r => r.found ).pop();
      if ( lastFound )
      {
         for ( const L of (lastFound.lattices || []) )
            if ( L.used !== false && (L.accepted || L.forced || L.marked) )
            {
               ++sum.detection.lattices;
               if ( typeof L.z === "number" )
                  sum.detection.latticeZ.push( L.z );
               sum.detection.forced += L.forced ? 1 : 0;
               sum.detection.marked += L.marked ? 1 : 0;
            }
         sum.detection.ghosts += (lastFound.ghosts || []).filter( g => g.accepted || g.forced ).length;
      }

      // buttons
      for ( const r of s.records.filter( q => q.e === "action" ) )
      {
         sum.buttons[r.name] = (sum.buttons[r.name] || 0) + 1;
         if ( r.name === "searchHarder" )
            ++sum.detection.searchHarder;
         // (removeAnyway, deleteSource: the logs before 1.0.6, D357)
         if ( r.name === "enableSource" || r.name === "removeAnyway" )
            ++sum.detection.enabled;
         if ( r.name === "disableSource" || r.name === "deleteSource" )
            ++sum.detection.disabled;
         if ( r.name === "marks" )
            ++sum.detection.marks;
      }

      // the pattern controls, and the other paths changed by hand
      const replay = Replay( s );
      const defaults = {};
      for ( const k of Object.keys( st.controls || {} ) )
         defaults[k] = st.controls[k][2];
      for ( const k of Object.keys( st.floor || {} ) )
         defaults["floor/" + k] = st.floor[k][2];
      const lastSet = {};
      const counted = {};
      for ( const r of s.records.filter( q => q.e === "change" ) )
         for ( const [ p ] of (r.set || []) )
         {
            if ( !(lastSet[p] !== undefined && r.t - lastSet[p] < SAME_CHANGE_S) )
               counted[p] = (counted[p] || 0) + 1;
            lastSet[p] = r.t;
         }
      for ( const k of Object.keys( defaults ) )
      {
         const c = sum.controls[k] || (sum.controls[k] = { default: defaults[k], sessions: 0, away: 0, values: [], changes: 0 });
         c.sessions += 1;
         c.changes += counted[k] || 0;
         const v = Get( replay.final, k );
         if ( v !== undefined && v !== null && v !== defaults[k] )
         {
            ++c.away;
            c.values.push( v );
         }
      }
      for ( const p of Object.keys( counted ).filter( q => defaults[q] === undefined && !/^reflections\//.test( q ) ) )
      {
         const head = p.split( "/" )[0];
         sum.other[head] = (sum.other[head] || 0) + counted[p];
      }

      // the reflections: each suggestion's fate, the values set by hand
      const reflections = replay.final.reflections || {};
      for ( const [ id3, sug ] of replay.suggested )
      {
         const [ id, key, g ] = id3.split( "|" );
         const e = (reflections[id] || {})[key];
         const mark = (e && e.by) ? e.by[g] : undefined;
         const G = sum.reflections[g];
         if ( mark === "suggested" )
            ++G.kept;
         else if ( mark === "hand" )
         {
            ++G.changed;
            G.distances.push( Distance( GroupValues( e, g ), sug.values, g ) );
         }
         else
            ++G.cleared;
      }
      for ( const id of Object.keys( reflections ) )
         for ( const key of Object.keys( reflections[id] ) )
         {
            const e = reflections[id][key];
            for ( const g of Object.keys( GROUPS ) )
            {
               const values = GroupValues( e, g );
               if ( Object.keys( values ).length === 0 || (e.by || {})[g] === "suggested" || replay.suggested.has( id + "|" + key + "|" + g ) )
                  continue;
               const row = replay.rows.get( id + "|" + key );
               const offered = row && row.suggestion && GROUPS[g].some( k => row.suggestion[k] !== undefined );
               if ( row === undefined )
                  ++sum.reflections[g].handNotAnalysed;
               else if ( !offered )
                  sum.reflections[g].handDeclined.push( { session: s.name, reflection: id + " (" + key + ")", verdict: row.verdict,
                                                          hand: values, measured: Measured( row, g ) } );
            }
         }

      // the times
      for ( const r of s.records.filter( q => q.e === "analysis" && q.seconds > 0 ) )
         analyseSeconds.push( r.seconds );
      for ( const k of Object.keys( (s.end && s.end.latency) || {} ) )
      {
         const q = s.end.latency[k];
         const a = render[k] || (render[k] = { count: 0, medians: [], longest: 0 });
         a.count += q.count || 0;
         a.medians.push( q.median );
         a.longest = Math.max( a.longest, q.longest || 0 );
      }
   }
   for ( const k of Object.keys( sum.controls ) )
   {
      const c = sum.controls[k];
      c.mean = Mean( c.values.filter( v => typeof v === "number" ) );
      c.median = Median( c.values.filter( v => typeof v === "number" ) );
   }
   for ( const g of Object.keys( sum.reflections ) )
   {
      const G = sum.reflections[g];
      G.meanDistance = Mean( G.distances );
      delete G.distances;
   }
   sum.detection.latticeZ = Stats( sum.detection.latticeZ );
   sum.detection.seconds = Stats( sum.detection.seconds );
   sum.times.detect = sum.detection.seconds;
   sum.times.analyse = Stats( analyseSeconds );
   for ( const k of Object.keys( render ).sort() )
      sum.times.render[k] = { count: render[k].count, median: Median( render[k].medians ), longest: render[k].longest };
   return sum;
}

// ----------------------------------------------------------------------------
// Text
// ----------------------------------------------------------------------------

function N( v )
{
   if ( v === undefined || v === null )
      return "-";
   if ( typeof v !== "number" )
      return JSON.stringify( v );
   return Number.isInteger( v ) ? String( v ) : String( Number( v.toPrecision( 4 ) ) );
}

function Compact( v )
{
   return JSON.stringify( v, ( k, x ) => (typeof x === "number" && !Number.isInteger( x )) ? Number( x.toPrecision( 4 ) ) : x );
}

/*
 * The summary as text, in the sections of design 7.34.
 */
function Format( sum )
{
   const L = [];
   L.push( "Sessions: " + sum.sessions.length + (sum.noEnd > 0 ? " (" + sum.noEnd + " with no end: cut short)" : "") +
           (sum.unparsable > 0 ? "; " + sum.unparsable + " unparsable lines skipped" : "") );
   for ( const s of sum.sessions )
      L.push( "   " + s.name + "  " + s.version + (s.build ? " (" + s.build + ")" : "") + "  " + (s.kind || "") + "  " + s.image + "  " + (s.filter !== null ? s.filter : "-") +
              "  " + s.outcome + "  " + N( s.seconds ) + " s  " + s.records + " records" );
   const d = sum.detection;
   L.push( "", "Detection: " + d.sessions + " sessions; runs " + Compact( d.runs ) + "; failed " + d.failed + ", cancelled " +
           d.cancelled );
   L.push( "   patterns removed " + d.lattices + " (z median " + N( d.latticeZ.median ) + "), forced " + d.forced + ", marked " +
           d.marked + "; ghosts " + d.ghosts + "; Search harder " + d.searchHarder + ", sources enabled by hand " + d.enabled + ", disabled " + d.disabled +
           ", marks fitted " + d.marks );
   L.push( "", "Pattern controls (sessions away from the default / sessions; mean, median there; change records):" );
   for ( const k of Object.keys( sum.controls ) )
   {
      const c = sum.controls[k];
      if ( c.away === 0 && c.changes === 0 )
         continue;
      L.push( "   " + k + " (default " + N( c.default ) + "): " + c.away + "/" + c.sessions + "; mean " + N( c.mean ) + ", median " +
              N( c.median ) + "; " + c.changes + " changes" );
   }
   if ( Object.keys( sum.other ).length > 0 )
      L.push( "   other values changed (change records): " + Compact( sum.other ) );
   L.push( "", "Reflections (per group: suggestion kept / changed (mean distance) / cleared; set by hand where Analyse declined):" );
   for ( const g of Object.keys( sum.reflections ) )
   {
      const G = sum.reflections[g];
      if ( G.kept + G.changed + G.cleared + G.handDeclined.length + G.handNotAnalysed === 0 )
         continue;
      L.push( "   " + g + ": kept " + G.kept + ", changed " + G.changed + (G.changed > 0 ? " (" + N( G.meanDistance ) + ")" : "") +
              ", cleared " + G.cleared + "; by hand where declined " + G.handDeclined.length + ", by hand not analysed " +
              G.handNotAnalysed );
      for ( const h of G.handDeclined )
         L.push( "      " + h.session + " " + h.reflection + ": " + h.verdict + "; hand " + Compact( h.hand ) + "; measured " +
                 Compact( h.measured ) );
   }
   if ( sum.fits.length > 0 )
   {
      L.push( "", "Fits by telescope (the last Apply of each session):" );
      for ( const t of sum.fits )
         L.push( "   f/" + N( t.focalRatio ) + ", " + N( t.focalMm ) + " mm, " + N( t.pitchUm ) + " um: " + t.records + " (" + Compact( t.filters ) + "); hole " +
                 N( t.hole ) + "; " + t.reflections + " reflections, " + t.fitted + " with fitted edges, light known to " + N( t.error ) +
                 "; by hand " + Compact( t.hand ) + (t.handAmount !== null ? ", amount median " + N( t.handAmount ) : "") );
   }
   L.push( "", "Buttons: " + (Object.keys( sum.buttons ).length > 0 ? Compact( sum.buttons ) : "none") );
   const t = sum.times;
   L.push( "", "Times (s): detect " + Compact( t.detect ) + "; Analyse " + Compact( t.analyse ) );
   for ( const k of Object.keys( t.render ) )
      L.push( "   render " + k + ": " + t.render[k].count + ", median of sessions " + N( t.render[k].median ) + ", longest " +
              N( t.render[k].longest ) );
   return L.join( "\n" );
}

/*
 * What a detection, or a button that rebuilt the result, found: a line per
 * source, lattice and ghost removed (the other ghost edges counted).
 */
function FoundLines( found )
{
   const L = [];
   for ( const q of (found.sources || []) )
      L.push( "   source " + q.id + " at " + N( q.x ) + ", " + N( q.y ) + " (" + q.method + (q.saturated ? ", saturated" : "") + ")" );
   // M11r: a lattice of no source (a candidate not accepted, or refused) has
   // no source in its record (null fields are left out of the line): it was
   // never used, not replaced; its pattern centre tells it from the others
   const Owner = q => (q.source !== undefined && q.source !== null) ? " of " + q.source + (q.used === false ? " (replaced)" : "") :
                      " (no source" + (Array.isArray( q.centre ) ? "; centre " + N( q.centre[0] ) + ", " + N( q.centre[1] ) : "") + ")";
   for ( const q of (found.lattices || []) )
      L.push( "   lattice " + q.id + Owner( q ) + ": " +
              (q.accepted ? "accepted" : "not accepted") + (q.forced ? ", forced" : "") + (q.marked ? ", marked" : "") +
              (q.refused ? ", refused " + q.refused : "") + "; z " + N( q.z ) + ", K " + N( q.K ) + ", R " + N( q.discRadius ) +
              ", epsilon " + N( q.epsilon ) + (q.vanes ? ", vanes " + Compact( q.vanes.anglesDeg ) : "") );
   // the ghosts removed or chosen; the other edges tried, as a count
   const ghosts = found.ghosts || [];
   const shown = ghosts.filter( q => q.accepted || q.selected || q.forced );
   for ( const q of shown )
      L.push( "   ghost " + q.id + ": R0 " + N( q.R0 ) + ", edge z " + N( q.edgeZ ) + (q.accepted ? ", accepted" : "") +
              (q.selected ? ", selected" : "") + (q.forced ? ", forced" : "") );
   if ( ghosts.length > shown.length )
      L.push( "   " + (ghosts.length - shown.length) + " other ghost edges tried, not accepted" );
   for ( const q of (found.noSource || []) )
      L.push( "   no source at " + Compact( q.star ) + ": z " + N( q.z ) + ", " + q.state );
   for ( const q of (found.warnings || []) )
      L.push( "   warning: " + q );
   return L;
}

/*
 * One session as a page of text, for a prompt: the image, what was found,
 * each Analyse one line per reflection, the changes merged per value with
 * first and last, the buttons, Apply, the end.
 */
function Brief( s )
{
   const L = [];
   const st = s.start || {};
   const im = st.image || {};
   L.push( "Run log " + s.name + ": " + (st.version || "?") + (st.build ? " (" + st.build + ")" : "") + ", PixInsight " + (st.pi || "?") + ", " + (st.kind || "?") +
           ", " + (st.at || "?") + (s.bad > 0 ? "; " + s.bad + " unparsable lines" : "") );
   L.push( "Image " + im.id + " " + im.width + " x " + im.height + " x " + im.channels +
           (im.file ? " (" + path.basename( String( im.file ).replace( /\\/g, "/" ) ) + ")" : "") +
           (im.preview ? " preview " + Compact( im.preview ) : "") + "; header " + Compact( st.header || {} ) );
   if ( st.adjust )
      L.push( "Started from " + Compact( st.adjust ) );
   const merged = new Map;
   for ( const r of s.records )
   {
      const at = "t " + N( r.t );
      if ( r.e === "detect" )
      {
         L.push( "Detect (" + r.how + ", " + at + "): " + (r.ok ? "ok" : (r.cancelled ? "cancelled" : "failed")) + ", " + N( r.seconds ) +
                 " s" + (r.problems ? "; " + r.problems.join( "; " ) : "") );
         if ( r.settings )
            L.push( "   settings " + Compact( r.settings ) );
         if ( r.plan )
            L.push( "   plan filter " + Compact( r.plan.filter ) + ", factor " + N( r.plan.factor ) +
                    (r.plan.seeds ? ", seeds " + Compact( r.plan.seeds ) : "") );
      }
      else if ( r.e === "action" )
         L.push( "Action " + r.name + " (" + at + ")" + (r.info ? " " + Compact( r.info ) : "") + (r.cancelled ? " cancelled" : "") +
                 (r.set ? ", " + r.set.length + " values" : "") + (r.found ? "; found again:" : "") );
      if ( r.found )
         L.push( ...FoundLines( r.found ) );
      else if ( r.e === "analysis" )
      {
         L.push( "Analyse (" + at + (r.finely ? ", finely" : "") + "): " + N( r.seconds ) + " s" + (r.cancelled ? ", cancelled" : "") +
                 (r.applied ? "; applied " + Compact( r.applied ) : "") );
         for ( const q of (r.summary || []) )
            L.push( "   " + q );
         for ( const w of (r.rows || []) )
            L.push( "   " + (w.label || w.source + " (" + w.key + ")") + ": " + w.verdict + (w.stale ? " stale" : "") + "; left " + N( w.left ) +
                    ", level " + N( w.level ) + ", contrast " + N( w.contrast ) + (w.suggestion ? "; suggests " + Compact( w.suggestion ) : "") +
                    (w.vaneMeasured ? "; vane " + N( w.vaneMeasured.value ) + " (" + w.vaneMeasured.why + ")" : "") +
                    (w.edgesMeasured ? "; edges " + w.edgesMeasured.state : "") );
      }
      else if ( r.e === "apply" )
         L.push( "Apply (" + at + "): " + (r.ok ? "ok" : "failed " + Compact( r.problems || [] )) + ", " + r.mode + ", " + N( r.seconds ) +
                 " s" + (r.removal ? "; " + Compact( r.removal ) : "") );
      else if ( r.e === "fitRecord" )
      {
         const One = q => (q.o !== undefined ? "(" + q.o + ")" : "(0,0) " + N( q.R ) + " px") + (q.drawn === false ? " not drawn so" : "") +
                          (q.error !== undefined ? " +-" + N( q.error ) : "") + (q.set ? " " + Compact( q.set ) : "");
         const Told = q => q.drawn !== undefined || q.error !== undefined || q.set;
         for ( const p of (r.patterns || []) )
            L.push( "Fit of " + p.source + (p.surface === 2 ? " b" : "") + ": z " + N( p.z ) + ", R " + N( p.R ) + ", hole " + N( p.hole ) + "; " +
                    (p.reflections || []).length + " reflections" + ((p.reflections || []).some( Told ) ? ": " + p.reflections.filter( Told ).map( One ).join( ", " ) : "") );
         if ( (r.around || []).length > 0 )
            L.push( "Around the star: " + r.around.map( One ).join( ", " ) );
      }
      else if ( r.e === "note" )
         L.push( "Note by " + r.by + " (" + at + "): " + r.text );
      // (D449; what the window said and the steps are in the file)
      if ( r.error )
         L.push( "ERROR (" + at + ") " + (r.where || r.name || r.e) + ": " + r.error + ((r.trace || []).length > 0 ? " at " + r.trace.slice( 0, 4 ).join( " < " ) : "") );
      for ( const [ p, from, to ] of (Array.isArray( r.set ) ? r.set : []) )
      {
         const m = merged.get( p ) || { from, records: 0, t0: r.t, by: [] };
         m.to = to;
         m.t1 = r.t;
         ++m.records;
         const by = (r.e === "change") ? "hand" : (r.e === "action" ? r.name : r.e);
         if ( m.by.indexOf( by ) < 0 )
            m.by.push( by );
         merged.set( p, m );
      }
   }
   if ( merged.size > 0 )
   {
      L.push( "Values changed (first -> last; records; by):" );
      for ( const [ p, m ] of merged )
         L.push( "   " + p + ": " + Compact( m.from ) + " -> " + Compact( m.to ) + "; " + m.records + "; " + m.by.join( ", " ) +
                 (JSON.stringify( m.from ) === JSON.stringify( m.to ) ? " (back where it was)" : "") );
   }
   if ( s.end !== null )
   {
      const e = s.end;
      L.push( "End (t " + N( e.t ) + "): " + e.outcome + (e.during ? " during " + e.during : "") + ", " + N( e.seconds ) + " s" +
              (e.analysisCurrent !== undefined ? ", analysis current " + e.analysisCurrent : "") + "; counts " + Compact( e.counts || {} ) );
      if ( e.display )
         L.push( "   display " + Compact( e.display ) );
      if ( e.latency )
         L.push( "   renders " + Compact( e.latency ) );
      L.push( "   adjust " + Compact( e.adjust || e.state || {} ) );
   }
   else
   {
      const step = s.records.filter( r => r.e === "step" ).pop();
      L.push( "No end record: the session was cut short" + ((step !== undefined && step === s.records[s.records.length - 1]) ?
              " during \"" + step.name + "\"" + (step.step ? " (" + step.step + ")" : "") : "") + "." );
   }
   return L.join( "\n" );
}

// ----------------------------------------------------------------------------
// The command line
// ----------------------------------------------------------------------------

function Main()
{
   const args = process.argv.slice( 2 );
   const inputs = [];
   const o = {};
   let brief = null;
   let json = false;
   let fits = null;
   for ( let i = 0; i < args.length; ++i )
      if ( args[i] === "--since" )
         o.since = args[++i];
      else if ( args[i] === "--version" )
         o.version = args[++i];
      else if ( args[i] === "--brief" )
         brief = args[++i];
      else if ( args[i] === "--fit-records" )
         fits = args[++i] || "-";
      else if ( args[i] === "--json" )
         json = true;
      else
         inputs.push( args[i] );
   if ( brief !== null )
   {
      const file = (fs.existsSync( brief ) || inputs.length === 0) ? brief : path.join( inputs[0], brief );
      const target = fs.existsSync( file ) ? file : path.join( DEFAULT_FOLDER, brief );
      if ( !fs.existsSync( target ) )
      {
         console.log( "no such log: " + brief );
         process.exitCode = 1;
         return;
      }
      console.log( Brief( ReadSession( target ) ) );
      return;
   }
   if ( inputs.length === 0 && !fs.existsSync( DEFAULT_FOLDER ) )
   {
      console.log( "no logs: " + DEFAULT_FOLDER + " does not exist (the script makes it when it first runs)" );
      return;
   }
   const sessions = ReadLogs( inputs, o );
   if ( fits !== null )
   {
      const text = FitRecords( sessions ).map( r => JSON.stringify( r ) + "\n" ).join( "" );
      if ( fits === "-" )
         process.stdout.write( text );
      else
      {
         fs.writeFileSync( fits, text );
         console.log( text.split( "\n" ).length - 1 + " fit records written to " + fits );
      }
      return;
   }
   const sum = Summarise( sessions );
   console.log( json ? JSON.stringify( sum, null, 1 ) : Format( sum ) );
}

module.exports = { DEFAULT_FOLDER, ReadSession, ReadLogs, ApplyDiff, Replay, FitRecords, Summarise, Format, Brief };

if ( require.main === module )
   Main();

// ----------------------------------------------------------------------------
// EOF read-run-logs.js - Released 2026-12-30
// ----------------------------------------------------------------------------
