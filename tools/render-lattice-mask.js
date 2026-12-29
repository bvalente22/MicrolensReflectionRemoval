// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js development tooling (not shipped)
// ----------------------------------------------------------------------------
// render-lattice-mask.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.22
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Renders the microlens LATTICE model of one star (design section 4.1; the
 * zero-order ghost disc is excluded) at the full resolution of a target XISF
 * image, with the project's own MLRForwardModel and MLRRenderer, from
 * already-fitted parameters. An interim tool until the fitting pipeline
 * (M5 to M8) exists.
 *
 * Usage:
 *
 *    node tools/render-lattice-mask.js <target.xisf> --params <file.json>
 *         [--out <base>] [--absolute] [--preview-factor 8]
 *         [--overlay] [--overlay-factor 6]
 *         [--star x,y] [--S px] [--disc px] [--s sine] [--N ratio --R0 px]
 *         [--phi-deg deg] [--offset dx,dy] [--max-order n] [--edge px]
 *         [--band w] [--amps a10,a11,a20,a21,a22] [--channel c]
 *
 * Writes <base>.xisf (mono Float32, bounds 0:1, Gray), <base>.png (preview,
 * block mean by --preview-factor) and, with --overlay, <base>-overlay.png: a
 * fresh star-suppressed, radially-flattened view of the target channel with
 * the mask outlines drawn on it, plus a correlation check printed to stdout.
 *
 * Values: by default the model is divided by its peak, so the brightest
 * lattice disc is 1.0. --absolute writes the model in the target's own linear
 * units for the fitted channel (the amplitudes are disc steps in image
 * units).
 *
 * Parameter file (JSON; command-line options override it):
 *
 *    {
 *       "star":       { "x": px, "y": px },          core convention: pixel centres at integers
 *       "lattice":    { "S": px, "discRadius": px, "s": sine        (or "N" and "R0": K = 2 N R0),
 *                       "phiDeg": deg, "offset": [ dx, dy ], "maxOrder": 2,
 *                       "edgeWidth": px, "band": 0, "epsilon": 0 },
 *       "amplitudes": { "1,0": A, "1,1": A, "2,0": A, "2,1": A, "2,2": A },   keyed by class (|m|,|n|) unordered
 *       "channel":    0,
 *       "reference":  { "zeroOrder": { "R0": px, "offset": [ dx, dy ] } }  overlay outline only, never in the mask
 *    }
 *
 * offset is the pixel offset of the pattern centre (the zero-order position
 * of the lattice) from the star; it sets the chief-ray tilt (a0,b0) through
 * the exact inverse plate map, MLRTiltFromOffset().
 */

"use strict";

const fs = require( "node:fs" );
const path = require( "node:path" );
const PJSRNode = require( "./pjsr-node.js" );
const XISF = require( "./xisf-node.js" );
const PNG = require( "./png-node.js" );

const ROOT = path.resolve( __dirname, ".." );
const CORE = path.join( ROOT, "src", "core" );

// ----------------------------------------------------------------------------
// Arguments and parameters
// ----------------------------------------------------------------------------

function Usage( message )
{
   if ( message )
      console.error( "error: " + message );
   console.error( "usage: node tools/render-lattice-mask.js <target.xisf> --params <file.json> [--out <base>] " +
                  "[--absolute] [--overlay] [--preview-factor n] [--overlay-factor n] [parameter overrides]" );
   process.exit( 2 );
}

