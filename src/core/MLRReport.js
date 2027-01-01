// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRReport.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.44
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * "Report a problem" (design 7.101; D447 to D452): what the one file holds
 * that a user attaches to a message, made from plain values. The files, the
 * window's picture and the pixels are pi/MLRReportFile.js's.
 *
 * - MLRReportCleaner(): the folders, the account's and the computer's name
 *   taken out of texts and run logs: what is attached to an issue on GitHub
 *   can be seen by everyone;
 * - MLRReportSummary(): one text to read first: what the user wrote, the
 *   computer, the image, the errors with their places in the code, what
 *   happened step by step and what the window said;
 * - MLRReportCopy(): of the image what the detection reads: of every 8 x 8
 *   pixels the mean, the 25th percentile and the scatter, and small pieces of
 *   the image itself about its brightest stars. tools/read-report.js makes an
 *   image of it again in which the detection finds the same pattern (R88). A
 *   plainly reduced image does not do that: the fit reads the percentile, not
 *   the mean, to be blind to small stars;
 * - MLRReportZip(): the files as one zip, stored as they are.
 */

#ifndef __MLRReport_js
#define __MLRReport_js

#include "MLRRunRecord.js"

#define MLR_REPORT_FORMAT         1
#define MLR_REPORT_LINES_FIRST    30          // of a long session the summary tells the first lines ...
#define MLR_REPORT_LINES_LAST     170         // ... and the last ones
#define MLR_REPORT_TEXT_MOST      1500        // characters of one text in the summary (whole in the log)
#define MLR_REPORT_BYTES          25000000    // the whole file at most (GitHub takes 25 MB)
#define MLR_REPORT_CELL           8           // the copy's cells, pixels: the maps' own
#define MLR_REPORT_PIECE          384         // the piece about the brightest place, and the small ones, pixels a side
#define MLR_REPORT_PIECE_SMALL    96
#define MLR_REPORT_PIECES         49          // of a grey image, and of a colour image
#define MLR_REPORT_PIECES_COLOUR  25
#define MLR_REPORT_PIECE_CELLS    60000       // the brightest cells the pieces are chosen among

// ----------------------------------------------------------------------------
// Names and folders taken out
// ----------------------------------------------------------------------------

/*
 * A function that takes out of a text every folder of a path (the file's name
 * stays) and the names given: names { user, computer }. An address on the
 * network (https:...) stays.
 */
function MLRReportCleaner( names )
{
   const o = names || {};
   const own = [];
   for ( const [ name, put ] of [ [ o.user, "<user>" ], [ o.computer, "<computer>" ] ] )
      if ( typeof name === "string" && name.length >= 3 )
         own.push( [ new RegExp( "(^|[^A-Za-z0-9])" + name.replace( /[.*+?^${}()|[\]\\]/g, "\\$&" ) + "(?![A-Za-z0-9])", "gi" ), put ] );
   return text =>
   {
      let t = MLRRunRecordNoFolders( text );
      for ( const [ pattern, put ] of own )
         t = t.replace( pattern, "$1" + put );
      return t;
   };
}

/*
 * Every text in a value cleaned.
 */
function MLRReportCleanValue( v, clean )
{
   if ( typeof v === "string" )
      return clean( v );
   if ( Array.isArray( v ) )
      return v.map( x => MLRReportCleanValue( x, clean ) );
   if ( v !== null && typeof v === "object" )
   {
      const out = {};
      for ( const k of Object.keys( v ) )
         out[k] = MLRReportCleanValue( v[k], clean );
      return out;
   }
   return v;
}

/*
 * The records of a run log's text, cleaned: { records, bad (lines that could
 * not be read, left out) }.
 */
function MLRReportReadLog( text, clean )
{
   const records = [];
   let bad = 0;
   for ( const line of String( text ).split( "\n" ) )
   {
      if ( line.trim().length === 0 )
         continue;
      try
      {
         const r = JSON.parse( line );
         if ( r !== null && typeof r === "object" && typeof r.e === "string" )
            records.push( MLRReportCleanValue( r, clean ) );
         else
            ++bad;
      }
      catch ( x )
      {
         ++bad;
      }
   }
   return { records, bad };
}

