// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness (not shipped)
// ----------------------------------------------------------------------------
// score.js - Released 2026-11-29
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
 * The scorer of the local harness (design section 9.3, milestone M8). It
 * reads what tests/local/run-real.js saved in tests/local/output/<run>/,
 * the private sample itself, the user's stroke ground truth
 * (samples/analysis/annotation/) and the R7 reference values
 * (samples/analysis/rcos/), and scores every G1 metric of section 9.3.
 *
 *    node tests/local/score.js [run ...]        (default: every run found)
 *
 * Writes, per run, tests/local/output/<run>/score.json and two review
 * previews (block 8): overlay_b8.png (the target, strokes red, geometry
 * mask outline green) and removed_b8.png (target - corrected, stretched);
 * and tests/local/output/scores.txt with every table. Everything here is
 * derived from private data and stays in the git-ignored output folder.
 *
 * A criterion is "pass", "FAIL", or "n/t" (not testable on this run: for
 * instance a rotation that the fit holds at 0, or a geometry when no
 * lattice was accepted). The exit code is 0 whatever the scores: this is
 * a report for gate G1, not a gate itself.
 *
 * Coordinates: pixel centres at integers (the core and R5 to R7).
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const PJSRNode = require( "../../tools/pjsr-node.js" );
const XISF = require( "../../tools/xisf-node.js" );
const PNG = require( "../../tools/png-node.js" );

const ROOT = path.resolve( __dirname, "..", ".." );
const OUT = path.join( __dirname, "output" );
const C = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRRenderer.js" ) ).context;
const SAMPLES = JSON.parse( fs.readFileSync( path.join( __dirname, "samples.json" ), "utf8" ) ).samples;
const ANNOTATION = path.join( ROOT, "samples", "analysis", "annotation" );
const RCOS = path.join( ROOT, "samples", "analysis", "rcos" );

// ----------------------------------------------------------------------------
// Images
// ----------------------------------------------------------------------------

/*
 * A plain FITS reader for the raw subs (BITPIX 16 with BZERO, one plane),
 * scaled to [0,1] as PixInsight reads 16-bit integers (M9b).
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

function ReadAll( file )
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

/*
 * Connected components (8-connected) of a 0/1 mask: { labels: Int32Array,
 * components: [ { label, area, cx, cy } ] } for components of at least
 * minArea pixels.
 */
function Components( values, W, H, minArea )
{
   const labels = new Int32Array( W*H );
   const stack = new Int32Array( W*H );
   const components = [];
   let next = 0;
   for ( let start = 0; start < W*H; ++start )
   {
      if ( values[start] === 0 || labels[start] !== 0 )
         continue;
      ++next;
      let sp = 0;
      stack[sp++] = start;
      labels[start] = next;
      let area = 0;
      let sx = 0;
      let sy = 0;
      while ( sp > 0 )
      {
         const q = stack[--sp];
         const x = q % W;
         const y = (q - x)/W;
         ++area;
         sx += x;
         sy += y;
         for ( let dy = -1; dy <= 1; ++dy )
            for ( let dx = -1; dx <= 1; ++dx )
            {
               const xx = x + dx;
               const yy = y + dy;
               if ( xx < 0 || yy < 0 || xx >= W || yy >= H )
                  continue;
               const r = yy*W + xx;
               if ( values[r] !== 0 && labels[r] === 0 )
               {
                  labels[r] = next;
                  stack[sp++] = r;
               }
            }
      }
      if ( area >= minArea )
         components.push( { label: next, area, cx: sx/area, cy: sy/area } );
   }
   return { labels, components };
}

/*
 * The model disc of order (m, n) of a lattice over the bounding box
 * [x0, x1) x [y0, y1): Uint8Array (1 inside the pupil image, annulus
 * included, at the central wavelength, no vanes, no edge softening).
 */
function ModelDisc( lattice, m, n, x0, y0, x1, y1 )
{
   const geometry = C.MLRLatticeGeometry( { K: lattice.K, s: lattice.s, discRadius: lattice.discRadius,
                                           epsilon: lattice.epsilon, phi: lattice.phi || 0, band: 0, maxOrder: 6 } );
   const star = C.MLRStarForPatternCentre( lattice.star.x, lattice.star.y, lattice.patternCentre.x, lattice.patternCentre.y,
                                           lattice.K );
   const tile = C.MLRNewTile( x0, y0, x1 - x0, y1 - y0, 1 );
   const v = C.MLRRenderOrder( tile, star, geometry, m, n, {} );
   const out = new Uint8Array( v.length );
   for ( let i = 0; i < v.length; ++i )
      out[i] = (v[i] >= 0.5) ? 1 : 0;
   return out;
}

/*
 * Centroid and the semi-axis (2 sqrt of the variance) along the unit
 * direction (ux, uy) of the set pixels of a box mask.
 */
function Moments( mask, x0, y0, w, ux, uy )
{
   let n = 0;
   let sx = 0;
   let sy = 0;
   for ( let i = 0; i < mask.length; ++i )
      if ( mask[i] )
      {
         ++n;
         sx += x0 + (i % w);
         sy += y0 + Math.floor( i/w );
      }
   const cx = sx/n;
   const cy = sy/n;
   let v = 0;
   for ( let i = 0; i < mask.length; ++i )
      if ( mask[i] )
      {
         const t = (x0 + (i % w) - cx)*ux + (y0 + Math.floor( i/w ) - cy)*uy;
         v += t*t;
      }
   return { n, cx, cy, semi: 2*Math.sqrt( v/n ) };
}

// ----------------------------------------------------------------------------
// Criteria
// ----------------------------------------------------------------------------

function Row( rows, group, criterion, target, value, pass, note )
{
   rows.push( { group, criterion, target, value, status: (pass === null) ? "n/t" : (pass ? "pass" : "FAIL"),
                note: note || "" } );
}

function F( v, d )
{
   return (typeof v === "number" && isFinite( v )) ? v.toFixed( (d === undefined) ? 1 : d ) : String( v );
}

/*
 * The accepted lattice of a run with its full geometry (report.lattices
 * entry with the same K as the first source's first lattice).
 */
function MainLattice( report )
{
   if ( report.report.length === 0 )
      return null;
   const L = report.report[0].lattices[0];
   return report.lattices.find( q => q.accepted && q.K === L.K && q.s === L.s ) ||
          report.lattices.find( q => q.K === L.K ) || null;
}

/*
 * Image-level checks shared by every run: nothing changes outside the
 * geometry mask, the zero-order footprint (within discRadius of the pattern
 * centre) is unchanged, the mask identity, and listed channels unchanged.
 */
