// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRGlowSession.js - Released 2026-12-30
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.31
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * MLR FixStarGlow on one image (design section 14, D375, D376): reads it,
 * finds the stars whose ghosts were corrected, measures their glow and
 * writes the evened image.
 *
 *    session = new MLRGlowSession( view )
 *    fault   = session.fault()             why the image cannot be used, or ""
 *    session.find()                        session.rows, session.how
 *    session.measure( row )                row.glow, or row.fault
 *    session.photometry( row )             row.photo (D440), once
 *    session.items()                       MLRGlowChange()'s items
 *    r = session.write( { inPlace, solution, show } )
 *
 * A row: { id, x, y, rSaturated, used, from ("images", "logs", "itself",
 * "image" (a bright star), "click"), star (MLRGlowStarsOf()'s, or null),
 * settings (MLRGlowSettings()), glow, fault, photo (MLRStarScale.colourOf()'s,
 * null: not asked yet), saved (what an icon brought of it, or null) }.
 *
 * The run logs are only read (their folder: MLRRunLogFolder()); no name of a
 * file goes into the image, an icon or the console.
 */

#ifndef __MLRGlowSession_js
#define __MLRGlowSession_js

#include <pjsr/UndoFlag.jsh>
#include "MLRGaia.js"
#include "MLRImageAccess.js"
#include "MLRRunLog.js"
#include "../core/MLRDetect.js"
#include "../core/MLRGlow.js"
#include "../core/MLRGlowStars.js"
#include "../core/MLRLocal.js"

#define MLR_GLOW_ID                 "MLR:Glow"  // the property of an evened image
#define MLR_GLOW_MAX_STARS          8           // rows of the list of stars
#define MLR_GLOW_MAP_FACTOR         4           // the maps the bright stars are looked for on
#define MLR_GLOW_LOG_MAX_BYTES      67108864    // a larger log is not read
#define MLR_GLOW_STRETCHED_MEDIAN   0.1         // a median above it: not linear
#define MLR_GLOW_SAME_COLOUR        0.03        // an icon's star colour holds while the glow's is within this share of what it was

/*
 * The JSON value of a view's property, or null.
 */
function MLRGlowJSONProperty( view, id )
{
   try
   {
      return view.hasProperty( id ) ? JSON.parse( String( view.propertyValue( id ) ) ) : null;
   }
   catch ( x )
   {
      return null;
   }
}

/*
 * The text of a view's keyword ("" when it has none).
 */
function MLRGlowKeyword( view, name )
{
   const k = MLRViewKeywords( view ).find( q => q.name.toUpperCase() === name );
   return (k !== undefined) ? MLRKeywordText( k.value ) || "" : "";
}

/*
 * The note of a view that MicrolensReflectionRemoval corrected, or null.
 */
function MLRGlowViewNote( view )
{
   if ( !view.hasProperty( "MLR:Sources" ) )
      return null;
   return MLRGlowNoteFromProperties(
      { id: view.id, width: view.image.width, height: view.image.height, filter: MLRGlowKeyword( view, "FILTER" ), object: MLRGlowKeyword( view, "OBJECT" ) },
      { sources: MLRGlowJSONProperty( view, "MLR:Sources" ), ghosts: MLRGlowJSONProperty( view, "MLR:Ghost" ),
        adjust: MLRGlowJSONProperty( view, "MLR:Adjust" ) } );
}

/*
 * The notes of every other open image and of every run log.
 */
function MLRGlowAllNotes( except )
{
   const notes = [];
   for ( const w of ImageWindow.windows )
      if ( !w.isNull && w.mainView.id !== except )
      {
         const n = MLRGlowViewNote( w.mainView );
         if ( n !== null )
            notes.push( n );
      }
   const folder = MLRRunLogFolder();
   if ( folder !== null )
      for ( const f of MLRRunLogList( folder ) )
      {
         MLRHeartbeat( "logs" );
         if ( f.size > MLR_GLOW_LOG_MAX_BYTES )
            continue;
         try
         {
            notes.push( ...MLRGlowNotesFromLog( File.readTextFile( folder + "/" + f.name ) ) );
         }
         catch ( x )
         {
         }
      }
   return notes;
}

var MLRGlowSession = class
{
   constructor( view )
   {
      this.view = view.isPreview ? view.window.mainView : view;
      this.channels = null;
      this.rows = [];
      this.how = "";
      this.combined = [];
      this.levels = null;
      this.scale = null;      // MLRStarScale, made when photometry is first asked for
   }

   /*
    * Why the image cannot be used, in a sentence, or "".
    */
   fault()
   {
      const image = this.view.image;
      if ( image.numberOfChannels < 3 || !image.isColor )
         return "This is not a colour image. Combine the corrected red, green and blue images first, and run the script on the result.";
      if ( image.width < 256 || image.height < 256 )
         return "The image is too small.";
      if ( image.median( new Rect( image.width, image.height ), 1, 1 ) > MLR_GLOW_STRETCHED_MEDIAN )
         return "The image looks stretched. Run the script on the linear image, before any stretch.";
      return "";
   }

   read()
   {
      if ( this.channels === null )
         this.channels = MLRReadChannels( this.view.image ).slice( 0, 3 );
      return this.channels;
   }

   /*
    * Finds the stars (see the head of this file). how: "itself" (the colour
    * image was corrected as a whole), "names", "filters"
    * (MLRGlowMatch()) or "" (no note: the brightest star is taken).
    */
   find()
   {
      const view = this.view;
      const W = view.image.width;
      const H = view.image.height;
      this.read();
      MLRHeartbeat( "logs" );
      const own = MLRGlowViewNote( view );
      let match = { notes: [ own, own, own ], how: "itself" };
      if ( own === null )
      {
         const xml = MLRViewHistoryXML( view );
         let before = null;
         try
         {
            const path = view.window.filePath;
            if ( path.length > 0 && File.exists( path ) )
               before = (new FileInfo( path )).lastModified.getTime();
         }
         catch ( x )
         {
         }
         match = MLRGlowMatch( MLRGlowCombinations( MLRHistoryDetailFromXML( (xml !== null) ? xml : "" ) ), MLRGlowAllNotes( view.id ),
                               { width: W, height: H, object: MLRGlowKeyword( view, "OBJECT" ) }, before );
      }
      this.how = match.how;
      this.combined = match.notes.map( n => (n !== null) ? n.ids[0] : "" );
      const by = (match.how === "itself") ? "itself" : (match.notes.some( n => n !== null && n.by === "log" ) ? "logs" : "images");

      MLRHeartbeat( "stars" );
      const maps = MLRBuildMapsFromImage( view.image, MLR_GLOW_MAP_FACTOR );
      const bright = MLRDetectBrightStars( maps, { channels: this.channels, maxCandidates: 2*MLR_GLOW_MAX_STARS } );
      this.levels = bright.levels;
      this.rows = [];
      for ( const s of MLRGlowStarsOf( match.notes, W, H ) )
      {
         // a log has the place to a hundredth of the frame: the brightest
         // star there
         const reach = s.exact ? 40 : 0.02*Math.max( W, H );
         const near = bright.candidates.filter( c => Math.hypot( c.x - s.x, c.y - s.y ) < reach );
         const at = (near.length > 0) ? near[0] : (s.exact ? s : null);
         if ( at !== null )
            this.addRow( at.x, at.y, by, s, true );
      }
      const known = this.rows.length > 0;
      for ( const c of bright.candidates )
         if ( this.rows.length < MLR_GLOW_MAX_STARS && !c.atBorder && c.saturatedArea > 0 )
            this.addRow( c.x, c.y, "image", null, !known && this.rows.length === 0 );
      return this.rows;
   }

   /*
    * Adds a star near ( x, y ) (its middle measured) and returns its row; a
    * star of the list already returns that row.
    */
   addRow( x, y, from, star, used )
   {
      const image = this.view.image;
      let at = { x, y, rSaturated: 0 };
      try
      {
         at = MLRMeasureStar( this.channels, image.width, image.height, Math.round( x ), Math.round( y ),
                              { levels: this.levels, searchRadius: 2*MLR_GLOW_MAP_FACTOR + 4, plateau: true, flatTop: true } );
      }
      catch ( e )
      {
         if ( MLRIsCancel( e ) )
            throw e;
      }
      const same = this.rows.find( r => Math.hypot( r.x - at.x, r.y - at.y ) < Math.max( 12, 1.5*Math.max( r.rSaturated, at.rSaturated || 0 ) ) );
      if ( same !== undefined )
         return same;
      let k = 1;
      while ( this.rows.some( r => r.id === "S" + k ) )
         ++k;
      const row = { id: "S" + k, x: at.x, y: at.y, rSaturated: at.rSaturated || 0, used, from, star,
                    settings: MLRGlowSettings( {} ), glow: null, fault: "", photo: null, saved: null };
      this.rows.push( row );
      return row;
   }

   /*
    * Measures a row's glow with its settings, and asks for the star's colour
    * where they call for it.
    */
   measure( row )
   {
      const image = this.view.image;
      row.fault = "";
      const g = MLRGlowMeasure( this.read(), image.width, image.height,
                                { x: row.x, y: row.y, rSaturated: row.rSaturated, ghosts: (row.star !== null) ? row.star.channels.map( c => (c !== null) ? c.ghosts : null ) : null,
                                  region: (row.star !== null) ? MLRGlowRegion( row.star ) : null }, row.settings );
      row.glow = g.ok ? g : null;
      if ( !g.ok )
         row.fault = g.reason;
      else
         this.photometry( row );
      return row.glow;
   }

   /*
    * The windows whose astrometric solution may hold for the image: its own;
    * without one, the images it was made from, then other open images of its
    * size (combining images can lose the solution they have).
    */
   solutions()
   {
      const own = this.view.window;
      if ( own.hasAstrometricSolution )
         return [ own ];
      const image = this.view.image;
      const from = w => (this.combined.indexOf( w.mainView.id ) >= 0) ? 0 : 1;
      return ImageWindow.windows.filter( w => !w.isNull && w.mainView.id !== this.view.id && w.hasAstrometricSolution &&
                                              w.mainView.image.width === image.width && w.mainView.image.height === image.height )
                                .sort( ( a, b ) => from( a ) - from( b ) ).slice( 0, 4 );
   }

   /*
    * The star's own colour by photometry (MLRStarScale.colourOf()), into
    * row.photo, once; not asked for while the row's colour is From the glow.
    * An icon's stands while the image's colours are what they were.
    */
   photometry( row )
   {
      if ( row.photo !== null || row.glow === null || row.settings.star === "glow" )
         return row.photo;
      const s = row.saved;
      if ( s !== null && s.photo !== null && s.own !== null && s.own.every( ( v, c ) => Math.abs( row.glow.colour[c]/v - 1 ) < MLR_GLOW_SAME_COLOUR ) )
         return row.photo = s.photo;
      if ( this.scale === null )
      {
         const channels = this.read();
         const top = MLRSaturationLevels( channels );
         // (where nothing is saturated, the brightest pixel stands for the level)
         this.scale = new MLRStarScale( this.view, channels, Array.from( top.levels, ( v, c ) => (v < Infinity) ? v : top.maxima[c] ), this.solutions() );
      }
      return row.photo = this.scale.colourOf( { x: row.x, y: row.y, radius: row.glow.G.rSat*row.glow.G.b } );
   }

   /*
    * The used rows' glows with their settings, for MLRGlowChange().
    */
   items()
   {
      return this.rows.filter( r => r.used && r.glow !== null ).map( r => ( { glow: r.glow, settings: r.settings, photo: r.photo } ) );
   }

   /*
    * Writes the evened image: options inPlace (the image itself, one history
    * step), solution (a new image gets the astrometric solution), show.
    * Returns { id, window, changed }.
    */
   write( options )
   {
      const o = Object.assign( { inPlace: false, solution: true, show: true }, options || {} );
      const view = this.view;
      const channels = this.read();
      const W = view.image.width;
      const H = view.image.height;
      const items = this.items();
      let changed = 0;
      const Strip = ( y0, rows ) =>
      {
         const D = MLRGlowChange( items, { x0: 0, y0, width: W, height: rows, scale: 1 } );
         return D.map( ( d, c ) =>
         {
            const a = channels[c];
            const out = new Float32Array( W*rows );
            const at = y0*W;
            for ( let q = 0; q < out.length; ++q )
            {
               if ( d[q] !== 0 && c === 0 )
                  ++changed;
               const v = a[at + q] + d[q];
               out[q] = (d[q] === 0) ? a[at + q] : ((v < 0) ? 0 : ((v > 1) ? 1 : v));
            }
            return out;
         } );
      };
      let target = view;
      let window = view.window;
      if ( o.inPlace )
         MLRWriteStrips( view, UndoFlag_PixelData, Strip, { channels: [ 0, 1, 2 ] } );
      else
      {
         window = MLRNewOutputWindow( W, H, 3, view.id + "_glow", 32, true );
         target = window.mainView;
         MLRWriteStrips( target, UndoFlag_NoSwapFile, Strip );
         MLRCopyMetadata( view, target );
         if ( o.solution && view.window.hasAstrometricSolution )
            try
            {
               window.copyAstrometricSolution( view.window );
            }
            catch ( x )
            {
               console.warningln( "** Warning: the astrometric solution could not be copied to " + target.id + ": " + String( x.message || x ) );
            }
      }
      MLRSetJSONProperty( target, MLR_GLOW_ID, { version: VERSION, stars: this.rows.filter( r => r.used && r.glow !== null ).map( r => MLRGlowReport( r ) ) } );
      if ( !o.inPlace && o.show )
         window.show();
      return { id: target.id, window, changed };
   }
};

/*
 * What the property MLR:Glow and the details say of a row.
 */
function MLRGlowReport( row )
{
   const g = row.glow;
   const t = MLRGlowTarget( g, row.settings, row.photo );
   return { id: row.id, x: row.x, y: row.y, colour: g.colour, reach: g.reach, settings: row.settings, before: g.report.worstBefore, after: g.report.worstAfter,
            starColour: t.photometric ? { from: MLRGlowRelease( row.photo ), by: row.photo.by, G: row.photo.G, index: row.photo.index, colour: row.photo.colour,
                                          error: row.photo.error, stars: row.photo.stars } : { from: "the glow", why: t.why } };
}

#endif   // __MLRGlowSession_js

// ----------------------------------------------------------------------------
// EOF MLRGlowSession.js - Released 2026-12-30
// ----------------------------------------------------------------------------