function MLRReportLogText( records )
{
   return records.map( r => JSON.stringify( r ).replace( /[\u007f-\uffff]/g, c => "\\u" + ("000" + c.charCodeAt( 0 ).toString( 16 )).slice( -4 ) ) )
                 .join( "\n" ) + "\n";
}

// ----------------------------------------------------------------------------
// The summary
// ----------------------------------------------------------------------------

function MLRReportNumber( v )
{
   return (typeof v === "number") ? String( Number( v.toPrecision( 4 ) ) ) : String( v );
}

/*
 * A value in a few words: { a: 1, b: [ 2, 3 ] } as "a 1, b 2 3"; what is nested
 * deeper as JSON, cut.
 */
function MLRReportBrief( v, most )
{
   if ( v === null || v === undefined )
      return "none";
   if ( typeof v !== "object" )
      return MLRReportNumber( v );
   if ( Array.isArray( v ) && v.every( x => x === null || typeof x !== "object" ) )
      return v.map( MLRReportNumber ).join( " " );
   const text = Array.isArray( v ) ? JSON.stringify( v ) : Object.keys( v ).filter( k => v[k] !== undefined ).map( k => k + " " +
      ((v[k] !== null && typeof v[k] === "object" && !(Array.isArray( v[k] ) && v[k].every( x => x === null || typeof x !== "object" ))) ?
         JSON.stringify( v[k] ) : MLRReportBrief( v[k] )) ).join( ", " );
   const n = (most > 0) ? most : 300;
   return (text.length > n) ? text.substring( 0, n ) + " ..." : text;
}

/*
 * What was found, in one line.
 */
function MLRReportFound( f )
{
   if ( f === null || f === undefined )
      return "";
   const used = (f.lattices || []).filter( L => L.used !== false && (L.accepted || L.forced || L.marked) );
   const parts = [ (f.sources || []).length + " sources", used.length + " patterns used" + ((used.length > 0) ? " (" + used.map( L =>
      L.id + " z " + MLRReportNumber( L.z || 0 ) + ", radius " + MLRReportNumber( L.discRadius || 0 ) + " px" + (L.forced ? ", forced" : "") + (L.marked ? ", by hand" : "") ).join( "; " ) + ")" : "") ];
   const left = (f.lattices || []).filter( L => used.indexOf( L ) < 0 );
   if ( left.length > 0 )
      parts.push( left.length + " not used (" + left.map( L => L.id + " z " + MLRReportNumber( L.z || 0 ) + (L.refused ? ", " + L.refused : "") ).join( "; " ) + ")" );
   if ( (f.noSource || []).length > 0 )
      parts.push( "without a pattern: " + f.noSource.map( e => "z " + MLRReportNumber( e.z || 0 ) + " " + (e.state || "") ).join( "; " ) );
   return parts.join( ", " ) + (((f.warnings || []).length > 0) ? ". Warnings: " + f.warnings.join( " | " ) : "");
}

/*
 * A record in one line of the summary's story, or null for one it leaves out.
 */
function MLRReportLine( r )
{
   const Fault = () => (r.error !== undefined) ? " ERROR " + r.error : "";
   const Seconds = () => (r.seconds > 0) ? " (" + MLRReportNumber( r.seconds ) + " s)" : "";
   const Set = () => (Array.isArray( r.set ) && r.set.length > 0) ?
      ": " + r.set.slice( 0, 6 ).map( q => q[0] + " " + MLRReportBrief( q[1], 60 ) + " -> " + MLRReportBrief( q[2], 60 ) ).join( ", " ) + ((r.set.length > 6) ? ", " + (r.set.length - 6) + " more" : "") : "";
   switch ( r.e )
   {
   case "start":
      return "started";
   case "step":
      return "begins: " + r.name + (r.step ? " (" + r.step + ")" : "");
   case "detect":
      return "detection (" + r.how + ") " + (r.cancelled ? "cancelled" : (r.ok ? "done" : "FAILED")) + Seconds() + Fault() +
             (Array.isArray( r.problems ) ? " " + r.problems.join( "; " ) : "") + (r.found ? ": " + MLRReportFound( r.found ) : "");
   case "action":
      return r.name + (r.cancelled ? " cancelled" : "") + Seconds() + Fault() + (r.info ? ": " + MLRReportBrief( r.info ) : "") + Set() +
             (r.found ? "; now " + MLRReportFound( r.found ) : "");
   case "change":
      return "changed" + Set();
   case "analysis":
      return "analysis" + Seconds() + Fault() + ", " + (r.rows || []).length + " reflections" + Set();
   case "apply":
      return "Apply " + (r.ok ? "written" : "FAILED") + Seconds() + (Array.isArray( r.problems ) ? " " + r.problems.join( "; " ) : "");
   case "note":
      return ((r.by === "user") ? "the user's note: " : "the log: ") + r.text;
   case "said":
      return "the window" + (r.in ? " (" + r.in + ")" : "") + ": " + r.text.split( "\n" )[0];
   case "error":
      return "ERROR in " + r.where + ": " + r.error ;
   case "end":
      return "ended: " + r.outcome + (r.during ? " during " + r.during : "") + Fault();
   default:
      return null;
   }
}