function ImageChecks( rows, run, report, L, target, corrected, geometry, absolute, options )
{
   const W = target.width;
   const H = target.height;
   const nc = target.channels.length;
   let outside = 0;
   let changed = 0;
   const g = geometry.channels[0];
   for ( let c = 0; c < nc; ++c )
   {
      const t = target.channels[c];
      const o = corrected.channels[c];
      for ( let i = 0; i < t.length; ++i )
         if ( o[i] !== t[i] )
         {
            ++changed;
            if ( g[i] === 0 )
               ++outside;
         }
   }
   Row( rows, "removal", "corrected - target is zero outside the geometry mask", "0 samples", outside + " of " + changed +
        " changed", outside === 0 );
   if ( L !== null )
   {
      const R = (options.zeroRadius > 0) ? options.zeroRadius : L.discRadius;
      let inner = 0;
      const cx = L.patternCentre.x;
      const cy = L.patternCentre.y;
      for ( let c = 0; c < nc; ++c )
         for ( let y = Math.max( 0, Math.floor( cy - R ) ); y <= Math.min( H - 1, Math.ceil( cy + R ) ); ++y )
            for ( let x = Math.max( 0, Math.floor( cx - R ) ); x <= Math.min( W - 1, Math.ceil( cx + R ) ); ++x )
               if ( (x - cx)*(x - cx) + (y - cy)*(y - cy) <= R*R && corrected.channels[c][y*W + x] !== target.channels[c][y*W + x] )
                  ++inner;
      Row( rows, "removal", "nothing changes within " + F( R, 0 ) + " px of the pattern centre (zero order not removed)",
           "0 samples", inner + " samples", inner === 0 );
   }
   for ( const c of (options.unchangedChannels || []) )
   {
      let n = 0;
      for ( let i = 0; i < target.channels[c].length; ++i )
         if ( corrected.channels[c][i] !== target.channels[c][i] )
            ++n;
      Row( rows, "removal", "channel " + "RGB"[c] + " unchanged", "0 samples", n + " samples", n === 0 );
   }
   // mask identity: target - absolute mask = corrected where the clamp is
   // inactive and outside the protected cores
   let mismatch = 0;
   let compared = 0;
   for ( let k = 0; k < absolute.channels.length; ++k )
   {
      const c = (absolute.channels.length === nc) ? k : report.referenceChannel;
      const t = target.channels[c];
      const o = corrected.channels[c];
      const a = absolute.channels[k];
      for ( let i = 0; i < t.length; ++i )
         if ( a[i] !== 0 )
         {
            ++compared;
            if ( Math.fround( t[i] - a[i] ) !== o[i] )
               ++mismatch;
         }
   }
   let core = 0;
   for ( const it of report.removal.rCore )
      core += absolute.channels.length*Math.PI*it.rCore*it.rCore;
   Row( rows, "removal", "mask identity: target - absolute mask = corrected (clamp inactive)",
        "mismatches <= clamped + core", mismatch + " of " + compared + " (clamped " + report.removal.clamped + ", core about " +
        Math.round( core ) + ")", mismatch <= report.removal.clamped + 1.1*core + 10 );
   return { changed, outside };
}

/*
 * Stroke metrics (Sirius, IC2220): coverage by the geometry mask, and per
 * stroke the IoU, centre and radius against the model disc of its order.
 */
function StrokeChecks( rows, L, geometry, W, H, strokesFile, maskFile, kind )
{
   const spec = JSON.parse( fs.readFileSync( path.join( ANNOTATION, strokesFile ), "utf8" ) );
   const png = PNG.ReadPNG( path.join( ANNOTATION, maskFile ) );
   if ( png.width !== W || png.height !== H )
      throw new Error( maskFile + " is " + png.width + "x" + png.height + ", the image " + W + "x" + H );
   const comp = Components( png.values, W, H, 1000 );
   const g = geometry.channels[0];
   const per = [];
   let allIn = 0;
   let allN = 0;
   for ( const s of spec.strokes )
   {
      const sc = (kind === "sirius") ? { x: s.centroid[0], y: s.centroid[1] } : { x: s.outer.cx, y: s.outer.cy };
      let best = null;
      for ( const c of comp.components )
         if ( best === null || Math.hypot( c.cx - sc.x, c.cy - sc.y ) < Math.hypot( best.cx - sc.x, best.cy - sc.y ) )
            best = c;
      const label = best.label;
      // coverage by the geometry mask
      let inside = 0;
      let x0 = W;
      let y0 = H;
      let x1 = 0;
      let y1 = 0;
      for ( let i = 0; i < comp.labels.length; ++i )
         if ( comp.labels[i] === label )
         {
            if ( g[i] > 0 )
               ++inside;
            const x = i % W;
            const y = (i - x)/W;
            x0 = Math.min( x0, x );
            y0 = Math.min( y0, y );
            x1 = Math.max( x1, x );
            y1 = Math.max( y1, y );
         }
      allIn += inside;
      allN += best.area;
      const item = { id: s.id, order: s.order, cut: s.truncated_by_frame, area: best.area, coverage: inside/best.area };
      if ( L !== null )
      {
         const m = 450;
         const bx0 = Math.max( 0, x0 - m );
         const by0 = Math.max( 0, y0 - m );
         const bx1 = Math.min( W, x1 + m + 1 );
         const by1 = Math.min( H, y1 + m + 1 );
         const bw = bx1 - bx0;
         const disc = ModelDisc( L, s.order[0], s.order[1], bx0, by0, bx1, by1 );
         const stroke = new Uint8Array( disc.length );
         let inter = 0;
         let uni = 0;
         for ( let j = 0; j < by1 - by0; ++j )
            for ( let i = 0; i < bw; ++i )
            {
               const q = j*bw + i;
               stroke[q] = (comp.labels[(by0 + j)*W + bx0 + i] === label) ? 1 : 0;
               if ( stroke[q] && disc[q] )
                  ++inter;
               if ( stroke[q] || disc[q] )
                  ++uni;
            }
         item.iou = inter/uni;
         // radial direction from the source to the stroke
         const rx = sc.x - L.star.x;
         const ry = sc.y - L.star.y;
         const rr = Math.hypot( rx, ry );
         const tx = -ry/rr;
         const ty = rx/rr;
         const ms = Moments( stroke, bx0, by0, bw, tx, ty );
         const md = Moments( disc, bx0, by0, bw, tx, ty );
         item.strokeCentre = (kind === "sirius") ? { x: ms.cx, y: ms.cy } : sc;
         if ( kind === "sirius" )
            item.modelCentre = { x: md.cx, y: md.cy };
         else
         {
            // the donut's centre: the centroid of the filled disc of the order
            const filled = ModelDisc( Object.assign( {}, L, { epsilon: 0 } ), s.order[0], s.order[1], bx0, by0, bx1, by1 );
            const mf = Moments( filled, bx0, by0, bw, tx, ty );
            item.modelCentre = { x: mf.cx, y: mf.cy };
            item.outerRadius = Math.sqrt( mf.n/Math.PI );
            item.strokeOuter = s.outer.r;
         }
         item.centreError = Math.hypot( item.modelCentre.x - item.strokeCentre.x, item.modelCentre.y - item.strokeCentre.y );
         item.tangentialStroke = ms.semi;
         item.tangentialModel = md.semi;
      }
      per.push( item );
   }
   return { per, all: allIn/allN };
}

// ----------------------------------------------------------------------------
// Runs
// ----------------------------------------------------------------------------

