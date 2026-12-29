// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRCompareSession.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.23
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * MLR Compare in PixInsight (design section 15): the open images, the
 * frames made from them, and the animated file.
 *
 *    session = new MLRAnimSession()
 *    session.list()                 session.images: { id, view, width, height,
 *                                   channels (1 or 3), file, stats, linear }
 *    session.frames                 [ MLRAnimFrame() ]; set session.region, look,
 *                                   longest and seconds as wanted
 *    session.prepare()              reads what the frames need
 *    session.pictures()             a Bitmap per frame, as it is written
 *    r = session.write( { folder, name, format, quality } )
 *
 * A frame's source is one image ([ id ]) or a correction ([ before, after ]).
 * The images are only read. A frame can be shown without its stars (D422): the
 * star removal process named by session.starTool runs once on a copy of each
 * image that needs it, and what it gives is kept as long as the session. A
 * correction is always made of the images as they are: their stars cancel, and
 * the process, run on each, would add its own errors around bright stars.
 */

#ifndef __MLRCompareSession_js
#define __MLRCompareSession_js

#include <pjsr/TextAlign.jsh>
#include "MLRImageAccess.js"
#include "MLRStarRemoval.js"
#include "../core/MLRAnimFrames.js"
#include "../core/MLRAnimGif.js"
#include "../core/MLRAnimWebP.js"

#define MLR_ANIM_SAMPLE_ROWS     256       // the background: from this many rows
#define MLR_ANIM_SAMPLE_COLUMNS  1024      // and this many pixels of each
#define MLR_ANIM_STRIP_SAMPLES   4194304   // an image is read in portions of this size
#define MLR_ANIM_CAPTION_PART    32        // the names' height: the picture's over this
#define MLR_ANIM_CAPTION_MIN     11        // pixels
#define MLR_ANIM_CAPTION_MAX     48
#define MLR_ANIM_CAPTION_BOX     0xb0000000

var MLR_ANIM_FORMATS = [ { key: "webp", text: "Animated WebP", extension: ".webp" }, { key: "gif", text: "Animated GIF", extension: ".gif" } ];

/*
 * A frame of a source, with its caption; seconds and stretch null: as set for
 * all frames; starless: shown without its stars (one image only).
 */
function MLRAnimFrame( source, caption )
{
   return { source: source.slice(), seconds: null, stretch: null, starless: false, caption };
}

/*
 * The name an image goes by: its file's, without folder and extension, else
 * its identifier.
 */
function MLRAnimImageName( window )
{
   const path = window.filePath;
   const name = (typeof path === "string" && path.length > 0) ? File.extractName( path ) : "";
   return (name.length > 0) ? name : window.mainView.id;
}

/*
 * Evenly spaced samples of an image, one array per channel.
 */
function MLRAnimSamples( image, channels )
{
   const w = image.width;
   const h = image.height;
   const rows = Math.min( h, MLR_ANIM_SAMPLE_ROWS );
   const step = Math.max( 1, Math.floor( w/MLR_ANIM_SAMPLE_COLUMNS ) );
   const n = Math.floor( (w - 1)/step ) + 1;
   const out = [];
   for ( let c = 0; c < channels; ++c )
   {
      const a = new Float32Array( rows*n );
      for ( let j = 0, q = 0; j < rows; ++j )
      {
         const y = Math.floor( (j + 0.5)*h/rows );
         const row = image.toFloat32Array( 0, y, w, y + 1, c );
         for ( let i = 0; i < n; ++i, ++q )
            a[q] = row[i*step];
      }
      out.push( a );
   }
   return out;
}

/*
 * The columns x0 ... x1 - 1 of the rows y0 ... y1 - 1 of a whole channel.
 */
function MLRAnimPart( samples, width, x0, y0, x1, y1 )
{
   if ( x0 === 0 && x1 === width )
      return samples.subarray( y0*width, y1*width );
   const n = x1 - x0;
   const out = new Float32Array( n*(y1 - y0) );
   for ( let y = y0, q = 0; y < y1; ++y, q += n )
      out.set( samples.subarray( y*width + x0, y*width + x1 ), q );
   return out;
}