/*
 * What a log without an end was doing last: a session that PixInsight ended.
 */
function MLRReportUnfinished( records )
{
   if ( records.length === 0 || records.some( r => r.e === "end" ) )
      return "";
   const last = records[records.length - 1];
   return "It has no end: PixInsight or the computer stopped while it was open" +
          ((last.e === "step") ? ", during \"" + last.name + "\"" + (last.step ? " (" + last.step + ")" : "") : ", some time after \"" + (MLRReportLine( last ) || last.e).substring( 0, 80 ) + "\"") + ".";
}

/*
 * The errors of a log, the same one once: [ { r (its first record), text (where,
 * what, how often), trace } ].
 */
function MLRReportErrors( records )
{
   const out = [];
   for ( const r of records.filter( v => v.error !== undefined ) )
   {
      const text = (r.where || r.name || r.e) + ": " + r.error;
      const same = out.find( q => q.what === text );
      if ( same !== undefined )
         ++same.times;
      else
         out.push( { r, what: text, times: 1, trace: r.trace || [] } );
   }
   return out.map( q => ( { r: q.r, text: q.what + ((q.times > 1) ? " (" + q.times + " times)" : ""), trace: q.trace } ) );
}

/*
 * The text of summary.txt. o: script (the window's name), version, build, at
 * (local time, a text), words (the user's), records (this session's, cleaned),
 * others ([ { name, records, bad } ], cleaned), files ([ { name, what } ]).
 */