function DriverInfo( dir )
{
   const f = path.join( dir, "result.txt" );
   if ( !fs.existsSync( f ) )
      return "";
   const line = fs.readFileSync( f, "utf8" ).split( /\r?\n/ ).find( l => /^INFO driver:/.test( l ) );
   return (line !== undefined) ? line.replace( /^INFO driver:\s*/, "" ) : "";
}

function ScoreRun( run, all )
{
   const dir = path.join( OUT, run );
   const report = JSON.parse( fs.readFileSync( path.join( dir, "report.json" ), "utf8" ) );
   const sample = report.sample;
   const config = SAMPLES[sample];
   const rows = [];
   const t0 = Date.now();
   const target = ReadAll( path.join( ROOT, config.file ) );
   const corrected = ReadAll( path.join( dir, "corrected.xisf" ) );
   const geometry = ReadAll( path.join( dir, "mask_geometry.xisf" ) );
   const absolute = ReadAll( path.join( dir, "mask_absolute.xisf" ) );
   const W = target.width;
   const H = target.height;
   const src = (report.report.length > 0) ? report.report[0] : null;
   const L = MainLattice( report );
   const R = (src !== null) ? src.lattices[0] : null;
   const accepted = R !== null && R.accepted;
   const ladder = accepted ? R.ladder : null;
   const offset = (src !== null) ? { x: src.patternCentre.x - src.x, y: src.patternCentre.y - src.y } : null;
   const summary = { run, sample, tag: report.tag, factor: report.plan.factor, sources: report.report.length,
                     timings: report.timings, driver: DriverInfo( dir ), warnings: report.warnings };
   function Ladder( k, ref, tol )
   {
      Row( rows, "geometry", "ladder order " + (k + 1), ref + " +/- " + tol + " px", accepted ? F( ladder[k] ) : "-",
           accepted ? Math.abs( ladder[k] - ref ) <= tol : false );
   }
   function Centre( ref, tol )
   {
      const d = (offset !== null) ? Math.hypot( offset.x - ref[0], offset.y - ref[1] ) : NaN;
      Row( rows, "geometry", "pattern centre - star", "(" + ref[0] + ", " + ref[1] + ") +/- " + tol + " px",
           (offset !== null) ? "(" + F( offset.x ) + ", " + F( offset.y ) + "), off by " + F( d ) : "-", d <= tol );
   }
   function Source( ref, tol, method )
   {
      const d = (src !== null) ? Math.hypot( src.x - ref[0], src.y - ref[1] ) : NaN;
      Row( rows, "source", "source position, method " + method, "(" + ref[0] + ", " + ref[1] + ") +/- " + tol + " px",
           (src !== null) ? "(" + F( src.x, 2 ) + ", " + F( src.y, 2 ) + ") " + src.method + ", off by " + F( d, 2 ) : "-",
           src !== null && d <= tol && src.method === method );
   }
   const rotation = () => Row( rows, "geometry", "rotation", "fitted", (L !== null) ? F( (L.phi || 0)*180/Math.PI, 3 ) + " deg" : "-",
                               null, "fitRotation is off (design 7.12): phi is held at 0" );

   if ( sample === "sirius" )
   {
      const ch = (R !== null) ? R.channels.map( c => c.accepted ) : [];
      Row( rows, "acceptance", "lattice accepted in R, not in G or B", "R yes; G, B no",
           (R !== null) ? "lattice " + R.accepted + ", channels " + ch.join( "/" ) + ", z " + F( R.z, 2 ) : "none",
           accepted && ch[0] === true && ch[1] === false && ch[2] === false );
      Ladder( 0, 905, 25 );
      Ladder( 1, 1886, 20 );
      Ladder( 2, 3057, 20 );
      Row( rows, "geometry", "disc radius", "400 to 415 px", accepted ? F( R.discRadius ) : "-",
           accepted && R.discRadius >= 400 && R.discRadius <= 415 );
      rotation();
      Centre( [ 36, -12 ], 5 );
      Source( [ 5405.2, 3007.6 ], 0.5, "star" );
      const ghosts = (src !== null) ? src.ghost.map( e => e.R0 ) : [];
      for ( const g of [ 338, 400 ] )
      {
         const near = ghosts.filter( r => Math.abs( r - g ) <= 3 );
         Row( rows, "ghost", "ghost edge " + g + " px measured and reported", g + " +/- 3 px",
              ghosts.map( r => F( r ) ).join( ", " ) || "none", near.length > 0 );
      }
      const st = StrokeChecks( rows, accepted ? L : null, geometry, W, H, "strokes.json", "stroke_mask_fullres.png", "sirius" );
      Row( rows, "strokes", "coverage, all strokes", ">= 0.95", F( st.all, 3 ), accepted ? st.all >= 0.95 : null, accepted ? "" : "no accepted lattice: the mask shows the scan geometry" );
      for ( const s of st.per )
      {
         Row( rows, "strokes", s.id + " coverage", ">= 0.94", F( s.coverage, 3 ), accepted ? s.coverage >= 0.94 : null );
         if ( s.iou === undefined )
            continue;
         const uncut = !s.cut;
         if ( [ "S1", "S4", "S5", "S8" ].indexOf( s.id ) >= 0 )
            Row( rows, "strokes", s.id + " IoU with the model disc of order (" + s.order + ")", ">= 0.75", F( s.iou, 3 ), s.iou >= 0.75 );
         else
            Row( rows, "strokes", s.id + " IoU (cut by the frame, not a criterion)", "-", F( s.iou, 3 ), null );
         Row( rows, "strokes", s.id + " model centre - stroke centroid", uncut ? "<= 60 px" : "(cut)", F( s.centreError ),
              uncut ? s.centreError <= 60 : null );
         const e = s.tangentialModel/s.tangentialStroke - 1;
         Row( rows, "strokes", s.id + " tangential semi-axis, model/stroke - 1", uncut ? "within 5 %" : "(cut)",
              F( 100*e ) + " % (" + F( s.tangentialModel ) + " / " + F( s.tangentialStroke ) + ")", uncut ? Math.abs( e ) <= 0.05 : null );
      }
      summary.strokes = st;
   }
   else if ( sample === "ic2220" )
   {
      Row( rows, "acceptance", "lattice accepted (z >= 6, score >= 3x rotated null)", "yes",
           (R !== null) ? R.accepted + ", z " + F( R.z, 2 ) : "none (" + report.candidates.map( c => c.kind + " z " + F( c.z, 2 ) ).join( ", " ) + ")",
           accepted );
      Row( rows, "geometry", "K", "6400 to 6530 px", accepted ? F( R.K ) : "-", accepted && R.K >= 6400 && R.K <= 6530 );
      Row( rows, "geometry", "height", "24.3 +/- 0.5 mm", accepted ? F( R.hMm, 2 ) : "-", accepted && Math.abs( R.hMm - 24.3 ) <= 0.5 );
      rotation();
      Row( rows, "geometry", "epsilon", "0.35 to 0.45", accepted ? F( R.epsilon, 3 ) : "-", accepted && R.epsilon >= 0.35 && R.epsilon <= 0.45 );
      Centre( [ -118, 42 ], 25 );
      Source( [ 1571.9, 3060.8 ], 1, "star" );
      const ghosts = (src !== null) ? src.ghost : [];
      Row( rows, "ghost", "no ghost disc found", "none", ghosts.length + " edges", ghosts.length === 0 );
      const st = StrokeChecks( rows, accepted ? L : null, geometry, W, H, "ic_strokes.json", "ic_stroke_mask_fullres.png", "ic2220" );
      for ( const s of st.per )
      {
         if ( !s.cut )
            Row( rows, "strokes", s.id + " coverage (uncut donut)", ">= 0.75", F( s.coverage, 3 ), accepted ? s.coverage >= 0.75 : null, accepted ? "" : "no accepted lattice: the mask shows the scan geometry" );
         if ( s.iou === undefined )
            continue;
         Row( rows, "strokes", s.id + " IoU with the model donut of order (" + s.order + ")", s.cut ? "(cut)" : ">= 0.60",
              F( s.iou, 3 ), s.cut ? null : s.iou >= 0.60 );
         const centred = [ "D1", "D2", "D4", "D5", "D7", "D8" ].indexOf( s.id ) >= 0;
         Row( rows, "strokes", s.id + " model centre - painted centre", centred ? "<= 70 px" : "(not a criterion)", F( s.centreError ),
              centred ? s.centreError <= 70 : null );
         Row( rows, "strokes", s.id + " model outer radius", s.cut ? "(cut)" : "450 to 520 px",
              F( s.outerRadius ) + " (paint " + F( s.strokeOuter ) + ")", s.cut ? null : s.outerRadius >= 450 && s.outerRadius <= 520 );
      }
      summary.strokes = st;
   }
   else if ( sample !== "ha" && sample !== "oiii" )
   {
      // the M9b samples (the raw contributed subs, R14's IC2220 stacks):
      // scored by tests/local/score-m9b.js
      Row( rows, "acceptance", "lattice accepted", "yes", (R !== null) ? R.accepted + ", z " + F( R.z, 2 ) : "none", accepted,
           "the M9b rows of this sample are in score-m9b.js" );
   }
   else
   {
      // the contributed RCOS pair (R7)
      const isHa = sample === "ha";
      const ref = isHa ? { K: 18817, h: 35.38, X10: 3336, X11: 4794, X20: null, Ro: 1134.7, Ri: 618.3, eps: 0.546,
                           off: [ -51.7, 229.5 ], key: "Ha" } :
                         { K: 19046, h: 35.81, X10: 2559, X11: 3652, X20: 5263, Ro: 1153.4, Ri: 623.4, eps: 0.541,
                           off: [ -85.8, -45.8 ], key: "OIII" };
      const stars = JSON.parse( fs.readFileSync( path.join( RCOS, "star_centres.json" ), "utf8" ) );
      const edge = JSON.parse( fs.readFileSync( path.join( RCOS, "edgefit.json" ), "utf8" ) )[ref.key].registered_sfixed;
      Row( rows, "acceptance", "lattice accepted", "yes", (R !== null) ? R.accepted + ", z " + F( R.z, 2 ) : "none", accepted );
      const extraLattices = (src !== null) ? src.lattices.length - 1 : 0;
      Row( rows, "acceptance", "second lattice (R7: none above about 10 %)", "none",
           (extraLattices > 0) ? src.lattices.slice( 1 ).map( q => "K " + F( q.K ) + " z " + F( q.z, 1 ) ).join( "; " ) : "none",
           extraLattices === 0 );
      if ( accepted )
      {
         const p11 = C.MLRPlateMap( R.s, R.s, R.K );
         const X11 = Math.hypot( p11.x, p11.y );
         for ( const [ name, value, want ] of [ [ "(1,0)", ladder[0], ref.X10 ], [ "(1,1)", X11, ref.X11 ], [ "(2,0)", ladder[1], ref.X20 ] ] )
            if ( want !== null )
               Row( rows, "geometry", "order " + name + " from the pattern centre", want + " +/- 15 px", F( value ),
                    Math.abs( value - want ) <= 15 );
         Row( rows, "geometry", "K", ref.K + " +/- 1 %", F( R.K ) + " (" + F( 100*(R.K/ref.K - 1), 2 ) + " %)", Math.abs( R.K/ref.K - 1 ) <= 0.01 );
         Row( rows, "geometry", "height", ref.h + " mm", F( R.hMm, 2 ) + " mm", null, "reported; tested by the wavelength law" );
         const NA = R.discRadius/Math.sqrt( R.discRadius*R.discRadius + R.K*R.K );
         const hole = C.MLRPupilRadiusOnAxis( R.K, NA, R.epsilon );
         Row( rows, "geometry", "disc radius, outer", ref.Ro + " +/- 1.5 %", F( R.discRadius ) + " (" + F( 100*(R.discRadius/ref.Ro - 1), 2 ) + " %)",
              Math.abs( R.discRadius/ref.Ro - 1 ) <= 0.015 );
         Row( rows, "geometry", "disc radius, hole", ref.Ri + " +/- 1.5 %", F( hole ) + " (" + F( 100*(hole/ref.Ri - 1), 2 ) + " %)",
              Math.abs( hole/ref.Ri - 1 ) <= 0.015 );
         Row( rows, "geometry", "epsilon", ref.eps + " +/- 0.02", F( R.epsilon, 3 ), Math.abs( R.epsilon - ref.eps ) <= 0.02 );
         // per-class gradients in MLROrderClasses() order: (1,0), (1,1), ...
         const g = Array.isArray( L.gradients ) ? L.gradients : [];
         const k = isHa ? C.MLRClassIndex( 1, 0 ) : C.MLRClassIndex( 1, 1 );
         Row( rows, "pupil", isHa ? "first-order gradient g(1,0)" : "diagonal gradient g(1,1)", isHa ? "> +0.5" : "< -0.5",
              F( g[k], 2 ) + " (mean " + F( L.gradient, 2 ) + ")", isHa ? g[k] > 0.5 : g[k] < -0.5 );
         Row( rows, "pupil", "vane shadows", "40.8 and 130.65 deg +/- 1", (L.vanes !== null) ? L.vanes.anglesDeg.join( ", " ) +
              " (" + L.vanes.mode + ")" : "none", null, "the angles are the train's, not fitted (fitVaneWidth fits width, depth, flank)" );
      }
      else
         Row( rows, "geometry", "geometry", "-", "no accepted lattice", false );
      rotation();
      Centre( ref.off, 15 );
      Row( rows, "geometry", "pattern centre - star, R7 registered frame (context)", "(" + F( edge.off[0] ) + ", " + F( edge.off[1] ) + ")",
           (offset !== null) ? "(" + F( offset.x ) + ", " + F( offset.y ) + ")" : "-", null, "R7 measured the section 9.3 value after undoing the registration" );
      if ( src !== null )
         Row( rows, "geometry", "pattern centre vs R7 registered", "(" + F( edge.cp[0] ) + ", " + F( edge.cp[1] ) + ") +/- 15 px",
              "(" + F( src.patternCentre.x ) + ", " + F( src.patternCentre.y ) + "), off by " +
              F( Math.hypot( src.patternCentre.x - edge.cp[0], src.patternCentre.y - edge.cp[1] ) ),
              Math.hypot( src.patternCentre.x - edge.cp[0], src.patternCentre.y - edge.cp[1] ) <= 15 );
      const sp = stars[ref.key];
      Source( [ Math.round( sp.cx*10 )/10, Math.round( sp.cy*10 )/10 ], 5, "spikes" );
      const ghosts = (src !== null) ? src.ghost : [];
      Row( rows, "ghost", "zero order measured about the pattern centre, not removed", "measured; unchanged",
           ghosts.length + " edge(s)" + ghosts.map( e => " R0 " + F( e.R0 ) + " at " + F( Math.hypot( e.cx - src.patternCentre.x,
                                                                                              e.cy - src.patternCentre.y ) ) +
                                                         " px from the pattern centre" ).join( ";" ),
           null, "the unchanged part is the removal row 'nothing changes within ... of the pattern centre'" );
      const warned = report.warnings.some( w => /DynamicAlignment/.test( w ) );
      Row( rows, "stage 0", "non-rigid registration detected and warned", "warning", warned ? "warned" : "no warning", warned );
      if ( accepted )
         all[sample] = { ladder1: ladder[0], hMm: R.hMm };
   }
   GhostChecks( rows, report, src, sample, target, corrected, summary );
   // revision 7: the zero order is removed where its edge is accepted, so
   // "nothing changes within the disc radius of the pattern centre" stays a
   // criterion only for IC2220 (no ghost); G and B of Sirius change only
   // under a ghost accepted in that channel (GhostChecks())
   const img = ImageChecks( rows, run, report, (accepted && sample === "ic2220") ? L : null, target, corrected, geometry,
                            absolute, { unchangedChannels: [], zeroRadius: 0 } );
   summary.changed = img.changed;
   Previews( dir, report, target, corrected, geometry, sample );
   GhostPreviews( dir, report, target, corrected, src );
   summary.strongStretch = StrongPreviews( dir, report, target, corrected, src, L );
   summary.scoreSeconds = (Date.now() - t0)/1000;
   const out = { summary, rows };
   fs.writeFileSync( path.join( dir, "score.json" ), JSON.stringify( out, null, 1 ) );
   return out;
}