function ParseArguments( argv )
{
   const a = { target: null, params: null, out: null, absolute: false, overlay: false,
               previewFactor: 8, overlayFactor: 6, overrides: {} };
   const numberList = v => v.split( "," ).map( Number );
   for ( let i = 0; i < argv.length; ++i )
   {
      const arg = argv[i];
      const Next = () =>
      {
         if ( i + 1 >= argv.length )
            Usage( arg + " needs a value" );
         return argv[++i];
      };
      switch ( arg )
      {
      case "--params":
         a.params = Next();
         break;
      case "--out":
         a.out = Next();
         break;
      case "--absolute":
         a.absolute = true;
         break;
      case "--overlay":
         a.overlay = true;
         break;
      case "--preview-factor":
         a.previewFactor = Number( Next() );
         break;
      case "--overlay-factor":
         a.overlayFactor = Number( Next() );
         break;
      case "--star":
         a.overrides.star = numberList( Next() );
         break;
      case "--S":
      case "--disc":
      case "--s":
      case "--N":
      case "--R0":
      case "--max-order":
      case "--edge":
      case "--band":
      case "--channel":
      case "--phi-deg":
         a.overrides[arg.slice( 2 )] = Number( Next() );
         break;
      case "--offset":
         a.overrides.offset = numberList( Next() );
         break;
      case "--amps":
         a.overrides.amps = numberList( Next() );
         break;
      case "--help":
      case "-h":
         Usage();
         break;
      default:
         if ( arg.startsWith( "--" ) )
            Usage( "unknown option " + arg );
         if ( a.target !== null )
            Usage( "more than one target image" );
         a.target = arg;
      }
   }
   if ( a.target === null )
      Usage( "no target image" );
   if ( !(a.previewFactor >= 1) || !(a.overlayFactor >= 1) )
      Usage( "factors must be at least 1" );
   return a;
}

/*
 * Merges the parameter file and the overrides into one flat parameter set,
 * and checks it.
 */
function ResolveParameters( args, classes )
{
   const file = (args.params !== null) ? JSON.parse( fs.readFileSync( args.params, "utf8" ) ) : {};
   const L = file.lattice || {};
   const o = args.overrides;
   const Pick = ( key, fileValue, fallback ) => (o[key] !== undefined) ? o[key] :
                                                ((fileValue !== undefined && fileValue !== null) ? fileValue : fallback);
   const p = {
      starX: (o.star !== undefined) ? o.star[0] : (file.star ? file.star.x : NaN),
      starY: (o.star !== undefined) ? o.star[1] : (file.star ? file.star.y : NaN),
      S: Pick( "S", L.S, NaN ),
      discRadius: Pick( "disc", L.discRadius, NaN ),
      s: Pick( "s", L.s, NaN ),
      N: Pick( "N", L.N, NaN ),
      R0: Pick( "R0", L.R0, NaN ),
      phiDeg: Pick( "phi-deg", L.phiDeg, 0 ),
      offset: (o.offset !== undefined) ? o.offset : (L.offset || [ 0, 0 ]),
      maxOrder: Pick( "max-order", L.maxOrder, 2 ),
      edgeWidth: Pick( "edge", L.edgeWidth, 0 ),
      band: Pick( "band", L.band, 0 ),
      epsilon: (L.epsilon > 0) ? L.epsilon : 0,
      channel: Pick( "channel", file.channel, 0 ),
      reference: file.reference || null,
      amplitudes: null
   };
   if ( !(isFinite( p.starX ) && isFinite( p.starY )) )
      throw new Error( "the star position is missing (star.x, star.y or --star)" );
   if ( !(p.S > 0) )
      throw new Error( "the lattice spacing S is missing" );
   if ( !(p.s > 0) && !(p.N > 0 && p.R0 > 0) )
      throw new Error( "the geometry needs the grating sine s, or N together with the zero-order R0" );
   if ( !(p.discRadius > 0) && !(p.R0 > 0) )
      throw new Error( "the lattice disc radius is missing (discRadius, or R0 with N)" );
   if ( p.offset.length !== 2 || !p.offset.every( isFinite ) )
      throw new Error( "offset must be two numbers" );

   // amplitudes, in MLROrderClasses() order
   const cls = classes( p.maxOrder );
   if ( o.amps !== undefined )
   {
      if ( o.amps.length !== cls.length )
         throw new Error( "--amps needs " + cls.length + " values, in the order " + cls.map( c => c.id ).join( " " ) );
      p.amplitudes = o.amps.slice();
   }
   else if ( file.amplitudes )
      p.amplitudes = cls.map( c =>
      {
         const v = file.amplitudes[c.id];
         if ( v === undefined )
            throw new Error( "amplitudes: class " + c.id + " is missing" );
         return v;
      } );
   else
      p.amplitudes = cls.map( () => 1 );
   if ( !p.amplitudes.every( v => v >= 0 && isFinite( v ) ) || !p.amplitudes.some( v => v > 0 ) )
      throw new Error( "amplitudes must be non-negative, and at least one positive" );
   p.classIds = cls.map( c => c.id );
   return p;
}

// ----------------------------------------------------------------------------
// Model
// ----------------------------------------------------------------------------