function MLRReportSummary( o )
{
   const Cut = t => (t.length > MLR_REPORT_TEXT_MOST) ? t.substring( 0, MLR_REPORT_TEXT_MOST ) + " ... (whole in the log)" : t;
   const out = [ "PROBLEM REPORT (format " + MLR_REPORT_FORMAT + ")", o.script + ", version " + o.version + (o.build ? ", build " + o.build : "") + ", made " + o.at, "" ];
   const Title = t => out.push( "", t, "-".repeat( t.length ) );
   out.pop();
   Title( "What the user wrote" );
   out.push( (String( o.words || "" ).trim().length > 0) ? String( o.words ).trim() : "(nothing)" );

   const start = o.records.find( r => r.e === "start" ) || {};
   Title( "The computer" );
   out.push( "PixInsight " + (start.pi || "?") + ", " + MLRReportBrief( start.computer || { platform: start.platform } ) );
   if ( start.tools !== undefined )
      out.push( "Star removal tools: " + ((start.tools.length > 0) ? start.tools.join( ", " ) : "none") );

   // (MLR Compare has no image of its own: its images are in how it was set)
   if ( start.image !== undefined || start.header !== undefined )
      Title( "The image" );
   if ( start.image !== undefined )
      out.push( MLRReportBrief( start.image ) );
   if ( start.header !== undefined )
      out.push( "Header: " + MLRReportBrief( start.header, 1200 ) );
   if ( start.pixels !== undefined )
      start.pixels.forEach( ( p, c ) => out.push( "Values, channel " + c + ": " + MLRReportBrief( p ) ) );
   if ( start.history !== undefined )
      out.push( "Steps in its history: " + start.history.join( ", " ) );
   const seen = o.records.filter( r => r.e === "detect" ).pop();
   if ( seen !== undefined && seen.settings !== undefined )
      out.push( "Set in step 1: " + MLRReportBrief( seen.settings, 600 ) );
   if ( seen !== undefined && seen.plan !== undefined )
      out.push( "As the script understood it: " + MLRReportBrief( Object.assign( {}, seen.plan, { from: undefined, ready: undefined } ), 900 ) );

   Title( "Errors" );
   const errors = MLRReportErrors( o.records );
   out.push( ...((errors.length > 0) ? [].concat( ...errors.map( q => [ "t " + MLRReportNumber( q.r.t ) + " s, " + q.text ].concat( q.trace.map( p => "      at " + p ) ) ) ) : [ "none" ]) );

   Title( "What the window said last" );
   const places = o.records.filter( r => r.e === "said" ).map( r => r.in || "" );
   for ( const place of places.filter( ( p, k ) => places.indexOf( p ) === k ) )
      out.push( ((place.length > 0) ? place + ": " : "") + Cut( o.records.filter( r => r.e === "said" && (r.in || "") === place ).pop().text ) );
   if ( places.length === 0 )
      out.push( "(nothing)" );

   const state = o.records.filter( r => r.e === "state" ).pop();
   if ( state !== undefined )
   {
      Title( "How it was set then" );
      for ( const k of Object.keys( state.state ) )
         out.push( k + ": " + MLRReportBrief( state.state[k], 1200 ) );
   }

   Title( "What happened (seconds from the start)" );
   // (what the window said was written with the record after it: by its own time)
   const inOrder = o.records.map( ( r, k ) => [ r, k ] ).sort( ( a, b ) => ((a[0].t || 0) - (b[0].t || 0)) || (a[1] - b[1]) ).map( q => q[0] );
   const lines = inOrder.map( r => [ r.t, MLRReportLine( r ) ] ).filter( q => q[1] !== null )
                          .map( q => ("       " + Number( q[0] || 0 ).toFixed( 1 )).slice( -8 ) + "  " + q[1].replace( /\s*\n\s*/g, " | " ).substring( 0, 700 ) );
   if ( lines.length > MLR_REPORT_LINES_FIRST + MLR_REPORT_LINES_LAST )
      lines.splice( MLR_REPORT_LINES_FIRST, lines.length - MLR_REPORT_LINES_FIRST - MLR_REPORT_LINES_LAST, "          ... (more in the log)" );
   out.push( ...lines );

   if ( o.others.length > 0 )
      Title( "Earlier sessions in this file" );
   for ( const q of o.others )
   {
      const s = q.records.find( r => r.e === "start" ) || {};
      const end = q.records.find( r => r.e === "end" );
      out.push( q.name + ": " + (s.at || "") + ", version " + (s.version || "?") + ", " + (s.kind || "") + ", " + ((s.image || {}).id || "no image") +
                ((end !== undefined) ? ", " + end.outcome : "") + ((q.bad > 0) ? ", " + q.bad + " lines could not be read" : "") + ". " + MLRReportUnfinished( q.records ) );
      for ( const e of MLRReportErrors( q.records ) )
         out.push( "   ERROR, " + e.text, ...e.trace.slice( 0, 5 ).map( p => "      at " + p ) );
   }

   Title( "The files" );
   for ( const f of o.files )
      out.push( f.name + ": " + f.what );
   out.push( "", "For the maintainer: node tools/read-report.js <this zip>", "" );
   return out.join( "\n" );
}

// ----------------------------------------------------------------------------
// The copy of the image
// ----------------------------------------------------------------------------

/*
 * The cells' side: the maps' own 8 px (MLR_REPORT_CELL), and twice, three times
 * ... that only where the copy would be larger than most bytes.
 */
function MLRReportCell( width, height, channels, most )
{
   let k = MLR_REPORT_CELL;
   while ( MLRReportCopyBytes( width, height, channels, k ) > most )
      k += MLR_REPORT_CELL;
   return k;
}