/*
 * The size of the letters (pixels) in which all captions fit a picture.
 */
function MLRAnimCaptionSize( captions, width, height )
{
   let px = Math.max( MLR_ANIM_CAPTION_MIN, Math.min( MLR_ANIM_CAPTION_MAX, Math.round( height/MLR_ANIM_CAPTION_PART ) ) );
   const font = new Font( "Helvetica" );
   for ( ; px > MLR_ANIM_CAPTION_MIN; --px )
   {
      font.pixelSize = px;
      if ( captions.every( t => font.width( t ) + 2*px <= width ) )
         break;
   }
   return px;
}

/*
 * A caption at a place of the picture (a key of MLR_ANIM_PLACES), white on a
 * dark box; one that is too long loses its middle.
 */
function MLRAnimDrawCaption( bitmap, text, px, place )
{
   const font = new Font( "Helvetica" );
   font.pixelSize = px;
   const room = bitmap.width - 2*px;
   let shown = text;
   for ( let k = text.length - 1; k > 1 && font.width( shown ) > room; --k )
      shown = text.substring( 0, Math.ceil( k/2 ) ) + "\u2026" + text.substring( text.length - Math.floor( k/2 ) );
   const pad = Math.round( 0.4*px );
   const b = MLRAnimNameBox( place, bitmap, font.width( shown ) + 2*pad, font.ascent + font.descent + pad, pad );
   const g = new Graphics( bitmap );
   try
   {
      g.fillRect( b.x0, b.y0, b.x1, b.y1, new Brush( MLR_ANIM_CAPTION_BOX ) );
      g.textAntialiasing = true;
      g.font = font;
      g.pen = new Pen( 0xffffffff );
      g.drawTextRect( b.x0 + pad, b.y0, b.x1, b.y1, shown, TextAlign_Left|TextAlign_VertCenter );
   }
   finally
   {
      g.end();
   }
}

/*
 * A path in a folder that no file has yet: name.webp, name_2.webp, ...
 */
function MLRAnimFreePath( folder, name, extension )
{
   const base = folder.replace( /[\x2f]+$/, "" ) + "/" + name;
   let path = base + extension;
   for ( let k = 2; File.exists( path ); ++k )
      path = base + "_" + k + extension;
   return path;
}

/*
 * The bytes of a file.
 */
function MLRAnimReadBytes( path )
{
   const r = File.readFile( path );
   return new Uint8Array( (r.buffer !== undefined) ? r.buffer : r );
}

/*
 * Shows a folder in the system's file browser, without waiting for it.
 */