/*
 * The lattice geometry and the star (with its tilt) from the parameters,
 * through the core forward model.
 */
function BuildModel( C, p, spacingFactor )
{
   const S = p.S*((spacingFactor > 0) ? spacingFactor : 1);
   const g = { S, phi: p.phiDeg*Math.PI/180, epsilon: p.epsilon, band: p.band, maxOrder: p.maxOrder };
   if ( p.N > 0 && p.R0 > 0 )
   {
      g.N = p.N;
      g.R0 = p.R0;
      if ( p.discRadius > 0 )
         g.discRadiusOverride = p.discRadius;
   }
   else
   {
      // K from S and s; the disc NA from the fitted lattice disc radius
      g.s = p.s;
      g.R0 = p.discRadius;
   }
   const geometry = C.MLRGeometryFromPixel( g );
   const tilt = C.MLRTiltFromOffset( p.offset[0], p.offset[1], geometry.K );
   const star = { x: p.starX, y: p.starY, a0: tilt.a, b0: tilt.b };
   return { geometry, star };
}

function RenderLattice( C, tile, model, amplitudes, edgeWidth )
{
   const out = new Float32Array( tile.width*tile.height );
   C.MLRRenderReflectorModel( tile, model.star, null, model.geometry, { zero: 0, lattice: amplitudes }, { out, edgeWidth } );
   return out;
}

// ----------------------------------------------------------------------------
// Image helpers (tool side)
// ----------------------------------------------------------------------------

function BlockMean( data, width, height, f )
{
   const w = Math.floor( width/f );
   const h = Math.floor( height/f );
   const out = new Float32Array( w*h );
   for ( let y = 0; y < h*f; ++y )
   {
      const row = y*width;
      const orow = Math.floor( y/f )*w;
      for ( let x = 0; x < w*f; ++x )
         out[orow + Math.floor( x/f )] += data[row + x];
   }
   const inv = 1/(f*f);
   for ( let k = 0; k < out.length; ++k )
      out[k] *= inv;
   return { data: out, width: w, height: h };
}

function MinMaxFilterDisc( data, w, h, radius, isMin )
{
   const offsets = [];
   for ( let dy = -radius; dy <= radius; ++dy )
      for ( let dx = -radius; dx <= radius; ++dx )
         if ( dx*dx + dy*dy <= radius*radius )
            offsets.push( [ dx, dy ] );
   const out = new Float32Array( w*h );
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x )
      {
         let v = isMin ? Infinity : -Infinity;
         for ( const [ dx, dy ] of offsets )
         {
            const xx = Math.min( Math.max( x + dx, 0 ), w - 1 );
            const yy = Math.min( Math.max( y + dy, 0 ), h - 1 );
            const u = data[yy*w + xx];
            if ( isMin ? u < v : u > v )
               v = u;
         }
         out[y*w + x] = v;
      }
   return out;
}

function Percentile( data, q )
{
   const a = Float32Array.from( data ).sort();
   return a[Math.min( a.length - 1, Math.max( 0, Math.round( q*(a.length - 1) ) ) )];
}

/*
 * Residual relative to an azimuthal median about (cx, cy), in grid pixels.
 */
function RadialRelativeResidual( data, w, h, cx, cy )
{
   const bins = new Map();
   const ri = new Int32Array( w*h );
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x )
      {
         const r = Math.floor( Math.hypot( x - cx, y - cy ) );
         ri[y*w + x] = r;
         let b = bins.get( r );
         if ( b === undefined )
            bins.set( r, b = [] );
         b.push( data[y*w + x] );
      }
   const rmax = Math.max( ...bins.keys() );
   const prof = new Float64Array( rmax + 1 ).fill( NaN );
   for ( const [ r, v ] of bins )
   {
      v.sort( ( a, b ) => a - b );
      const n = v.length;
      prof[r] = (n % 2) ? v[(n - 1)/2] : (v[n/2 - 1] + v[n/2])/2;
   }
   const bg = Percentile( data, 0.005 ) - 1e-6;
   const rel = new Float32Array( w*h );
   for ( let k = 0; k < w*h; ++k )
   {
      const m = prof[ri[k]];
      rel[k] = (data[k] - m)/Math.max( m - bg, 1e-7 );
   }
   return rel;
}

