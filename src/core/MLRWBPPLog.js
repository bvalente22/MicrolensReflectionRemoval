// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRWBPPLog.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.46
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The stacking log (milestone M11c; design 7.25, D94 to D105; R26): what
 * WBPP's log says about how a master was made, as numbers only.
 *
 *    MLRWBPPLogParse( text )             every registration, local
 *                                        normalization and integration group
 *    MLRWBPPLogMatch( log, master )      the group that made this image, by
 *                                        its history's files and weights (D96)
 *    MLRWBPPLogSummary( log, match )     MLRStacking (D97)
 *    MLRStackingFromLog( text, master )  the three in one call
 *    MLRProcessLogParse( text ), MLRProcessLogMatch( log, master )
 *                                        the same for WBPP's other text, the
 *                                        process log (D361)
 *    MLRStackingKey( weights )           what ties a stacking to its image
 *    MLRStackingSmear(), MLRStackingReport(), MLRStackingToJSON(),
 *    MLRStackingFromJSON()
 *
 * A path is cut to its base name where it is read; MLRStacking holds no
 * name at all (D103). Only the history of the image ties a log to it: a log
 * whose lists are not the image's is refused with its reason.
 */

#ifndef __MLRWBPPLog_js
#define __MLRWBPPLog_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"
#include "MLRMetadata.js"

#define MLR_WBPP_LOG_MAX_BYTES        268435456   // wbppLogMaxBytes: 256 MB
#define MLR_WBPP_WEIGHT_TOLERANCE     1.5e-5      // wbppWeightTolerance: the history prints five decimals
#define MLR_WBPP_WEIGHTS_ALONE        5           // so many weights at least tie a log to an image without file names
#define MLR_WBPP_MAX_TURN             5           // wbppMaxTurn, degrees: more is "turned"
#define MLR_WBPP_KNOWN_SHARE          0.9         // wbppKnownShare (D477): the registrations in the log hold so much of the weight at least
#define MLR_WBPP_HASH_MOD             2147483648

// (matches and ransac are kept where they are printed: WBPP 3.1.2 of
// PixInsight 1.9.5 says "1719 star pair matches." and no iterations)
var MLR_WBPP_BLOCK_FIELDS = [ "stars", "inliers", "overlapping", "regularity", "quality", "rms", "rmsSigma",
                              "peakX", "peakY", "tx", "ty", "rotation", "scale", "scaleX", "scaleY", "H", "interpolation",
                              "outName" ];

// D476: what StarAlignment says after "Writing output file:" when it does not
// overwrite a file, and WBPP never lets it
var MLR_WBPP_WRITING_TO = /^\* \w+ already exists, writing to:\s*(.+?)\s*$/;

/*
 * A path's base name without extension, lower case, without characters
 * outside ASCII (the log and the history can be decoded differently).
 */
function MLRWBPPName( path )
{
   const s = String( path || "" ).replace( /\\/g, "/" ).trim();
   const base = s.slice( s.lastIndexOf( "/" ) + 1 ).replace( /\.(xisf|fits?|fit|xdrz|xnml)$/i, "" );
   return base.toLowerCase().replace( /[^\x20-\x7e]/g, "" );
}

/*
 * A number as the log prints it (a leading + allowed).
 */
function MLRWBPPNumber( s )
{
   return Number( String( s ).trim().replace( /^\+/, "" ) );
}

// ----------------------------------------------------------------------------
// The parse (design 7.25, "Parse")
// ----------------------------------------------------------------------------

/*
 * The groups of a WBPP log. Returns { versions: { wbpp, core }, groups: [
 * registration { kind: "registration", filter, exposure, frames, settings,
 * referenceName, reused (the names of the registered files that WBPP took from
 * an earlier run), blocks: [ { name, outName, renamed, stars, matches, ransac,
 * inliers, overlapping, regularity, quality, rms, rmsSigma, peakX, peakY,
 * tx, ty, rotation, scale, scaleX, scaleY, H[9], projection, interpolation,
 * ok, whole } ] } | normalization { kind, settings, subs: [ { name, scale }
 * ] } | integration { kind, filter, exposure, frames, settings, images: [ {
 * enabled, name, drizzle, normalization } ], weights: [ { name, weight } ],
 * rejected: [ { name, low, high } ], excluded, summary } ], problems }.
 * Names are base names (MLRWBPPName()).
 */