// ----------------------------------------------------------------------------
// M9: the centre ghost, the flux check, the second pass (design 9.3, rev. 7)
// ----------------------------------------------------------------------------

function GhostChecks( rows, report, src, sample, target, corrected, summary )
{
   const ghosts = (src !== null) ? (src.ghost || []) : [];
   const edges = (src !== null) ? (src.edges || []) : [];
   const removed = ghosts.filter( g => g.selected && g.accepted );
   summary.ghosts = ghosts.map( g => ( { R0: g.R0, note: g.note, amplitude: (g.perChannel || []).map( p => p.amplitude ),
                                         tests: g.tests } ) );
   const near = ( list, R, tol ) => list.find( e => Math.abs( e.R0 - R ) <= tol );
   if ( sample === "sirius" )
   {
      const e1 = near( edges, 345, 12 );
      const pc = (e1 !== undefined) ? e1.perChannel.map( p => p.R0 ) : [ NaN, NaN, NaN ];
      for ( const [ c, want, tol ] of [ [ 2, 337, 3 ], [ 1, 338, 3 ], [ 0, 350, 5 ] ] )
         Row( rows, "ghost", "edge radius per channel " + "RGB"[c], want + " +/- " + tol + " px", F( pc[c] ),
              Math.abs( pc[c] - want ) <= tol, (e1 !== undefined && !e1.perChannel[c].counted) ? "not counted (z < 5)" : "" );
      const off = (e1 !== undefined) ? [ e1.cx - src.x, e1.cy - src.y ] : [ NaN, NaN ];
      Row( rows, "ghost", "ghost centre - star", "(+34.3, -5.5) +/- 3 px", "(" + F( off[0] ) + ", " + F( off[1] ) + ")",
           Math.hypot( off[0] - 34.3, off[1] + 5.5 ) <= 3 );
      const e2 = near( edges, 400, 4 );
      Row( rows, "ghost", "the 400 px edge measured", "400 +/- 4 px in a channel", (e2 !== undefined) ? F( e2.R0 ) + " z " + F( e2.z, 1 ) +
           (e2.isGhost ? "" : " (below ghost strength)") : "none", e2 !== undefined );
      for ( const R of [ 338, 400 ] )
      {
         const g = near( ghosts, R, 12 );
         Row( rows, "ghost", "ghost " + R + " px accepted and removed", "removed", (g !== undefined) ? g.note +
              " [" + g.perChannel.map( p => (p.accepted ? "+" : "-") ).join( "" ) + "]" : "not a candidate",
              g !== undefined && g.selected && g.accepted );
         if ( g !== undefined && g.tests !== undefined )
         {
            const fl = (g.tests.flatness || []).map( v => (v === null) ? "-" : F( v.ratio, 2 ) ).join( " / " );
            Row( rows, "ghost", "ghost " + R + " px flat (residual step <= 25 %)", "<= 0.25 per accepted channel", fl,
                 (g.tests.flatness || []).every( ( v, c ) => v === null || !g.perChannel[c].accepted || Math.abs( v.ratio ) <= 0.25 ) );
            Row( rows, "ghost", "ghost " + R + " px: halo intact (test 5)", "(i) <= 1, (ii) <= 0.10",
                 "(i) " + (g.tests.haloTolerance || []).map( v => F( v, 2 ) ).join( "/" ) + ", (ii) " +
                 (g.tests.holes || []).map( v => F( v.fraction, 2 ) ).join( "/" ), g.tests.halo === true );
         }
      }
      for ( const R of [ 259, 470 ] )
      {
         const g = near( ghosts, R, 12 );
         Row( rows, "ghost", "the " + R + " px ring not selected", "not removed", (g !== undefined) ? g.note : "not a candidate",
              g === undefined || !g.selected );
      }
   }
   else if ( sample === "ic2220" )
   {
      Row( rows, "ghost", "no ghost term in the output", "none removed", removed.length + " removed", removed.length === 0 );
      const sp = report.candidates.find( c => c.kind === "star" && c.secondPass !== undefined );
      Row( rows, "second pass", "accepted by the second pass", "acceptedBy secondPass, first z 5.5 to 6, second z >= 6",
           (sp !== undefined) ? "tried " + sp.secondPass.tried + ", accepted " + sp.secondPass.accepted + ", first z " +
                                F( sp.secondPass.firstZ, 2 ) + ", second z " + F( sp.secondPass.z, 2 ) + " (" + sp.secondPass.reason + ")"
                              : "no near-miss record",
           sp !== undefined && sp.secondPass.accepted );
   }
   else if ( sample === "ha" || sample === "oiii" )
   {
      const isHa = sample === "ha";
      const rej = (src !== null) ? (src.rejectedCandidates || []) : [];
      const fluxRej = report.candidates.filter( c => c.rejected === "flux" );
      Row( rows, "source", "field stars rejected by the flux check", "the star " + (isHa ? "160" : "102") + " px away rejected",
           fluxRej.map( c => "(" + F( c.x ) + ", " + F( c.y ) + ") ratio " + F( c.fluxCheck.ratio, 2 ) ).join( "; " ) || "none",
           fluxRej.length > 0 );
      const cp = (src !== null) ? src.patternCentre : null;
      const zeroEdges = edges.filter( e => cp !== null && Math.hypot( e.cx - cp.x, e.cy - cp.y ) <= 25 );
      if ( isHa )
      {
         const g = ghosts.find( q => q.R0 >= 1100 && q.R0 <= 1140 );
         Row( rows, "ghost", "zero-order donut about the pattern centre measured", "outer 1100 to 1140 px within 25 px of cp",
              zeroEdges.map( e => F( e.R0 ) + " z " + F( e.z, 1 ) ).join( "; " ) || "none",
              zeroEdges.some( e => e.R0 >= 1100 && e.R0 <= 1140 ) );
         Row( rows, "ghost", "Ha donut accepted and removed", "removed", (g !== undefined) ? g.note : "not a candidate",
              g !== undefined && g.selected && g.accepted );
      }
      else
      {
         const g = ghosts.find( q => Math.abs( q.R0 - 777 ) <= 15 );
         Row( rows, "ghost", "the 777 px edge measured within 25 px of the pattern centre", "777 +/- 15 px",
              zeroEdges.map( e => F( e.R0 ) + " z " + F( e.z, 1 ) ).join( "; " ) || "none",
              zeroEdges.some( e => Math.abs( e.R0 - 777 ) <= 15 ) );
         Row( rows, "ghost", "the 777 px edge: removed as an annulus (R8) or the output unchanged there",
              "R8: removed iff it passes 7.13 as an annulus", (g !== undefined) ? g.note + ", shape " + g.tests.shape +
              ", fFilled " + F( g.tests.fFilled, 0 ) : "not a candidate", (g !== undefined) ? (g.selected && g.accepted) : null,
              "R8 found an annulus; a pass needs its removal" );
      }
   }
}