function Correlation( a, b, use )
{
   let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
   for ( let k = 0; k < a.length; ++k )
      if ( use[k] )
      {
         ++n;
         sa += a[k];
         sb += b[k];
         saa += a[k]*a[k];
         sbb += b[k]*b[k];
         sab += a[k]*b[k];
      }
   const va = saa - sa*sa/n;
   const vb = sbb - sb*sb/n;
   return (va > 0 && vb > 0) ? (sab - sa*sb/n)/Math.sqrt( va*vb ) : NaN;
}

/*
 * Correlation of a with b shifted by (dx, dy) grid pixels (b sampled at
 * x - dx, y - dy).
 */
function ShiftedCorrelation( a, b, use, w, h, dx, dy )
{
   const bs = new Float32Array( w*h );
   const u = new Uint8Array( w*h );
   for ( let y = 0; y < h; ++y )
   {
      const ys = y - dy;
      if ( ys < 0 || ys >= h )
         continue;
      for ( let x = 0; x < w; ++x )
      {
         const xs = x - dx;
         if ( xs < 0 || xs >= w )
            continue;
         bs[y*w + x] = b[ys*w + xs];
         u[y*w + x] = use[y*w + x];
      }
   }
   return Correlation( a, bs, u );
}

/*
 * Outline pixels of the region value >= threshold (4-neighbour boundary).
 */
function Outline( data, w, h, threshold )
{
   const out = new Uint8Array( w*h );
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x )
      {
         const k = y*w + x;
         if ( data[k] < threshold )
            continue;
         if ( x === 0 || y === 0 || x === w - 1 || y === h - 1 ||
              data[k - 1] < threshold || data[k + 1] < threshold || data[k - w] < threshold || data[k + w] < threshold )
            out[k] = 1;
      }
   return out;
}

// ----------------------------------------------------------------------------
// Outputs
// ----------------------------------------------------------------------------