function MLRReportCopyBytes( width, height, channels, k )
{
   return channels*(6*Math.ceil( width/k )*Math.ceil( height/k ) +
                    4*(MLR_REPORT_PIECE*MLR_REPORT_PIECE + (MLRReportPieces( channels ) - 1)*MLR_REPORT_PIECE_SMALL*MLR_REPORT_PIECE_SMALL));
}

/*
 * How many pieces of the image itself go along: the bright stars, from which
 * the detection reads where the light is saturated and whether there are stars.
 */
function MLRReportPieces( channels )
{
   return (channels > 1) ? MLR_REPORT_PIECES_COLOUR : MLR_REPORT_PIECES;
}

/*
 * A plane of cell values in 16 bits each, fine near the sky and coarser in the
 * light: { lo, soft, top, codes }; the value is lo + soft*(exp( top*code/65535 )
 * - 1), exact to a small part of the image's grain.
 */
function MLRReportCode( plane )
{
   const v = Float32Array.from( plane, x => (x === x) ? x : 0 ).sort();
   const n = v.length;
   const lo = v[0];
   const middle = v[n >> 1];
   const spread = 1.4826*Float32Array.from( v, x => Math.abs( x - middle ) ).sort()[n >> 1];
   const soft = Math.max( middle - lo, 20*spread, 1e-9 );
   const top = Math.log( (v[n - 1] - lo)/soft + 1 );
   const codes = new Uint16Array( n );
   if ( top > 0 )
      for ( let i = 0; i < n; ++i )
         codes[i] = Math.max( 0, Math.min( 65535, Math.round( 65535*Math.log( Math.max( 0, plane[i] - lo )/soft + 1 )/top ) ) );
   return { lo, soft, top, codes };
}

/*
 * Where the pieces lie: [ { x, y, size } ], a large one about the brightest cell
 * and small ones about the brightest others, apart from each other. means: the
 * channels' cell means (w x h cells of k px).
 */
function MLRReportPiecePlaces( means, w, h, k, width, height )
{
   const sum = new Float32Array( w*h );
   for ( const a of means )
      for ( let i = 0; i < sum.length; ++i )
         sum[i] += a[i];
   const least = Float32Array.from( sum ).sort()[Math.max( 0, sum.length - MLR_REPORT_PIECE_CELLS )];
   const order = [];
   for ( let i = 0; i < sum.length; ++i )
      if ( sum[i] >= least && order.length < 2*MLR_REPORT_PIECE_CELLS )
         order.push( i );
   order.sort( ( a, b ) => (sum[b] - sum[a]) || (a - b) );
   const out = [];
   const at = [];
   for ( const q of order )
   {
      if ( out.length >= MLRReportPieces( means.length ) )
         break;
      const x = k*(q % w + 0.5);
      const y = k*(Math.floor( q/w ) + 0.5);
      if ( at.some( p => Math.abs( p[0] - x ) < p[2] && Math.abs( p[1] - y ) < p[2] ) )
         continue;
      const size = Math.min( width, height, (out.length === 0) ? MLR_REPORT_PIECE : MLR_REPORT_PIECE_SMALL );
      at.push( [ x, y, (out.length === 0) ? 160 : 64 ] );
      // (whole cells: a cell that is partly a piece would have another mean)
      const At = ( v, room ) => k*Math.floor( Math.max( 0, Math.min( room - size, v - size/2 + k/2 ) )/k );
      out.push( { x: At( x, width ), y: At( y, height ), size } );
   }
   return out;
}

/*
 * The copy's file: a line of JSON (head, with cell, planes, pieces, maxima),
 * then for every channel the codes of its mean, its 25th percentile and its
 * scatter (16 bits), then for every piece its channels (32-bit floating point),
 * all little-endian. head: width, height, channels, keywords, properties,
 * history; planes: MLRReportCode()'s; pieces: { x, y, size, data (a channel
 * each) }.
 */