function MLRWBPPLogParse( text )
{
   const out = { versions: { wbpp: "", core: "" }, groups: [], problems: [] };
   const lines = String( text ).split( /\r?\n/ ).map( l => l.replace( /^\[\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\] ?/, "" ) );
   let m;
   for ( let i = 0; i < Math.min( lines.length, 60 ); ++i )
   {
      if ( (m = /^PixInsight Core ([0-9][0-9.]*)/.exec( lines[i] )) !== null )
         out.versions.core = m[1];
      if ( (m = /^Weighted Batch Preprocessing (?:Script )?([0-9][0-9.]*)/.exec( lines[i] )) !== null )
         out.versions.wbpp = m[1];
   }
   let phase = null;
   let group = null;
   let block = null;
   let pendingName = null;
   for ( let i = 0; i < lines.length; ++i )
   {
      const l = lines[i];
      if ( (m = /^\* Begin (.+)$/.exec( l )) !== null )
      {
         phase = m[1].trim().toLowerCase();
         group = null;
         block = null;
         continue;
      }
      if ( /^\* End /.test( l ) )
      {
         phase = null;
         group = null;
         block = null;
         continue;
      }
      if ( (m = /^Group of (\d+) Light frames \((\d+) active\)/i.exec( l )) !== null && phase !== null )
      {
         const kind = /registration/.test( phase ) ? "registration" :
                      (/local normalization/.test( phase ) ? "normalization" : (/integration/.test( phase ) ? "integration" : ""));
         block = null;
         pendingName = null;
         if ( kind === "" )
         {
            group = null;
            continue;
         }
         group = { kind, filter: "", exposure: "", frames: Number( m[1] ), active: Number( m[2] ), settings: {}, line: i + 1 };
         if ( kind === "registration" )
            Object.assign( group, { referenceName: "", blocks: [], reused: [] } );
         else if ( kind === "normalization" )
            group.subs = [];
         else
            Object.assign( group, { images: [], weights: [], rejected: [], excluded: 0, summary: {}, totalRejected: NaN } );
         out.groups.push( group );
         continue;
      }
      if ( group === null )
         continue;
      if ( (m = /^Filter\s*:\s*(.*)$/.exec( l )) !== null && group.filter === "" )
      {
         group.filter = m[1].trim();
         continue;
      }
      if ( (m = /^Exposure\s*:\s*(.*)$/.exec( l )) !== null && group.exposure === "" )
      {
         group.exposure = m[1].trim();
         continue;
      }
      if ( (m = /^(SA|II|LN)\.(\w+)\s*=\s*(.*?);?\s*(\/\/.*)?$/.exec( l.trim() )) !== null && !/^\[/.test( m[3] ) )
      {
         group.settings[m[1] + "." + m[2]] = m[3].trim().replace( /;$/, "" ).replace( /^"|"$/g, "" );
         continue;
      }
      // ---------------------------------------------------- registration
      if ( group.kind === "registration" )
      {
         if ( (m = /^\*?\s*Reference image:\s*(.+)$/.exec( l )) !== null && group.referenceName === "" )
         {
            group.referenceName = MLRWBPPName( m[1] );
            continue;
         }
         // D477: "StarAlignment: cache <file> --> <registered file>"
         if ( (m = /^StarAlignment: cache .+ --> (.+)$/.exec( l )) !== null )
         {
            group.reused.push( MLRWBPPName( m[1] ) );
            continue;
         }
         if ( (m = /^\* Loading target file:\s*(.+)$/.exec( l )) !== null )
         {
            block = { name: MLRWBPPName( m[1] ), ok: false, whole: false };
            group.blocks.push( block );
            continue;
         }
         if ( block === null )
            continue;
         if ( (m = /^(\d+) stars found\./.exec( l )) !== null )
            block.stars = Number( m[1] );
         else if ( (m = /^(\d+) star pair matches(?: in (\d+) RANSAC iterations|\.)/.exec( l )) !== null )
         {
            block.matches = Number( m[1] );
            if ( m[2] !== undefined )
               block.ransac = Number( m[2] );
         }
         else if ( (m = /^(Inliers|Overlapping|Regularity|Quality)\s*:\s*([-+0-9.eE]+)/.exec( l )) !== null )
            block[m[1].toLowerCase()] = MLRWBPPNumber( m[2] );
         else if ( (m = /^(delta_RMS|sigma_RMS|delta_x_max|delta_y_max|translation_x|translation_y|rotation|scale_x|scale_y|scale)\s*:\s*([-+0-9.eE]+)/.exec( l )) !== null )
         {
            const key = { delta_RMS: "rms", sigma_RMS: "rmsSigma", delta_x_max: "peakX", delta_y_max: "peakY", translation_x: "tx",
                          translation_y: "ty", rotation: "rotation", scale: "scale", scale_x: "scaleX", scale_y: "scaleY" }[m[1]];
            block[key] = MLRWBPPNumber( m[2] );
         }
         else if ( /^\* Projective transformation matrix:/.test( l ) )
         {
            const H = [];
            for ( let r = 1; r <= 3; ++r )
            {
               const q = /^\s*([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s*$/.exec( lines[i + r] || "" );
               if ( q !== null )
                  H.push( MLRWBPPNumber( q[1] ), MLRWBPPNumber( q[2] ), MLRWBPPNumber( q[3] ) );
            }
            if ( H.length === 9 && H.every( v => isFinite( v ) ) )
               block.H = H;
            i += 3;
         }
         else if ( (m = /^(.*?) \/ (.*?) interpolation/.exec( l )) !== null )
         {
            block.projection = m[1].trim();
            block.interpolation = m[2].trim();
         }
         else if ( /^Registration successful\./.test( l ) )
            block.ok = true;
         else if ( (m = /^Writing output file:\s*(.+)$/.exec( l )) !== null )
         {
            if ( /\.xdrz\s*$/i.test( m[1] ) )
               block = null;
            else
               block.outName = MLRWBPPName( m[1] );
         }
         // D476: a file of that name was there already, from an earlier run or
         // from another night: the integration takes the file named here
         else if ( (m = MLR_WBPP_WRITING_TO.exec( l )) !== null )
         {
            block.outName = MLRWBPPName( m[1] );
            block.renamed = true;
         }
         continue;
      }
      // ---------------------------------------------------- local normalization
      if ( group.kind === "normalization" )
      {
         if ( (m = /^\*?\s*Loading target file:\s*(.+)$/.exec( l )) !== null )
         {
            block = { name: MLRWBPPName( m[1] ), scale: NaN };
            group.subs.push( block );
         }
         else if ( block !== null && (m = /^ch 0 : scale = ([-+0-9.eE]+)/.exec( l )) !== null )
         {
            block.scale = MLRWBPPNumber( m[1] );
            block = null;
         }
         continue;
      }
      // ---------------------------------------------------- integration
      // II.images rows: [true, "path", "drizzle", "normalization"], // row 10
      if ( (m = /^\s*\[(true|false),\s*"([^"]*)",\s*"([^"]*)",\s*"([^"]*)"\],?\s*(\/\/.*)?$/.exec( l )) !== null )
      {
         group.images.push( { enabled: m[1] === "true", name: MLRWBPPName( m[2] ), drizzle: m[3].length > 0,
                              normalization: m[4].length > 0 } );
         continue;
      }
      if ( /^Normalized image weights:/.test( l ) )
      {
         let k = i + 1;
         for ( ; k < lines.length; ++k )
         {
            const t = lines[k].trim();
            const q = /^\[\s*(\d+)\]\s+(.+)$/.exec( t );
            if ( q !== null && /^[-+0-9.eE]+$/.test( (lines[k + 1] || "").trim() ) )
            {
               group.weights.push( { name: MLRWBPPName( q[2] ), weight: MLRWBPPNumber( lines[k + 1] ) } );
               ++k;
            }
            else if ( /^[-+0-9.eE]+$/.test( t ) && t.length > 0 )
               group.weights.push( { name: "", weight: MLRWBPPNumber( t ) } );
            else
               break;
         }
         i = k - 1;
         continue;
      }
      if ( /^Pixel rejection counts:/.test( l ) )
      {
         let k = i + 1;
         for ( ; k + 1 < lines.length; k += 2 )
         {
            const q = /^\s*\d+\s*:\s*(\d+)\s+([0-9.]+)%\s*\(\s*(\d+)\s*\+\s*(\d+)\s*=/.exec( lines[k + 1] );
            if ( q === null )
               break;
            group.rejected.push( { name: MLRWBPPName( lines[k] ), low: Number( q[3] ), high: Number( q[4] ) } );
         }
         while ( k < lines.length && lines[k].trim().length === 0 )
            ++k;
         const t = /^Total\s*:\s*(\d+)\s+([0-9.]+)%/.exec( (lines[k] || "").trim() );
         if ( t !== null )
            group.totalRejected = MLRWBPPNumber( t[2] )/100;
         i = k;
         continue;
      }
      if ( (m = /^(Pixel combination|Output normalization|Weighting mode|Scale estimator|Pixel rejection|Rejection normalization|Rejection parameters|Rejection clippings) \.{2,} (.*)$/.exec( l )) !== null )
      {
         group.summary[m[1]] = m[2].trim();
         continue;
      }
      if ( (m = /^\*\* Warning: Excluded (\d+) image\(s\) with weight/.exec( l )) !== null )
         group.excluded += Number( m[1] );
   }
   // whole blocks, and what is missing
   for ( const g of out.groups )
      if ( g.kind === "registration" )
      {
         for ( const b of g.blocks )
         {
            const missing = MLR_WBPP_BLOCK_FIELDS.filter( f => b[f] === undefined );
            b.whole = b.ok && missing.length === 0;
            if ( missing.length > 0 )
               out.problems.push( "a registration block of " + (g.filter || "a group") + " lacks " + missing.join( ", " ) );
         }
         if ( g.blocks.length < g.frames )
            out.problems.push( "the registration of " + (g.filter || "a group") + " has " + g.blocks.length + " blocks for " +
                               g.frames + " frames" );
      }
   return out;
}

// ----------------------------------------------------------------------------
// The match (D96)
// ----------------------------------------------------------------------------

/*
 * The integration group of the log that made the image, and the
 * registration of each of its weighted subs. master: { files: [ path ],
 * weights: [ number ], filter } (MLRHistoryIntegrationInputs() and the
 * image's filter). Returns { ok, integration, registration: [ block per
 * weighted sub that the log has one for ], weights: [ their weights ], unknown
 * (how many it has none for; D477), reason, counts: { files, weights } }.
 */
function MLRWBPPLogMatch( log, master )
{
   const out = { ok: false, integration: null, registration: [], weights: [], unknown: 0, reason: "", counts: { files: 0, weights: 0 } };
   const files = (master.files || []).map( MLRWBPPName );
   const weights = master.weights || [];
   out.counts = { files: files.length, weights: weights.length };
   const integrations = log.groups.filter( g => g.kind === "integration" && g.images.length > 0 );
   if ( integrations.length === 0 )
   {
      out.reason = "no integration found: is this a WBPP log?";
      return out;
   }
   // D361: a master of an earlier version tells its weights only; as many
   // numbers, equal one by one, are a match too
   const Weighted = q => q.weights.length === weights.length &&
                         q.weights.every( ( w, k ) => Math.abs( w.weight - weights[k] ) <= MLR_WBPP_WEIGHT_TOLERANCE );
   if ( files.length === 0 )
   {
      if ( weights.length < MLR_WBPP_WEIGHTS_ALONE || weights.every( w => w === weights[0] ) )
      {
         out.reason = "this image's history names no integrated files, so the log cannot be matched to it";
         return out;
      }
      const same = integrations.filter( Weighted );
      if ( same.length === 0 )
      {
         out.reason = "this log is of another integration: none of its lists has this image's " + weights.length + " exposures with their weights";
         return out;
      }
      return MLRWBPPLogRegistrations( log, same[0], out );
   }
   // 1. the files, in number, names and order
   const byFiles = integrations.filter( g =>
   {
      const enabled = g.images.filter( q => q.enabled ).map( q => q.name );
      return enabled.length === files.length && enabled.every( ( n, k ) => n === files[k] );
   } );
   if ( byFiles.length === 0 )
   {
      // the largest list of the image's filter is named (not a local
      // normalization reference of a few frames)
      const same = integrations.filter( g => master.filter && g.filter.toLowerCase() === String( master.filter ).toLowerCase() )
                               .sort( ( a, b ) => b.images.length - a.images.length )[0];
      out.reason = "this log is of another integration: none of its lists holds this image's " + files.length + " files" +
                   ((same !== undefined) ? " (its " + same.filter + " list has " + same.images.filter( q => q.enabled ).length +
                                           " files)" : "");
      return out;
   }
   // 2. the weights, in order
   const g = byFiles.find( Weighted );
   if ( g === undefined )
   {
      out.reason = "the files are this image's but the weights differ: the log is of another run";
      return out;
   }
   return MLRWBPPLogRegistrations( log, g, out );
}

/*
 * D431 (design 7.92): the files of the exposures that a match integrated: [ {
 * calibrated, registered (paths, as WBPP wrote them), matrix (from the image's
 * coordinates to the calibrated file's), weight, turn (0 or 180), rotation (the
 * camera's angle past it, degrees: the pattern is turned by as much the other
 * way in the image) } ], one per weighted
 * sub whose files the log names. The only place where paths are taken from a
 * log: they are for the session's memory, never for its result, the icon, the
 * history or a run log (D103).
 */
function MLRWBPPLogExposures( text, match )
{
   const files = new Map();
   let from = "";
   // the file being written: kept when the next line of its kind comes, as
   // that line can name another one (D476)
   let last = null;
   const Keep = () =>
   {
      if ( last !== null && !files.has( MLRWBPPName( last.registered ) ) )
         files.set( MLRWBPPName( last.registered ), last );
      last = null;
   };
   for ( const line of String( text ).split( /\r?\n/ ) )
   {
      const l = line.replace( /^\[[^\]]*\] ?/, "" );
      const to = MLR_WBPP_WRITING_TO.exec( l );
      if ( to !== null )
      {
         if ( last !== null )
            last.registered = to[1];
         continue;
      }
      const m = /^(?:\* )?(Loading target|Writing output) file:\s*(.+?)\s*$/.exec( l );
      if ( m === null )
         continue;
      Keep();
      if ( m[1] === "Loading target" )
         from = m[2];
      else if ( from !== "" && !/\.xdrz$/i.test( m[2] ) )
      {
         last = { calibrated: from, registered: m[2] };
         from = "";
      }
   }
   Keep();
   const out = [];
   match.registration.forEach( ( b, k ) =>
   {
      const f = files.get( b.outName );
      if ( f === undefined )
         return;
      const t = MLRWBPPTurn( b.H );
      out.push( { calibrated: f.calibrated, registered: f.registered, matrix: b.H.slice(), weight: match.weights[k], turn: t.turn, rotation: t.residual } );
   } );
   return out;
}

/*
 * The match's third step: a whole registration block for every weighted sub
 * of the integration g, by the name of the registered file it wrote. D477: a
 * few may be missing (WBPP takes unchanged frames from its cache, and its log
 * then says nothing of them), as long as the others hold
 * MLR_WBPP_KNOWN_SHARE of the weight: the shares of the orientations are then
 * those of the subs that are known. out: the match, filled and returned.
 */
function MLRWBPPLogRegistrations( log, g, out )
{
   const blocks = new Map();
   for ( const r of log.groups )
      if ( r.kind === "registration" )
         for ( const b of r.blocks )
            if ( b.whole && b.outName !== undefined && !blocks.has( b.outName ) )
               blocks.set( b.outName, b );
   const names = g.weights.map( ( w, k ) => (w.name.length > 0) ? w.name : (g.images.filter( q => q.enabled )[k] || {}).name );
   out.integration = g;
   let known = 0;
   let total = 0;
   names.forEach( ( n, k ) =>
   {
      total += g.weights[k].weight;
      if ( !blocks.has( n ) )
         return;
      known += g.weights[k].weight;
      out.registration.push( blocks.get( n ) );
      out.weights.push( g.weights[k].weight );
   } );
   out.unknown = names.length - out.registration.length;
   if ( out.unknown > 0 && !(known >= MLR_WBPP_KNOWN_SHARE*total) )
   {
      const reused = new Set();
      for ( const r of log.groups )
         if ( r.kind === "registration" )
            for ( const n of r.reused )
               reused.add( n );
      const again = names.filter( n => !blocks.has( n ) && reused.has( n ) ).length;
      out.reason = "the log is of this image, but it holds no registration for " + out.unknown + " of the " + names.length + " subs (" +
                   ((again > 0) ? "WBPP took " + ((again === out.unknown) ? "them" : again + " of them") + " from an earlier run" :
                                  "WBPP may have reused earlier results") + ")";
      return out;
   }
   out.ok = true;
   return out;
}

/*
 * D477: why a log was used or not, for the run log and the problem report, in
 * numbers and the reader's own field names: never a file's name or anything else
 * of the log. { wbpp, core, blocks, whole, renamed, reused, lacks (the fields
 * that blocks which are not whole are without), subs, unknown }.
 */
function MLRWBPPLogFacts( log, match )
{
   const reg = log.groups.filter( g => g.kind === "registration" );
   const blocks = [].concat( ...reg.map( g => g.blocks ) );
   const lacks = {};
   for ( const b of blocks )
      if ( !b.whole )
         for ( const f of (b.ok ? [] : [ "ok" ]).concat( MLR_WBPP_BLOCK_FIELDS.filter( q => b[q] === undefined ) ) )
            lacks[f] = (lacks[f] || 0) + 1;
   return { wbpp: log.versions.wbpp, core: log.versions.core, blocks: blocks.length, whole: blocks.filter( b => b.whole ).length,
            renamed: blocks.filter( b => b.renamed === true ).length, reused: reg.reduce( ( s, g ) => s + g.reused.length, 0 ), lacks,
            subs: (match.integration !== null) ? match.integration.weights.length : 0, unknown: match.unknown };
}

// ----------------------------------------------------------------------------
// The process log (D361; design 7.73)
// ----------------------------------------------------------------------------

/*
 * WBPP's process log: the text of its window of that name, saved as
 * ProcessLogger.txt; earlier versions left it in the folder of the logs. It
 * has one block per step and list of frames, headed by the step's name
 * between asterisks, and says how many frames there were and which master
 * was written: nothing of the single frames, so nothing of their orientation.
 *
 * MLRProcessLogParse() returns { groups: [ { title (lower case), type
 * ("light", "dark", ...), frames, active, width, height, filter, exposures
 * (s), keywords: { name: value }, registered, masters (base names),
 * rejection } ] }: none for a text of another kind.
 */
function MLRProcessLogParse( text )
{
   const out = { groups: [] };
   let g = null;
   let title = null;
   let m;
   for ( const line of String( text ).split( /\r?\n/ ) )
   {
      const l = line.replace( /<\/?[bi]>/g, "" ).trim();
      if ( (m = /^\*{5,}\s*([A-Za-z].*?)\s*\*{5,}$/.exec( l )) !== null )
      {
         title = m[1].toLowerCase();
         g = null;
         continue;
      }
      if ( /^\*{20,}$/.test( l ) )
      {
         title = null;
         g = null;
         continue;
      }
      if ( title === null )
         continue;
      if ( (m = /^Group of (\d+) (.+?) frames \((\d+) active\)$/i.exec( l )) !== null )
      {
         g = { title, type: m[2].toLowerCase(), frames: Number( m[1] ), active: Number( m[3] ), width: 0, height: 0, filter: "",
               exposures: [], keywords: {}, registered: -1, masters: [], rejection: "" };
         out.groups.push( g );
         continue;
      }
      if ( g === null )
         continue;
      if ( (m = /^SIZE\s*:\s*(\d+)x(\d+)/.exec( l )) !== null )
      {
         g.width = Number( m[1] );
         g.height = Number( m[2] );
      }
      else if ( (m = /^Filter\s*:\s*(.*)$/.exec( l )) !== null )
         g.filter = m[1];
      else if ( (m = /^Exposure\s*:\s*(.*)$/.exec( l )) !== null )
         g.exposures = (m[1].match( /[0-9.]+(?=s)/g ) || []).map( Number );
      else if ( (m = /^Keywords\s*:\s*\[(.*)\]$/.exec( l )) !== null )
      {
         for ( const part of m[1].split( /,\s*/ ) )
         {
            const c = part.indexOf( ":" );
            if ( c > 0 )
               g.keywords[part.slice( 0, c ).trim()] = part.slice( c + 1 ).trim();
         }
      }
      else if ( (m = /^Registration completed:\s*(\d+) images? out of (\d+)/.exec( l )) !== null )
         g.registered = Number( m[1] );
      else if ( (m = /^Rejection method auto-selected:\s*(.+)$/.exec( l )) !== null )
         g.rejection = m[1];
      else if ( (m = /ntegration completed.*: master \w+ saved at path (.+)$/.exec( l )) !== null )
         g.masters.push( MLRWBPPName( m[1] ) );
   }
   return out;
}

/*
 * The name of a master without what WBPP or a user adds behind it.
 */
function MLRProcessLogMasterName( name )
{
   return MLRWBPPName( name ).replace( /_(autocrop|drizzle_\d+x)/g, "" );
}

/*
 * Whether two filter names mean the same filter.
 */
function MLRProcessLogSameFilter( a, b )
{
   const p = MLRLookupFilter( a, null );
   const q = MLRLookupFilter( b, null );
   if ( p.id !== null || q.id !== null )
      return p.id === q.id;
   return MLRNormalizeFilterName( a || "" ).key === MLRNormalizeFilterName( b || "" ).key;
}

/*
 * The list of the process log that made the image. master: { name (of its
 * file), filter, exposureS, width, height, frames (in its history; 0: not
 * known) }. Returns { ok, group, reason }. The number of frames has to
 * agree; then the master's file name says it, or else the filter and the
 * exposure when only one list has both.
 */
function MLRProcessLogMatch( log, master )
{
   const out = { ok: false, group: null, reason: "" };
   const all = log.groups.filter( g => g.type === "light" && /^(image|fast) integration$/.test( g.title ) );
   if ( all.length === 0 )
   {
      out.reason = "no integration found: is this a WBPP log?";
      return out;
   }
   const Text = g => (g.filter.length > 0 ? g.filter + " " : "") + g.exposures.map( v => v + " s" ).join( "/" ) + " with " + g.active + " exposures";
   const frames = (master.frames > 0) ? master.frames : 0;
   const name = MLRProcessLogMasterName( master.name || "" );
   let found = (name.length > 0) ? all.filter( g => g.masters.some( n => MLRProcessLogMasterName( n ) === name ) ) : [];
   const named = found.length > 0;
   if ( !named )
      found = all.filter( g => MLRProcessLogSameFilter( g.filter, master.filter || "" ) &&
                               (!(master.exposureS > 0) || g.exposures.length === 0 ||
                                g.exposures.some( v => Math.abs( v - master.exposureS ) < 0.01 )) );
   if ( found.length === 0 )
   {
      out.reason = "this log is of other images: it has " + all.map( Text ).join( ", " ) + ", and none of these is this image" +
                   ((master.filter || master.exposureS > 0) ? " (" + [ master.filter || "", (master.exposureS > 0) ? master.exposureS + " s" : "" ].filter( t => t !== "" ).join( " " ) + ")" : "");
      return out;
   }
   const same = (frames > 0) ? found.filter( g => g.active === frames ) : found;
   if ( same.length === 0 )
   {
      out.reason = "this log is of another run: it has " + found.map( Text ).join( ", " ) + ", and this image was made of " + frames;
      return out;
   }
   if ( same.length > 1 || (frames === 0 && !named) )
   {
      out.reason = "this image does not say which of the log's " + all.length + " masters it is";
      return out;
   }
   out.ok = true;
   out.group = same[0];
   return out;
}

/*
 * What the process log says of an image, numbers and fixed words only: {
 * source: "wbppProcessLog", subs, leftOut, registered (-1: not said), nights
 * (0: not told apart), localNormalization, rejection }.
 */
function MLRProcessLogSummary( log, match )
{
   const g = match.group;
   const Same = q => MLRProcessLogSameFilter( q.filter, g.filter ) && JSON.stringify( q.exposures ) === JSON.stringify( g.exposures );
   const Of = title => log.groups.filter( q => q.type === "light" && q.title === title && Same( q ) );
   const reg = Of( "image registration" )[0];
   const nights = {};
   for ( const q of Of( "light frames calibration" ) )
      for ( const k in q.keywords )
         if ( /date|night|session/i.test( k ) )
            nights[q.keywords[k]] = true;
   return { source: "wbppProcessLog", subs: g.active, leftOut: g.frames - g.active, registered: (reg !== undefined) ? reg.registered : -1,
            nights: Object.keys( nights ).length, localNormalization: Of( "local normalization" ).length > 0, rejection: g.rejection };
}

/*
 * In words, for the dialog's Details.
 */
function MLRProcessLogText( r )
{
   return "Stacking (WBPP's process log): " + r.subs + " exposures" + ((r.nights > 1) ? " of " + r.nights + " nights" : "") +
          ((r.leftOut > 0) ? ", " + r.leftOut + " left out" : "") + ((r.localNormalization) ? "; local normalization" : "") +
          ((r.rejection.length > 0) ? "; rejection: " + r.rejection : "") + ".";
}

// ----------------------------------------------------------------------------
// The summary: MLRStacking (D97)
// ----------------------------------------------------------------------------

/*
 * What ties a stacking to its image: the history's weights. { subs,
 * weightSum (five decimals), weightHash }.
 */
function MLRStackingKey( weights )
{
   const w = weights || [];
   let sum = 0;
   let hash = 0;
   for ( let k = 0; k < w.length; ++k )
   {
      sum += w[k];
      hash = (hash + ((Math.round( 1e5*w[k] )*(k + 1)) % MLR_WBPP_HASH_MOD)) % MLR_WBPP_HASH_MOD;
   }
   return { subs: w.length, weightSum: Math.round( 1e5*sum )/1e5, weightHash: hash };
}

/*
 * A sub's turn and residual rotation from its matrix (which maps the image's
 * coordinates to the sub's): theta = atan2( H21 - H12, H11 + H22 ).
 */
function MLRWBPPTurn( H )
{
   const theta = Math.atan2( H[3] - H[1], H[0] + H[4] )*180/Math.PI;
   const turn = (Math.abs( theta ) < 90) ? 0 : 180;
   let residual = theta;
   if ( turn === 180 )
      residual = (theta > 0) ? theta - 180 : theta + 180;
   return { turn, residual };
}

/*
 * The weighted mean and sd of values.
 */
function MLRWBPPWeighted( values, weights )
{
   let sw = 0;
   let s = 0;
   for ( let k = 0; k < values.length; ++k )
   {
      sw += weights[k];
      s += weights[k]*values[k];
   }
   const mean = (sw > 0) ? s/sw : NaN;
   let v = 0;
   for ( let k = 0; k < values.length; ++k )
      v += weights[k]*(values[k] - mean)*(values[k] - mean);
   return { mean, sd: (sw > 0) ? Math.sqrt( v/sw ) : NaN, sum: sw };
}

/*
 * MLRStacking from a log and its match (design 7.25, "Summary"): numbers
 * and fixed words only; perSub in the integration's order (memory only).
 * master: as MLRWBPPLogMatch()'s (its weights give the key).
 */
function MLRWBPPLogSummary( log, match, master )
{
   const g = match.integration;
   // (D477: of the subs whose registration is known; every other number of the
   // weights is of all)
   const weights = match.weights;
   const every = g.weights.map( w => w.weight );
   const perSub = match.registration.map( ( b, k ) =>
   {
      const t = MLRWBPPTurn( b.H );
      return { turn: t.turn, rotation: t.residual, tx: b.tx, ty: b.ty, scale: b.scale, quality: b.quality, rms: b.rms,
               weight: weights[k] };
   } );
   const total = weights.reduce( ( a, b ) => a + b, 0 );
   const groups = [];
   for ( const turn of [ 0, 180 ] )
   {
      const subs = perSub.filter( p => p.turn === turn );
      if ( subs.length === 0 )
         continue;
      const st = MLRWBPPWeighted( subs.map( p => p.rotation ), subs.map( p => p.weight ) );
      groups.push( { turn, count: subs.length, share: (total > 0) ? st.sum/total : NaN, rotation: st.mean, rotationSd: st.sd } );
   }
   const all = MLRWBPPWeighted( perSub.map( p => p.rotation ), weights );
   let rotationMax = 0;
   for ( const p of perSub )
      rotationMax = Math.max( rotationMax, Math.abs( p.rotation - all.mean ) );
   const sc = MLRWBPPWeighted( perSub.map( p => p.scale ), weights );
   // the registration's settings: of the registration group of the first sub
   const reg = log.groups.find( r => r.kind === "registration" && r.blocks.includes( match.registration[0] ) ) || { settings: {} };
   const S = reg.settings || {};
   const registration = (String( S["SA.distortionCorrection"] ).toLowerCase() === "true" ||
                         (S["SA.distortionModel"] !== undefined && S["SA.distortionModel"].length > 0)) ? "distortion" :
                        ((String( S["SA.rigidTransformations"] ).toLowerCase() === "true") ? "rigid" : "projective");
   const interp = {};
   for ( const b of match.registration )
      interp[b.interpolation] = (interp[b.interpolation] || 0) + 1;
   const rms = match.registration.map( b => b.rms ).sort( ( a, b ) => a - b );
   const own = reg.blocks || [];
   const reference = (reg.referenceName === undefined || reg.referenceName === "") ? "unknown" :
                     (own.some( b => b.name === reg.referenceName ) ? "sameFilter" :
                      (log.groups.some( r => r.kind === "registration" && r.blocks.some( b => b.name === reg.referenceName ) ) ?
                       "otherFilter" : "unknown"));
   const ln = log.groups.filter( q => q.kind === "normalization" );
   const lnScale = ln.map( q => MLRWBPPNumber( q.settings["LN.scale"] ) ).find( v => v > 0 );
   const sumSq = every.reduce( ( a, w ) => a + w*w, 0 );
   const sum = every.reduce( ( a, w ) => a + w, 0 );
   const par = String( g.summary["Rejection parameters"] || "" );
   const lo = /low\s*=\s*([-+0-9.]+)/i.exec( par );
   const hi = /high\s*=\s*([-+0-9.]+)/i.exec( par );
   return {
      source: "wbppLog", wbpp: log.versions.wbpp, core: log.versions.core,
      subs: every.length, unknown: match.unknown, excluded: g.excluded,
      groups, mixed: groups.length === 2,
      rotationSd: all.sd, rotationMax, scaleSd: sc.sd, turned: rotationMax > MLR_WBPP_MAX_TURN,
      registration, interpolation: Object.keys( interp ).sort( ( a, b ) => interp[b] - interp[a] )[0] || "",
      rmsMedian: (rms.length > 0) ? rms[Math.floor( (rms.length - 1)/2 )] : NaN, rmsMax: (rms.length > 0) ? rms[rms.length - 1] : NaN,
      qualityMin: Math.min( ...match.registration.map( b => b.quality ) ),
      reference,
      localNormalization: { used: ln.length > 0 || g.images.some( q => q.normalization ), scale: (lnScale > 0) ? lnScale : NaN },
      drizzleData: g.images.some( q => q.drizzle ),
      weighting: String( g.summary["Weighting mode"] || "" ), weightMin: Math.min( ...every ), weightMax: Math.max( ...every ),
      effectiveSubs: (sumSq > 0) ? sum*sum/sumSq : 0,
      rejection: { method: String( g.summary["Pixel rejection"] || "" ), low: (lo !== null) ? MLRWBPPNumber( lo[1] ) : NaN,
                   high: (hi !== null) ? MLRWBPPNumber( hi[1] ) : NaN, share: g.totalRejected },
      perSub,
      key: MLRStackingKey( (master !== undefined && master !== null && (master.weights || []).length > 0) ? master.weights : every )
   };
}

/*
 * A log's text and the image it is for, in one call (design 7.25):
 * { ok, stacking (null when refused), reason, problems, exposures (D431:
 * MLRWBPPLogExposures(), with paths: for the session alone), facts (D477:
 * MLRWBPPLogFacts()), ofImage (the log is of this image, used or not) }. D361: for WBPP's
 * process log ok with stacking null and processLog
 * (MLRProcessLogSummary()); master then also { name, exposureS, width,
 * height, frames } (MLRProcessLogMatch()).
 */
function MLRStackingFromLog( text, master )
{
   if ( typeof text !== "string" || text.length === 0 )
      return { ok: false, stacking: null, reason: "the log is empty", problems: [] };
   if ( text.length > MLR_WBPP_LOG_MAX_BYTES )
      return { ok: false, stacking: null, reason: "the log is larger than 256 MB: not read", problems: [] };
   const log = MLRWBPPLogParse( text );
   if ( log.groups.length === 0 )
   {
      // D361: not WBPP's full log: its process log?
      const p = MLRProcessLogParse( text );
      const q = MLRProcessLogMatch( p, master );
      return { ok: q.ok, stacking: null, processLog: q.ok ? MLRProcessLogSummary( p, q ) : null, reason: q.reason, problems: [] };
   }
   const match = MLRWBPPLogMatch( log, master );
   const facts = MLRWBPPLogFacts( log, match );
   const ofImage = match.integration !== null;
   if ( !match.ok )
      return { ok: false, stacking: null, reason: match.reason, problems: log.problems, facts, ofImage };
   return { ok: true, stacking: MLRWBPPLogSummary( log, match, master ), reason: "", problems: log.problems,
            exposures: MLRWBPPLogExposures( text, match ), facts, ofImage };
}

// ----------------------------------------------------------------------------
// What it is used for: the smear, the report, the icon's form
// ----------------------------------------------------------------------------

/*
 * The tangential smear the rotation spread gives a lattice's reflections:
 * rotationSd (radians) times the first ring's distance from the star, and
 * the outermost fitted ring's. { first, outer } px.
 */
function MLRStackingSmear( stacking, lattice )
{
   if ( stacking === null || stacking === undefined || lattice === null || lattice === undefined || !(lattice.K > 0) ||
        typeof stacking.rotationSd !== "number" || !isFinite( stacking.rotationSd ) )
      return { first: NaN, outer: NaN };
   const n = Math.max( 1, (lattice.maxOrder > 0) ? lattice.maxOrder : 2 );
   const radii = MLRLadderRadii( lattice.K, lattice.s, n );
   const sd = stacking.rotationSd*Math.PI/180;
   return { first: sd*radii[0], outer: sd*radii[radii.length - 1] };
}

/*
 * The report's lines (design 7.25, "The report"; also the dialog's Details).
 */
function MLRStackingReport( stacking, lattice )
{
   const s = stacking;
   const lines = [];
   // a number, also after the icon's JSON (where NaN comes back as null)
   const Has = v => typeof v === "number" && isFinite( v );
   const Fx = ( v, d ) => Has( v ) ? v.toFixed( d ) : "-";
   lines.push( "Stacking (WBPP log): " + s.subs + " subs, " + ((s.excluded > 0) ? s.excluded + " left out by weight" : "none left out") +
               ((s.unknown > 0) ? "; the log does not say how " + s.unknown + " of them " + ((s.unknown === 1) ? "was" : "were") + " registered" : "") +
               "; weights " + Fx( s.weightMin, 2 ) + " to " + Fx( s.weightMax, 2 ) +
               ((s.weighting.length > 0) ? " (" + s.weighting + ")" : "") + ", " + Fx( s.effectiveSubs, 0 ) + " effective." );
   lines.push( "Registration: " + ((s.registration === "distortion") ? "with distortion correction" :
                                   ((s.registration === "rigid") ? "rigid" : "projective, no distortion correction")) +
               "; rms " + Fx( s.rmsMedian, 2 ) + " px; reference: " +
               ((s.reference === "sameFilter") ? "a sub of this filter" :
                ((s.reference === "otherFilter") ? "a sub of another filter" : "not named")) + "." );
   const a = s.groups.find( q => q.turn === 0 );
   const b = s.groups.find( q => q.turn === 180 );
   let o = "Orientation: " + ((a !== undefined) ? a.count : 0) + " subs as the image, " + ((b !== undefined) ? b.count : 0) +
           " turned by 180 degrees";
   if ( s.mixed )
      o += " (shares " + Fx( a.share, 2 ) + " : " + Fx( b.share, 2 ) + " by weight)";
   o += ". Turned about the star by +-" + Fx( s.rotationSd, 2 ) + " degrees";
   const smear = MLRStackingSmear( s, lattice );
   if ( Has( smear.first ) )
      o += ": the reflections are smeared along the tangent by about " + Fx( smear.first, 0 ) + " px at the first ring and " +
           Fx( smear.outer, 0 ) + " px at the outer";
   lines.push( o + "." );
   if ( s.turned )
      lines.push( "The camera was turned by up to " + Fx( s.rotationMax, 1 ) + " degrees between subs: the pattern is in this " +
                  "master at several angles and is fitted as one." );
   lines.push( (s.localNormalization.used ? "Local normalization" + ((s.localNormalization.scale > 0) ? " at " +
                                                                     Fx( s.localNormalization.scale, 0 ) + " px" : "") :
                                            "No local normalization") +
               ". Rejection: " + ((s.rejection.method.length > 0) ? s.rejection.method : "not given") +
               (Has( s.rejection.low ) ? " " + Fx( s.rejection.low, 1 ) + " / " + Fx( s.rejection.high, 1 ) : "") +
               (Has( s.rejection.share ) ? ", " + Fx( 100*s.rejection.share, 1 ) + " % of pixels" : "") + "." );
   return lines;
}

/*
 * D292 (design 7.39): what the log says of vane shadows that do not show, a
 * sentence after MLRVaneRuleText()'s: a master of frames one way up and
 * frames turned by 180 degrees holds the reflections, and their shadows, at
 * two or more places that do not line up. "" for a master of one group, for shadows that were
 * seen (D293: not for a profile's drawn without), and for a pattern with no
 * central hole.
 */
function MLRStackingVaneText( stacking, lattice )
{
   if ( stacking === undefined || stacking === null || stacking.mixed !== true || lattice === undefined || lattice === null ||
        !(lattice.epsilon > 0) || (lattice.vanes !== undefined && lattice.vanes !== null && lattice.vanes.assumed !== true) )
      return "";
   const a = stacking.groups.find( q => q.turn === 0 );
   const b = stacking.groups.find( q => q.turn === 180 );
   if ( a === undefined || b === undefined )
      return "";
   return " The stacking log has " + a.count + " frames as this image and " + b.count + " turned by 180\u00B0: their reflections do not " +
          "line up, so the shadows blur each other. Find stacked reflections (under Adjust Individual Reflections) can draw them in each one.";
}

/*
 * The icon's form (D102): the stacking without perSub, as JSON.
 */
function MLRStackingToJSON( stacking )
{
   const o = {};
   for ( const k of Object.keys( stacking ) )
      if ( k !== "perSub" )
         o[k] = stacking[k];
   return JSON.stringify( o );
}

/*
 * A stacking from its JSON, validated field by field; null when it is not
 * one.
 */
function MLRStackingFromJSON( text )
{
   let o = null;
   try
   {
      o = JSON.parse( text );
   }
   catch ( x )
   {
      return null;
   }
   const Num = v => typeof v === "number" || v === null;
   if ( o === null || typeof o !== "object" || o.source !== "wbppLog" || !(o.subs >= 0) || !Array.isArray( o.groups ) ||
        o.groups.some( g => (g.turn !== 0 && g.turn !== 180) || !(g.count >= 0) || !Num( g.share ) ) ||
        typeof o.mixed !== "boolean" || [ "projective", "rigid", "distortion" ].indexOf( o.registration ) < 0 ||
        o.key === null || typeof o.key !== "object" || !(o.key.subs >= 0) || !Num( o.key.weightSum ) || !Num( o.key.weightHash ) )
      return null;
   o.perSub = [];
   return o;
}

#endif   // __MLRWBPPLog_js

// ----------------------------------------------------------------------------
// EOF MLRWBPPLog.js - Released 2027-01-01
// ----------------------------------------------------------------------------