/*
 * Review images of the ghost region (block 2 crops about the source, the
 * same stretch for before and after): ghost_before.png, ghost_after.png,
 * ghost_removed.png; and the whole frame at block 8: before_b8.png,
 * after_b8.png.
 */
function GhostPreviews( dir, report, target, corrected, src )
{
   const W = target.width;
   const H = target.height;
   const c = report.referenceChannel || 0;
   const t = target.channels[c];
   const o = corrected.channels[c];
   // the same stretch limits for both: from the target
   const tb = Float64Array.from( BlockMean( t, W, H, 8 ).values ).sort();
   const lo8 = tb[Math.floor( 0.05*(tb.length - 1) )];
   const hi8 = tb[Math.floor( 0.995*(tb.length - 1) )];
   for ( const [ name, a ] of [ [ "before_b8.png", t ], [ "after_b8.png", o ] ] )
   {
      const b = BlockMean( a, W, H, 8 );
      const out = new Uint8Array( b.values.length );
      for ( let i = 0; i < out.length; ++i )
      {
         const v = Math.min( 1, Math.max( 0, (b.values[i] - lo8)/((hi8 - lo8) || 1) ) );
         out[i] = Math.round( 255*Math.asinh( 8*v )/Math.asinh( 8 ) );
      }
      PNG.WritePNG( path.join( dir, name ), b.w, b.h, 1, out );
   }
   if ( src === null )
      return;
   let R = 600;
   for ( const g of (src.ghost || []) )
      R = Math.max( R, 1.5*g.R0 );
   const f = 2;
   const x0 = Math.max( 0, Math.floor( src.x - R ) );
   const y0 = Math.max( 0, Math.floor( src.y - R ) );
   const x1 = Math.min( W, Math.ceil( src.x + R ) );
   const y1 = Math.min( H, Math.ceil( src.y + R ) );
   const w = Math.floor( (x1 - x0)/f );
   const h = Math.floor( (y1 - y0)/f );
   const crop = ( a ) =>
   {
      const v = new Float64Array( w*h );
      for ( let j = 0; j < h; ++j )
         for ( let i = 0; i < w; ++i )
         {
            let s = 0;
            for ( let dy = 0; dy < f; ++dy )
               for ( let dx = 0; dx < f; ++dx )
                  s += a[(y0 + j*f + dy)*W + x0 + i*f + dx];
            v[j*w + i] = s/(f*f);
         }
      return v;
   };
   const before = crop( t );
   const after = crop( o );
   // a log stretch from the before crop's percentiles, shared
   const sorted = Float64Array.from( before ).sort();
   const lo = sorted[Math.floor( 0.02*(sorted.length - 1) )];
   const hi = sorted[Math.floor( 0.98*(sorted.length - 1) )];
   const Map8 = v => Math.round( 255*Math.min( 1, Math.max( 0, Math.log( 1 + 50*Math.max( 0, v - lo )/((hi - lo) || 1) )/Math.log( 51 ) ) ) );
   for ( const [ name, a ] of [ [ "ghost_before.png", before ], [ "ghost_after.png", after ] ] )
      PNG.WritePNG( path.join( dir, name ), w, h, 1, Uint8Array.from( a, Map8 ) );
   const diff = new Float64Array( w*h );
   for ( let i = 0; i < diff.length; ++i )
      diff[i] = before[i] - after[i];
   PNG.WritePNG( path.join( dir, "ghost_removed.png" ), w, h, 1, Stretch( diff, 0.0, 0.999 ) );
}