function MLRReportCopy( head, cell, planes, pieces, maxima )
{
   const line = MLRReportBytes( JSON.stringify( Object.assign( { format: MLR_REPORT_FORMAT, cell, planes: planes.map( p => ( { lo: p.lo, soft: p.soft, top: p.top } ) ),
                                                                 pieces: pieces.map( p => ( { x: p.x, y: p.y, size: p.size } ) ), maxima }, head ) ) + "\n" );
   const parts = [ line ].concat( planes.map( p => new Uint8Array( p.codes.buffer, p.codes.byteOffset, p.codes.byteLength ) ) );
   for ( const p of pieces )
      for ( const a of p.data )
         parts.push( new Uint8Array( a.buffer, a.byteOffset, a.byteLength ) );
   const out = new Uint8Array( parts.reduce( ( n, p ) => n + p.length, 0 ) );
   let at = 0;
   for ( const p of parts )
   {
      out.set( p, at );
      at += p.length;
   }
   return out;
}

// ----------------------------------------------------------------------------
// The zip
// ----------------------------------------------------------------------------

var MLR_REPORT_CRC = (function()
{
   const t = new Uint32Array( 256 );
   for ( let n = 0; n < 256; ++n )
   {
      let c = n;
      for ( let k = 0; k < 8; ++k )
         c = ((c & 1) !== 0) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
   }
   return t;
})();

function MLRReportCRC32( bytes )
{
   let c = 0xFFFFFFFF;
   for ( let i = 0; i < bytes.length; ++i )
      c = MLR_REPORT_CRC[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
   return (c ^ 0xFFFFFFFF) >>> 0;
}

/*
 * A text as bytes of UTF-8.
 */
function MLRReportBytes( text )
{
   const out = [];
   for ( const ch of String( text ) )
   {
      const c = ch.codePointAt( 0 );
      if ( c < 0x80 )
         out.push( c );
      else if ( c < 0x800 )
         out.push( 0xC0 | (c >> 6), 0x80 | (c & 63) );
      else if ( c < 0x10000 )
         out.push( 0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63) );
      else
         out.push( 0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63) );
   }
   return Uint8Array.from( out );
}

/*
 * The bytes of a zip of files ([ { name (ASCII), bytes } ]), stored without
 * compression; when: { year, month (1 to 12), day, hours, minutes, seconds }.
 */
function MLRReportZip( files, when )
{
   const time = (when.hours << 11) | (when.minutes << 5) | (when.seconds >> 1);
   const date = ((when.year - 1980) << 9) | (when.month << 5) | when.day;
   const total = files.reduce( ( s, f ) => s + 30 + 46 + 2*f.name.length + f.bytes.length, 22 );
   const out = new Uint8Array( total );
   const view = new DataView( out.buffer );
   const starts = [];
   const sums = files.map( f => MLRReportCRC32( f.bytes ) );
   let at = 0;
   // what a file's two headers share, from the version needed on
   const Common = ( f, k ) =>
   {
      view.setUint16( at, 20, true );
      view.setUint16( at + 6, time, true );
      view.setUint16( at + 8, date, true );
      view.setUint32( at + 10, sums[k], true );
      view.setUint32( at + 14, f.bytes.length, true );
      view.setUint32( at + 18, f.bytes.length, true );
      view.setUint16( at + 22, f.name.length, true );
   };
   const Name = f =>
   {
      for ( let i = 0; i < f.name.length; ++i )
         out[at++] = f.name.charCodeAt( i );
   };
   files.forEach( ( f, k ) =>
   {
      starts.push( at );
      view.setUint32( at, 0x04034B50, true );
      at += 4;
      Common( f, k );
      at += 26;
      Name( f );
      out.set( f.bytes, at );
      at += f.bytes.length;
   } );
   const directory = at;
   files.forEach( ( f, k ) =>
   {
      view.setUint32( at, 0x02014B50, true );
      view.setUint16( at + 4, 20, true );
      at += 6;
      Common( f, k );
      at += 36;
      view.setUint32( at, starts[k], true );
      at += 4;
      Name( f );
   } );
   view.setUint32( at, 0x06054B50, true );
   view.setUint16( at + 8, files.length, true );
   view.setUint16( at + 10, files.length, true );
   view.setUint32( at + 12, at - directory, true );
   view.setUint32( at + 16, directory, true );
   return out;
}

#endif   // __MLRReport_js

// ----------------------------------------------------------------------------
// EOF MLRReport.js - Released 2027-01-01
// ----------------------------------------------------------------------------