function MLRAnimOpenFolder( folder )
{
   const p = new ExternalProcess;
   // (Explorer takes a comma in a plain path for the end of it, but not in an address)
   if ( CoreApplication.platform === "Windows" )
      return p.startDetached( "explorer.exe", [ (folder.indexOf( "," ) < 0) ? File.unixPathToWindows( folder ) :
                                                ((folder.startsWith( "//" ) ? "file:" : "file:///") + folder.replace( /[%#, ]/g, c => "%" + c.charCodeAt( 0 ).toString( 16 ).toUpperCase() )) ] );
   return p.startDetached( (CoreApplication.platform === "macOS" || CoreApplication.platform === "MacOSX") ? "open" : "xdg-open", [ folder ] );
}

var MLRAnimSession = class
{
   constructor()
   {
      this.images = [];
      this.frames = [];
      this.region = null;        // of the canvas; null: the whole
      this.look = { stretch: MLR_ANIM_BASIC, linked: false, alike: true, names: true, place: "bottomLeft" };
      this.longest = 1200;
      this.seconds = 1;          // of the frames without a time of their own
      this.starTool = "";        // the star removal process (a name of MLRStarTools())
      this.starNote = "";        // why the last frame asked for has its stars still
      this.onStars = null;       // told before the process runs: ( image )
      this.m_Stars = {};         // whole images without their stars, per part
      this.m_Planes = {};        // per part at the present region and size
      this.m_PlanesOf = "";
      this.m_Bitmaps = {};
   }

   // -------------------------------------------------------------------------
   // Images and frames
   // -------------------------------------------------------------------------

   /*
    * The open images, in the order PixInsight has them.
    */
   list()
   {
      this.images = [];
      for ( const window of ImageWindow.windows )
      {
         if ( window.isNull )
            continue;
         const view = window.mainView;
         const image = view.image;
         if ( image.isComplex || image.width < 1 || image.height < 1 )
            continue;
         MLRHeartbeat( "list" );
         const channels = (image.isColor && image.numberOfChannels >= 3) ? 3 : 1;
         const stats = MLRAnimStatistics( MLRAnimSamples( image, channels ) );
         this.images.push( { id: view.id, view, width: image.width, height: image.height, channels, file: MLRAnimImageName( window ),
                             folder: (window.filePath.length > 0) ? File.extractDrive( window.filePath ) + File.extractDirectory( window.filePath ) : "",
                             stats, linear: MLRAnimIsLinear( stats, MLRViewHistory( view ) ) } );
      }
      return this.images;
   }

   image( id )
   {
      return this.images.find( q => q.id === id ) || null;
   }

   /*
    * Why two images have no correction between them, or "".
    */
   correctionFault( a, b )
   {
      const p = this.image( a );
      const q = this.image( b );
      if ( p === null || q === null || a === b )
         return "A correction needs two different images: before and after.";
      if ( p.width !== q.width || p.height !== q.height )
         return "A correction needs two images of the same size: " + a + " is " + p.width + " x " + p.height + ", " + b + " " + q.width + " x " + q.height + ".";
      if ( p.channels !== q.channels )
         return "A correction needs two images of the same kind: one of " + a + " and " + b + " is grey, the other has colours.";
      return "";
   }

   /*
    * A new frame of a source, not yet in the list.
    */
   newFrame( source )
   {
      return MLRAnimFrame( source, (source.length > 1) ? "Correction" : this.image( source[0] ).file );
   }

   secondsOf( frame )
   {
      return MLRAnimSeconds( (frame.seconds !== null) ? frame.seconds : this.seconds );
   }

   /*
    * The time of one round.
    */
   total()
   {
      return this.frames.reduce( ( s, f ) => s + this.secondsOf( f ), 0 );
   }

   /*
    * The images the frames are made of, each once.
    */
   m_Used()
   {
      const ids = [];
      for ( const f of this.frames )
         for ( const id of f.source )
            if ( ids.indexOf( id ) < 0 )
               ids.push( id );
      return ids.map( id => this.image( id ) );
   }

   /*
    * What has to be read for the frames, each once: { key, image, starless }.
    */
   m_Parts()
   {
      const parts = [];
      for ( const f of this.frames )
         for ( const id of f.source )
         {
            const key = this.m_PartKey( id, f.starless );
            if ( !parts.some( p => p.key === key ) )
               parts.push( { key, image: this.image( id ), starless: f.starless } );
         }
      return parts;
   }

   m_PartKey( id, starless )
   {
      return starless ? id + " " + this.starTool : id;
   }

   canvas()
   {
      return MLRAnimCanvas( this.m_Used() );
   }

   shownRegion()
   {
      return MLRAnimRegion( this.canvas(), this.region );
   }

   /*
    * The size of the output, or null without frames.
    */
   size()
   {
      return (this.frames.length > 0) ? MLRAnimOutputSize( this.shownRegion(), this.longest ) : null;
   }

   // -------------------------------------------------------------------------
   // Stars
   // -------------------------------------------------------------------------

   /*
    * Another star removal process; what the one before gave is let go.
    */
   setStarTool( name )
   {
      if ( name === this.starTool )
         return;
      this.starTool = name;
      this.m_Stars = {};
   }

   /*
    * Has the stars taken out of the images whose frames ask for it. Where that
    * fails, the frames keep their stars and starNote says why.
    */
   m_TakeStars()
   {
      const failed = [];
      for ( const p of this.m_Parts() )
      {
         const q = p.image;
         // (a frame may have got its stars back, when an image before failed)
         if ( !p.starless || this.m_Planes[p.key] !== undefined || this.m_Stars[p.key] !== undefined ||
              !this.frames.some( f => f.starless && f.source.indexOf( q.id ) >= 0 ) )
            continue;
         MLRHeartbeat( "stars" );
         if ( this.onStars !== null )
            this.onStars( q );
         const channels = MLRReadChannels( q.view.image ).slice( 0, q.channels );
         const r = MLRWithStarModel( this.starTool, true, model => MLRRemoveStars( channels, q.width, q.height, this.starTool, { linear: q.linear, model } ) );
         // (the window may have been closed meanwhile)
         MLRHeartbeat( "stars" );
         if ( r.ok )
         {
            this.m_Stars[p.key] = r.planes;
            continue;
         }
         failed.push( q.id );
         this.starNote = "The stars of " + failed.join( " and " ) + " could not be removed: " + r.reason + ". The Process Console says more.";
         for ( const f of this.frames )
            if ( f.source.indexOf( q.id ) >= 0 )
               f.starless = false;
      }
   }

   // -------------------------------------------------------------------------
   // Pictures
   // -------------------------------------------------------------------------

   /*
    * What the planes at hand would have to be, as a text.
    */
   m_Place()
   {
      return JSON.stringify( [ this.canvas(), this.shownRegion(), this.size() ] );
   }

   /*
    * Whether everything the frames need was read.
    */
   ready()
   {
      return this.frames.length === 0 || (this.m_PlanesOf === this.m_Place() && this.m_Parts().every( p => this.m_Planes[p.key] !== undefined ));
   }

   /*
    * Reads the images of the frames, reduced to the output, and has the stars
    * taken out where a frame asks for it. What was read for the same region and
    * size stays.
    */
   prepare()
   {
      if ( this.frames.length === 0 )
         return;
      const place = this.m_Place();
      if ( place !== this.m_PlanesOf )
      {
         this.m_Planes = {};
         this.m_PlanesOf = place;
      }
      this.m_TakeStars();
      const canvas = this.canvas();
      const region = this.shownRegion();
      const out = this.size();
      for ( const p of this.m_Parts() )
      {
         if ( this.m_Planes[p.key] !== undefined )
            continue;
         const q = p.image;
         const whole = p.starless ? this.m_Stars[p.key] : null;
         const planes = [];
         for ( let c = 0; c < q.channels; ++c )
         {
            const r = new MLRAnimReducer( q, MLRAnimPlace( canvas, q ), region, out );
            const w = r.x1 - r.x0;
            const rows = Math.max( 1, Math.floor( MLR_ANIM_STRIP_SAMPLES/Math.max( 1, w ) ) );
            for ( let y = (w > 0) ? r.y0 : r.y1; y < r.y1; y += rows )
            {
               MLRHeartbeat( "read" );
               const n = Math.min( rows, r.y1 - y );
               r.addRows( (whole !== null) ? MLRAnimPart( whole[c], q.width, r.x0, y, r.x1, y + n ) :
                                             q.view.image.toFloat32Array( r.x0, y, r.x1, y + n, c ), y, n );
            }
            planes.push( r.result() );
         }
         this.m_Planes[p.key] = planes;
      }
   }

   /*
    * A frame's planes: an image's own, or before minus after with its light. The
    * latter is kept with the planes it is made of.
    */
   m_PlanesFor( frame )
   {
      if ( frame.source.length < 2 )
         return { planes: this.m_Planes[this.m_PartKey( frame.source[0], frame.starless )], light: null };
      const key = frame.source.join( " - " );
      if ( this.m_Planes[key] !== undefined )
         return this.m_Planes[key];
      const [ a, b ] = frame.source.map( id => this.m_Planes[id] );
      let planes = a.map( ( p, c ) => p.map( ( v, q ) => v - b[c][q] ) );
      const light = MLRAnimLight( planes );
      if ( light.sign < 0 )
         planes = planes.map( p => p.map( v => -v ) );
      return this.m_Planes[key] = { planes, light };
   }

   /*
    * How the frames are brightened (MLRAnimStretches()). Without its stars an
    * image is brightened as with them: only the stars go.
    */
   stretches()
   {
      return MLRAnimStretches( this.frames.map( f =>
      {
         const q = this.image( f.source[0] );
         const correction = f.source.length > 1;
         return { stretch: f.stretch, linear: q.linear, stats: q.stats, correction, light: correction ? this.m_PlanesFor( f ).light : q.stats.light };
      } ), this.look );
   }

   /*
    * The frames as they are written: Bitmaps of the output's size. They are kept
    * while their frames stay as they are; frames that look the same share one.
    */
   pictures()
   {
      const size = this.size();
      const s = this.stretches();
      const captions = this.look.names ? this.frames.map( f => f.caption ) : [];
      const px = (captions.length > 0) ? MLRAnimCaptionSize( captions, size.width, size.height ) : 0;
      const kept = {};
      const out = this.frames.map( ( f, k ) =>
      {
         const key = JSON.stringify( [ this.m_PlanesOf, f.source.map( id => this.m_PartKey( id, f.starless ) ), s[k].mapping, s[k].white,
                                       (px > 0) ? [ f.caption, px, this.look.place ] : null ] );
         if ( kept[key] === undefined )
         {
            kept[key] = this.m_Bitmaps[key];
            if ( kept[key] === undefined )
            {
               MLRHeartbeat( "draw" );
               const bitmap = new Bitmap( size.width, size.height );
               MLRAnimPixels( this.m_PlanesFor( f ).planes, s[k], size.width, size.height, new Uint32Array( bitmap.pixelData() ) );
               if ( px > 0 && f.caption.length > 0 )
                  MLRAnimDrawCaption( bitmap, f.caption, px, this.look.place );
               kept[key] = bitmap;
            }
         }
         return kept[key];
      } );
      this.m_Bitmaps = kept;
      return out;
   }

   // -------------------------------------------------------------------------
   // The file
   // -------------------------------------------------------------------------

   /*
    * Writes the animation: o: { folder, name, format (a key), quality (WebP: 1
    * ... 100, 100 without loss) }. An older file is never replaced. Returns {
    * path, bytes, width, height, frames, seconds }.
    */
   write( o )
   {
      this.prepare();
      const format = MLR_ANIM_FORMATS.find( f => f.key === o.format );
      const pictures = this.pictures();
      const seconds = this.frames.map( f => this.secondsOf( f ) );
      const size = this.size();
      const bytes = (format.key === "gif") ? MLRGifAnimation( seconds, k => new Uint32Array( pictures[k].pixelData() ), size.width, size.height, 0 ) :
                                             this.m_WebP( pictures, seconds, o.quality );
      const path = MLRAnimFreePath( o.folder, MLRAnimFileName( o.name ), format.extension );
      File.writeFile( path, bytes );
      return { path, bytes: bytes.length, width: size.width, height: size.height, frames: pictures.length, seconds: this.total() };
   }

   /*
    * PixInsight writes each picture as a file of its own; they are joined here.
    */
   m_WebP( pictures, seconds, quality )
   {
      const done = [];
      return MLRWebPAnimation( pictures.map( ( bitmap, k ) =>
      {
         let one = done.find( d => d.bitmap === bitmap );
         if ( one === undefined )
         {
            MLRHeartbeat( "encode" );
            const path = MLRAnimFreePath( File.systemTempDirectory, "mlr_compare_" + Date.now() + "_" + k, ".webp" );
            try
            {
               bitmap.save( path, Math.max( 1, Math.min( 100, Math.round( quality ) ) ) );
               one = { bitmap, bytes: MLRAnimReadBytes( path ) };
            }
            finally
            {
               if ( File.exists( path ) )
                  File.remove( path );
            }
            done.push( one );
         }
         return { bytes: one.bytes, seconds: seconds[k] };
      } ), 0 );
   }
};

#endif   // __MLRCompareSession_js

// ----------------------------------------------------------------------------
// EOF MLRCompareSession.js - Released 2026-12-29
// ----------------------------------------------------------------------------