/*
 * Review images the owner can see (M9b): the lattice is 0.2 to 0.5 % of sky
 * on IC2220, so at the b8 stretch before and after look identical. Written
 * at block 8 (the whole frame) and block 2 (the ghost region about the
 * pattern centre):
 *
 *    before_strong.png, after_strong.png     the SAME linear stretch for
 *                     both: black point at the before image's median minus
 *                     1 s, white point at the median plus 2.5 s, with s the
 *                     99.5th percentile of the removed light (before -
 *                     after, reference channel; outside the removed ghosts
 *                     for the whole frame) and at least one block noise
 *                     sigma (three for the ghost region); RGB images per
 *                     channel about each channel's median with the
 *                     reference channel's s
 *    difference.png   before - after, stretched to its own range (0 to its
 *                     99.9th percentile, asinh)
 *    ghost_before_strong.png, ghost_after_strong.png, ghost_difference.png
 *                     the same three about the pattern centre (radius
 *                     1.4 times the largest ghost or the disc radius, at
 *                     least 600 px), the stretch from the crop
 */
function StrongPreviews( dir, report, target, corrected, src, lattice )
{
   const W = target.width;
   const H = target.height;
   const nc = Math.min( target.channels.length, corrected.channels.length );
   const ref = Math.min( report.referenceChannel || 0, nc - 1 );
   const Quantile = ( values, q ) =>
   {
      const s = Float64Array.from( values ).sort();
      return s[Math.min( s.length - 1, Math.max( 0, Math.floor( q*(s.length - 1) ) ) )];
   };
   const Noise = ( v, w ) =>
   {
      const d = [];
      for ( let i = 0; i + 1 < v.length; i += 7 )
         if ( (i + 1) % w !== 0 )
            d.push( Math.abs( v[i + 1] - v[i] ) );
      return 1.4826*Quantile( d, 0.5 )/Math.SQRT2;
   };
   function Write( name, w, h, planes, stats, scale )
   {
      const n = w*h;
      const out = new Uint8Array( n*planes.length );
      for ( let c = 0; c < planes.length; ++c )
      {
         const lo = stats[c] - scale;
         const hi = stats[c] + 2.5*scale;
         for ( let i = 0; i < n; ++i )
         {
            const t = Math.min( 1, Math.max( 0, (planes[c][i] - lo)/((hi - lo) || 1) ) );
            out[i*planes.length + c] = Math.round( 255*t );
         }
      }
      PNG.WritePNG( path.join( dir, name ), w, h, planes.length, out );
   }
   function MakeSet( prefix, f, x0, y0, x1, y1, avoid )
   {
      const w = Math.floor( (x1 - x0)/f );
      const h = Math.floor( (y1 - y0)/f );
      const Crop = ( a ) =>
      {
         const v = new Float64Array( w*h );
         for ( let j = 0; j < h; ++j )
            for ( let i = 0; i < w; ++i )
            {
               let s = 0;
               for ( let dy = 0; dy < f; ++dy )
               {
                  const row = (y0 + j*f + dy)*W + x0 + i*f;
                  for ( let dx = 0; dx < f; ++dx )
                     s += a[row + dx];
               }
               v[j*w + i] = s/(f*f);
            }
         return v;
      };
      const before = [];
      const after = [];
      for ( let c = 0; c < nc; ++c )
      {
         before.push( Crop( target.channels[c] ) );
         after.push( Crop( corrected.channels[c] ) );
      }
      const diff = new Float64Array( w*h );
      for ( let i = 0; i < diff.length; ++i )
         diff[i] = before[ref][i] - after[ref][i];
      // the scale from the removed light, outside the ghost region for the
      // whole frame (the ghost is far brighter than the lattice)
      const positive = [];
      for ( let j = 0, i = 0; j < h; ++j )
         for ( let k = 0; k < w; ++k, ++i )
         {
            if ( !(diff[i] > 0) )
               continue;
            if ( avoid !== undefined && avoid !== null &&
                 Math.hypot( x0 + (k + 0.5)*f - avoid.x, y0 + (j + 0.5)*f - avoid.y ) <= avoid.r )
               continue;
            positive.push( diff[i] );
         }
      const a = (positive.length > 0) ? Quantile( positive, 0.995 ) : 0;
      const sigma = Noise( before[ref], w );
      // at least one block noise sigma for the whole frame (block 8: the
      // lattice of IC2220 is about one such sigma, a disc covers thousands of
      // blocks), three for the ghost region
      const scale = Math.max( a, ((avoid !== undefined) ? 1 : 3)*sigma, 1e-12 );
      const medians = before.map( v => Quantile( v, 0.5 ) );
      const planes = ( list ) => (nc >= 3) ? list.slice( 0, 3 ) : [ list[ref] ];
      const stats = (nc >= 3) ? medians.slice( 0, 3 ) : [ medians[ref] ];
      Write( prefix + "before_strong.png", w, h, planes( before ), stats, scale );
      Write( prefix + "after_strong.png", w, h, planes( after ), stats, scale );
      // the same pair flattened for display (design 7.19's finding: a
      // stretch about the sky cannot show a 0.3 % pattern on a frame whose
      // nebula is several per cent of sky): one smooth background, the
      // median of 8 x 8 cells of the AFTER image (lattice-free, stars
      // clipped by the median), bilinear, subtracted from both, so before -
      // after is unchanged
      if ( avoid !== undefined )
      {
         const cw = Math.ceil( w/8 );
         const chh = Math.ceil( h/8 );
         const flatB = [];
         const flatA = [];
         for ( let c = 0; c < before.length; ++c )
         {
            const cells = new Float64Array( cw*chh );
            for ( let cj = 0; cj < chh; ++cj )
               for ( let ci = 0; ci < cw; ++ci )
               {
                  const v = [];
                  for ( let j = cj*8; j < Math.min( h, cj*8 + 8 ); ++j )
                     for ( let i = ci*8; i < Math.min( w, ci*8 + 8 ); ++i )
                        v.push( after[c][j*w + i] );
                  cells[cj*cw + ci] = Quantile( v, 0.5 );
               }
            const fb = new Float64Array( w*h );
            const fa = new Float64Array( w*h );
            for ( let j = 0; j < h; ++j )
            {
               const gy = Math.min( Math.max( (j + 0.5)/8 - 0.5, 0 ), chh - 1 );
               const y0c = Math.min( Math.floor( gy ), chh - 2 < 0 ? 0 : chh - 2 );
               const ty = (chh > 1) ? gy - y0c : 0;
               for ( let i = 0; i < w; ++i )
               {
                  const gx = Math.min( Math.max( (i + 0.5)/8 - 0.5, 0 ), cw - 1 );
                  const x0c = Math.min( Math.floor( gx ), cw - 2 < 0 ? 0 : cw - 2 );
                  const tx = (cw > 1) ? gx - x0c : 0;
                  const x1c = Math.min( x0c + 1, cw - 1 );
                  const y1c = Math.min( y0c + 1, chh - 1 );
                  const bg = (1 - ty)*((1 - tx)*cells[y0c*cw + x0c] + tx*cells[y0c*cw + x1c]) +
                             ty*((1 - tx)*cells[y1c*cw + x0c] + tx*cells[y1c*cw + x1c]);
                  fb[j*w + i] = before[c][j*w + i] - bg;
                  fa[j*w + i] = after[c][j*w + i] - bg;
               }
            }
            flatB.push( fb );
            flatA.push( fa );
         }
         const zero = stats.map( () => 0 );
         Write( prefix + "before_strong_flat.png", w, h, planes( flatB ), zero, scale );
         Write( prefix + "after_strong_flat.png", w, h, planes( flatA ), zero, scale );
      }
      PNG.WritePNG( path.join( dir, prefix + "difference.png" ), w, h, 1, Stretch( diff, 0.0, 0.999 ) );
      return { block: f, x0, y0, width: w, height: h, scale, removed995: a, noise: sigma, median: medians[ref] };
   }
   let avoid = null;
   if ( src !== null )
   {
      let Ra = 0;
      for ( const g of (src.ghost || []) )
         if ( g.selected && g.accepted )
            Ra = Math.max( Ra, 1.2*(g.R0 || 0) );
      if ( Ra > 0 )
         avoid = { x: src.patternCentre.x, y: src.patternCentre.y, r: Ra };
   }
   const info = { frame: MakeSet( "", 8, 0, 0, W - (W % 8), H - (H % 8), avoid ) };
   if ( src !== null )
   {
      let R = 600;
      for ( const g of (src.ghost || []) )
         R = Math.max( R, 1.4*(g.R0 || 0) );
      if ( lattice !== null && lattice !== undefined && lattice.discRadius > 0 )
         R = Math.max( R, 1.4*lattice.discRadius );
      const cx = (src.patternCentre !== undefined) ? src.patternCentre.x : src.x;
      const cy = (src.patternCentre !== undefined) ? src.patternCentre.y : src.y;
      const x0 = Math.max( 0, Math.floor( cx - R ) );
      const y0 = Math.max( 0, Math.floor( cy - R ) );
      const x1 = Math.min( W, Math.ceil( cx + R ) );
      const y1 = Math.min( H, Math.ceil( cy + R ) );
      if ( x1 - x0 >= 16 && y1 - y0 >= 16 )
         info.ghost = MakeSet( "ghost_", 2, x0, y0, x1, y1 );
   }
   fs.writeFileSync( path.join( dir, "strong_stretch.json" ), JSON.stringify( info, null, 1 ) );
   return info;
}