function Keywords( p, args, header, metadata, peak, sourceName )
{
   const K = [];
   const Add = ( name, value, comment ) => K.push( { name, value, comment } );
   Add( "IMAGETYP", "Model mask", "Rendered model, not image data" );
   Add( "OBJECT", "Microlens lattice model", "Zero-order ghost disc excluded" );
   Add( "MLRMODEL", "lattice-only", "Lattice orders only; order (0,0) excluded" );
   Add( "MLRNORM", args.absolute ? "absolute" : "peak", args.absolute ? "Values in target linear units" : "Divided by the peak; brightest disc = 1" );
   Add( "MLRPEAK", Number( peak.toPrecision( 6 ) ), "Model peak in target linear units" );
   Add( "MLRSRC", sourceName, "Target image (header read only)" );
   Add( "MLRCHAN", p.channel, "Target channel the amplitudes were fitted on" );
   Add( "MLRSTARX", p.starX, "Star x, px, pixel centres at integers" );
   Add( "MLRSTARY", p.starY, "Star y, px, pixel centres at integers" );
   Add( "MLRS", p.S, "First-order spacing S, px" );
   Add( "MLRDISC", p.discRadius > 0 ? p.discRadius : p.R0, "Lattice disc radius on axis, px" );
   if ( p.s > 0 && !(p.N > 0) )
      Add( "MLRGSIN", p.s, "Grating sine s = lambda/p" );
   if ( p.N > 0 )
      Add( "MLRFRAT", p.N, "Focal ratio N" );
   Add( "MLRK", Number( metadata.K.toFixed( 3 ) ), "Plate constant K = 2h/sImg, px" );
   Add( "MLRPHI", p.phiDeg, "Lattice rotation, deg" );
   Add( "MLROFFX", p.offset[0], "Pattern centre minus star, x, px" );
   Add( "MLROFFY", p.offset[1], "Pattern centre minus star, y, px" );
   Add( "MLRMAXO", p.maxOrder, "Highest lattice order modelled" );
   Add( "MLREDGE", p.edgeWidth, "Disc edge softening, px" );
   Add( "MLRBAND", p.band, "Relative passband width" );
   for ( let c = 0; c < p.classIds.length; ++c )
      Add( "MLRA" + p.classIds[c].replace( ",", "" ), p.amplitudes[c], "Class (" + p.classIds[c] + ") disc step, image units" );
   Add( "COMMENT", "", "Interim lattice-only model mask from already-fitted parameters" );
   Add( "COMMENT", "", "(docs/research/05-sample-data-analysis.md); not a pipeline fit." );
   Add( "COMMENT", "", "In PixInsight pixel centres are at +0.5: star at (" +
        (p.starX + 0.5).toFixed( 1 ) + ", " + (p.starY + 0.5).toFixed( 1 ) + ")." );
   Add( "HISTORY", "", "render-lattice-mask.js with MLRForwardModel.js and MLRRenderer.js" );
   for ( const name of [ "XPIXSZ", "XBINNING", "FOCALLEN", "WBPPCROP" ] )
   {
      const k = header.keywords.find( e => e.name === name );
      if ( k !== undefined )
         K.push( { name, value: (/^'/.test( k.value ) ? k.value.slice( 1, -1 ).replace( /''/g, "'" ).trim() : Number( k.value )), comment: k.comment } );
   }
   return K;
}

function GreyPreview( model, W, H, f, scale )
{
   const b = BlockMean( model, W, H, f );
   const px = new Uint8Array( b.width*b.height );
   for ( let k = 0; k < px.length; ++k )
      px[k] = Math.max( 0, Math.min( 255, Math.round( 255*b.data[k]*scale ) ) );
   return { width: b.width, height: b.height, pixels: px };
}

/*
 * The fresh residual view of the target channel with the mask outlines, and
 * the correlation checks. Returns a text report.
 */
function Overlay( C, args, p, image, model, overlayPath )
{
   const f = args.overlayFactor;
   const W = image.width;
   const H = image.height;
   const report = [];
   const channel = XISF.ReadXISFChannel( args.target, image, p.channel );
   const red = BlockMean( channel, W, H, f );
   const w = red.width;
   const h = red.height;
   const radius = Math.max( 1, Math.round( 25/f ) );
   const opened = MinMaxFilterDisc( MinMaxFilterDisc( red.data, w, h, radius, true ), w, h, radius, false );
   const cx = (p.starX - (f - 1)/2)/f;
   const cy = (p.starY - (f - 1)/2)/f;
   const rel = RadialRelativeResidual( opened, w, h, cx, cy );

   // the model on the same reduced grid
   const tile = C.MLRNewTile( 0, 0, w, h, f );
   const support = RenderLattice( C, tile, model, p.amplitudes.map( () => 1 ), p.edgeWidth );
   const weighted = RenderLattice( C, tile, model, p.amplitudes, p.edgeWidth );
   let zero = null;
   const ref = p.reference && p.reference.zeroOrder;
   if ( ref && ref.R0 > 0 )
   {
      const zg = C.MLRGeometryFromPixel( { R0: ref.R0, s: model.geometry.s, S: model.geometry.S } );
      const off = ref.offset || [ 0, 0 ];
      const t = C.MLRTiltFromOffset( off[0], off[1], zg.K );
      zero = C.MLRRenderZeroOrder( tile, { x: p.starX, y: p.starY, a0: t.a, b0: t.b }, zg, {} );
   }

   // checks: annulus outside the ghost disc and the saturated core
   const rIn = ((ref && ref.R0 > 0) ? ref.R0 + 60 : 450)/f;
   const rOut = (2*p.S*Math.SQRT2 + (p.discRadius || p.R0))/f;
   const use = new Uint8Array( w*h );
   const clipped = new Float32Array( w*h );
   for ( let y = 0; y < h; ++y )
      for ( let x = 0; x < w; ++x )
      {
         const k = y*w + x;
         const r = Math.hypot( x - cx, y - cy );
         use[k] = (r >= rIn && r <= rOut && isFinite( rel[k] )) ? 1 : 0;
         clipped[k] = Math.max( -0.2, Math.min( 0.2, rel[k] ) );
      }
   let inSum = 0, inN = 0, outSum = 0, outN = 0;
   for ( let k = 0; k < w*h; ++k )
      if ( use[k] )
      {
         if ( support[k] >= 0.5 )
         {
            inSum += clipped[k];
            ++inN;
         }
         else if ( support[k] < 0.02 )
         {
            outSum += clipped[k];
            ++outN;
         }
      }
   report.push( "overlay: factor " + f + ", annulus " + (rIn*f).toFixed( 0 ) + " to " + (rOut*f).toFixed( 0 ) + " px" );
   report.push( "   mean relative residual inside discs " + (inSum/inN).toFixed( 4 ) + " (" + inN + " px), in lanes/outside " +
                (outSum/outN).toFixed( 4 ) + " (" + outN + " px)" );
   const c0 = Correlation( clipped, weighted, use );
   report.push( "   correlation residual vs model at the fitted position: " + c0.toFixed( 4 ) );
   let best = { c: -Infinity, dx: 0, dy: 0 };
   const span = Math.ceil( 96/f );
   for ( let dy = -span; dy <= span; ++dy )
      for ( let dx = -span; dx <= span; ++dx )
      {
         const c = ShiftedCorrelation( clipped, weighted, use, w, h, dx, dy );
         if ( c > best.c )
            best = { c, dx, dy };
      }
   report.push( "   shift scan +/-" + span*f + " px: best " + best.c.toFixed( 4 ) + " at (" + best.dx*f + ", " + best.dy*f + ") px" );
   const scan = [];
   for ( let sf = 0.90; sf <= 1.1001; sf += 0.025 )
   {
      const m = BuildModel( C, p, sf );
      const c = Correlation( clipped, RenderLattice( C, tile, m, p.amplitudes, p.edgeWidth ), use );
      scan.push( "S x" + sf.toFixed( 3 ) + " " + c.toFixed( 4 ) );
   }
   report.push( "   spacing scan: " + scan.join( ", " ) );

   // image: crop around the pattern, left plain, right with outlines
   const half = Math.ceil( rOut + 40/f );
   const x0 = Math.max( 0, Math.floor( cx - half ) );
   const x1 = Math.min( w, Math.ceil( cx + half ) );
   const y0 = Math.max( 0, Math.floor( cy - half ) );
   const y1 = Math.min( h, Math.ceil( cy + half ) );
   const cw = x1 - x0;
   const ch = y1 - y0;
   const gap = 8;
   const ow = 2*cw + gap;
   const rgb = new Uint8Array( ow*ch*3 ).fill( 255 );
   const latLine = Outline( support, w, h, 0.5 );
   const zeroLine = (zero !== null) ? Outline( zero, w, h, 0.5 ) : null;
   for ( let y = 0; y < ch; ++y )
      for ( let x = 0; x < cw; ++x )
      {
         const k = (y + y0)*w + x + x0;
         const v = Math.round( 255*(clipped[k] + 0.2)/0.4 );
         for ( const panel of [ 0, 1 ] )
         {
            const o = (y*ow + panel*(cw + gap) + x)*3;
            let c = [ v, v, v ];
            if ( panel === 1 && latLine[k] )
               c = [ 0, 230, 255 ];
            else if ( panel === 1 && zeroLine !== null && zeroLine[k] )
               c = [ 255, 220, 0 ];
            rgb[o] = c[0];
            rgb[o + 1] = c[1];
            rgb[o + 2] = c[2];
         }
      }
   PNG.WritePNG( overlayPath, ow, ch, 3, rgb );
   report.push( "   wrote " + overlayPath + " (" + ow + "x" + ch + "; crop x " + x0*f + "-" + x1*f + ", y " + y0*f + "-" + y1*f +
                " full-res px; left: residual, right: cyan = lattice mask outline at half height" +
                (zeroLine !== null ? ", yellow = excluded zero-order disc" : "") + ")" );
   return report;
}

// ----------------------------------------------------------------------------
// Main
// ----------------------------------------------------------------------------

function Main()
{
   const args = ParseArguments( process.argv.slice( 2 ) );
   const C = PJSRNode.Load( path.join( CORE, "MLRRenderer.js" ) ).context;
   const Meta = PJSRNode.Load( path.join( CORE, "MLRMetadata.js" ) ).context;
   const p = ResolveParameters( args, n => C.MLROrderClasses( n ) );

   const header = XISF.ReadXISFHeader( args.target );
   if ( header.images.length === 0 )
      throw new Error( args.target + ": no image" );
   const image = header.images[0];
   const W = image.width;
   const H = image.height;
   const meta = Meta.MLRReadMetadata( image.keywords.map( k => ( { name: k.name, value: k.value } ) ),
                                      image.properties.map( q => ( { id: q.id, value: q.value } ) ),
                                      { imageWidth: W, imageHeight: H } );
   console.log( "target " + args.target + ": " + W + "x" + H + "x" + image.channels + " " + image.sampleFormat +
                ", pitch " + meta.pitchUm + " um, focal ratio " + (meta.focalRatio === meta.focalRatio ? meta.focalRatio.toFixed( 2 ) : "n/a") +
                (meta.warnings.length ? "; warnings: " + meta.warnings.join( "; " ) : "") );
   if ( !(p.channel >= 0 && p.channel < image.channels) )
      throw new Error( "channel " + p.channel + " is not in the target" );

   const model = BuildModel( C, p );
   const g = model.geometry;
   console.log( "geometry: K " + g.K.toFixed( 1 ) + " px, s " + g.s.toFixed( 5 ) + ", S " + g.S.toFixed( 2 ) + " px, lattice NA " +
                g.latticeNA.toFixed( 5 ) + ", phi " + p.phiDeg + " deg, tilt (" + model.star.a0.toExponential( 4 ) + ", " +
                model.star.b0.toExponential( 4 ) + "), max order " + g.maxOrder );
   if ( meta.pitchUm > 0 )
   {
      const phys = C.MLRPhysicalFromPixel( { R0: p.discRadius || p.R0, S: g.S, s: g.s, pitchUm: meta.pitchUm, sImgUm: meta.sImgUm } );
      console.log( "   implied h " + phys.hMm.toFixed( 2 ) + " mm, lambda_eff " + phys.lambdaUm.toFixed( 3 ) + " um" );
   }
   console.log( "amplitudes (" + p.classIds.join( " " ) + "): " + p.amplitudes.map( v => v.toExponential( 2 ) ).join( " " ) );

   const t0 = process.hrtime.bigint();
   const tile = C.MLRNewTile( 0, 0, W, H, 1 );
   const out = RenderLattice( C, tile, model, p.amplitudes, p.edgeWidth );
   let peak = 0;
   let nonZero = 0;
   for ( let k = 0; k < out.length; ++k )
   {
      if ( out[k] > peak )
         peak = out[k];
      if ( out[k] > 0 )
         ++nonZero;
   }
   if ( !(peak > 0) )
      throw new Error( "the lattice model is empty on this image" );
   console.log( "rendered " + W + "x" + H + " in " + (Number( process.hrtime.bigint() - t0 )/1e9).toFixed( 1 ) + " s: peak " +
                peak.toExponential( 4 ) + ", " + (100*nonZero/out.length).toFixed( 1 ) + " % of pixels non-zero" );
   if ( !args.absolute )
   {
      const inv = 1/peak;
      for ( let k = 0; k < out.length; ++k )
         out[k] = Math.min( 1, out[k]*inv );
   }
   else if ( peak > 1 )
      throw new Error( "--absolute: the model exceeds 1, outside bounds 0:1" );

   const base = (args.out !== null) ? args.out : path.join( path.dirname( args.target ), "output",
                path.basename( args.target, path.extname( args.target ) ) + "-lattice-mask" );
   fs.mkdirSync( path.dirname( base ), { recursive: true } );
   const keywords = Keywords( p, args, image, { K: g.K }, peak, path.basename( args.target ) );
   const w = XISF.WriteXISF( base + ".xisf", {
      width: W, height: H, channels: 1, sampleFormat: "Float32", bounds: [ 0, 1 ], colorSpace: "Gray",
      id: "microlens_lattice_mask", data: out, keywords,
      creatorApplication: "MicrolensReflectionRemoval render-lattice-mask.js 0.0.1"
   } );
   console.log( "wrote " + base + ".xisf (" + w.fileSize + " bytes, header " + w.headerLength + ", data at " + w.dataOffset + ")" );

   const prev = GreyPreview( out, W, H, args.previewFactor, args.absolute ? 1/peak : 1 );
   PNG.WritePNG( base + ".png", prev.width, prev.height, 1, prev.pixels );
   console.log( "wrote " + base + ".png (" + prev.width + "x" + prev.height + ", block mean " + args.previewFactor + ")" );

   if ( args.overlay )
      for ( const line of Overlay( C, args, p, image, model, base + "-overlay.png" ) )
         console.log( line );
}

try
{
   Main();
}
catch ( x )
{
   console.error( "error: " + PJSRNode.RewriteStack( (x && x.stack) ? x.stack : String( x ) ) );
   process.exit( 1 );
}

// ----------------------------------------------------------------------------
// EOF render-lattice-mask.js - Released 2026-12-29