// ----------------------------------------------------------------------------
// Previews
// ----------------------------------------------------------------------------

function BlockMean( a, W, H, f )
{
   const w = Math.ceil( W/f );
   const h = Math.ceil( H/f );
   const out = new Float64Array( w*h );
   const n = new Float64Array( w*h );
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         const q = Math.floor( y/f )*w + Math.floor( x/f );
         out[q] += a[y*W + x];
         n[q] += 1;
      }
   for ( let q = 0; q < out.length; ++q )
      out[q] /= n[q];
   return { w, h, values: out };
}

function Stretch( values, lo, hi )
{
   const s = Float64Array.from( values ).sort();
   const a = s[Math.floor( lo*(s.length - 1) )];
   const b = s[Math.floor( hi*(s.length - 1) )];
   const out = new Uint8Array( values.length );
   for ( let i = 0; i < values.length; ++i )
   {
      const t = Math.min( 1, Math.max( 0, (values[i] - a)/((b - a) || 1) ) );
      out[i] = Math.round( 255*Math.asinh( 8*t )/Math.asinh( 8 ) );
   }
   return out;
}

function Previews( dir, report, target, corrected, geometry, sample )
{
   const f = 8;
   const W = target.width;
   const H = target.height;
   const c = report.referenceChannel || 0;
   const bg = BlockMean( target.channels[c], W, H, f );
   const grey = Stretch( bg.values, 0.05, 0.995 );
   const gm = BlockMean( geometry.channels[0], W, H, f );
   let strokes = null;
   const maskFile = (sample === "sirius") ? "stroke_mask_fullres.png" : ((sample === "ic2220") ? "ic_stroke_mask_fullres.png" : null);
   if ( maskFile !== null )
   {
      const p = PNG.ReadPNG( path.join( ANNOTATION, maskFile ) );
      strokes = BlockMean( p.values, W, H, f );
   }
   const w = bg.w;
   const h = bg.h;
   function Edge( v, i )
   {
      const x = i % w;
      const y = (i - x)/w;
      const inside = v[i] >= 0.5;
      for ( const [ dx, dy ] of [ [ 1, 0 ], [ -1, 0 ], [ 0, 1 ], [ 0, -1 ] ] )
      {
         const xx = x + dx;
         const yy = y + dy;
         if ( xx >= 0 && yy >= 0 && xx < w && yy < h && (v[yy*w + xx] >= 0.5) !== inside )
            return true;
      }
      return false;
   }
   const rgb = new Uint8Array( 3*w*h );
   for ( let i = 0; i < w*h; ++i )
   {
      rgb[3*i] = rgb[3*i + 1] = rgb[3*i + 2] = grey[i];
      if ( strokes !== null && Edge( strokes.values, i ) )
      {
         rgb[3*i] = 255;
         rgb[3*i + 1] = 40;
         rgb[3*i + 2] = 40;
      }
      if ( Edge( gm.values, i ) )
      {
         rgb[3*i] = 40;
         rgb[3*i + 1] = 255;
         rgb[3*i + 2] = 40;
      }
   }
   PNG.WritePNG( path.join( dir, "overlay_b8.png" ), w, h, 3, rgb );
   const diff = new Float32Array( W*H );
   for ( let i = 0; i < diff.length; ++i )
      diff[i] = target.channels[c][i] - corrected.channels[c][i];
   const dm = BlockMean( diff, W, H, f );
   PNG.WritePNG( path.join( dir, "removed_b8.png" ), w, h, 1, Stretch( dm.values, 0.0, 0.999 ) );
}

// ----------------------------------------------------------------------------

function Format( result )
{
   const s = result.summary;
   const lines = [ "", "== " + s.run + " (sample " + s.sample + ", fit factor " + s.factor + ", " + s.sources + " source(s))",
                   "   timings: " + Object.keys( s.timings ).map( k => k + " " + s.timings[k].toFixed( 1 ) + " s" ).join( ", " ),
                   "   driver: " + s.driver ];
   for ( const w of s.warnings )
      lines.push( "   warning: " + w );
   for ( const r of result.rows )
      lines.push( "   " + r.status.padEnd( 5 ) + " " + (r.group + ": " + r.criterion).padEnd( 72 ) + " target " + r.target +
                  "; got " + r.value + (r.note ? "  [" + r.note + "]" : "") );
   const n = result.rows.filter( r => r.status === "pass" ).length;
   const k = result.rows.filter( r => r.status === "FAIL" ).length;
   lines.push( "   " + n + " pass, " + k + " FAIL, " + (result.rows.length - n - k) + " n/t" );
   return lines;
}

function Main()
{
   let runs = process.argv.slice( 2 );
   if ( runs.length === 0 )
      runs = fs.readdirSync( OUT ).filter( d => fs.existsSync( path.join( OUT, d, "report.json" ) ) &&
                                                fs.existsSync( path.join( OUT, d, "corrected.xisf" ) ) ).sort();
   const all = {};
   const lines = [ "MicrolensReflectionRemoval local harness scores (design 9.3); private, not for the repository" ];
   for ( const run of runs )
   {
      try
      {
         const r = ScoreRun( run, all );
         for ( const l of Format( r ) )
            lines.push( l );
      }
      catch ( x )
      {
         lines.push( "", "== " + run + ": scoring failed: " + (x.stack || x) );
      }
   }
   if ( all.ha !== undefined && all.oiii !== undefined )
   {
      const ratio = all.ha.ladder1/all.oiii.ladder1;
      const dh = Math.abs( all.ha.hMm/all.oiii.hMm - 1 );
      lines.push( "", "== wavelength law (ha, oiii)" );
      lines.push( "   " + ((Math.abs( ratio - 1.3035 ) <= 0.004) ? "pass " : "FAIL ") + " first-order ratio Ha/OIII: target 1.3035 +/- 0.004; got " +
                  ratio.toFixed( 4 ) );
      lines.push( "   " + ((dh <= 0.02) ? "pass " : "FAIL ") + " heights within 2 % of each other: got " + all.ha.hMm.toFixed( 2 ) + " and " +
                  all.oiii.hMm.toFixed( 2 ) + " mm (" + (100*dh).toFixed( 2 ) + " %)" );
   }
   fs.writeFileSync( path.join( OUT, "scores.txt" ), lines.join( "\n" ) + "\n" );
   console.log( lines.join( "\n" ) );
}

Main();

// ----------------------------------------------------------------------------
// EOF score.js - Released 2026-11-29
