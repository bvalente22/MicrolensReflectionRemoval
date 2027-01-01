// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLROtherFilters.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.43
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The masters of the same target through other filters, as PixInsight has
 * them open (D313; design 7.47): which ones can be used with an image, and
 * their cells with the stars taken out, for MLRSkyFromOthers() (core
 * MLRSky.js). They are read only: a star removal tool runs on hidden copies.
 *
 *    list = MLROtherFilterViews( view )
 *             [ { id, filter, channels, usable, reason, close, known } ],
 *             every open image but the view's own; usable: of its size;
 *             close: through the same filter, or one too near in wavelength
 *             to help (MLRSkyTooClose()); known: its filter is known;
 *             solved (D328): of another size, brought to the image's cells
 *             through the sky coordinates both have; other: its pixels show
 *             another telescope's scale, so it has none of these reflections
 *    field = MLROtherFilterField( view )
 *             { ra, dec, size }: what MLRSurveysFor() asks for, or null
 *    sky  = MLROtherFilterSky( view, channels, others, options )
 *             { less: the channels less the nebula, or null, ... }
 *
 * others is the plan option { views: [ id ], tool: "" or the name of a star
 * removal tool, pictures: [ id of a survey ] (D469: the survey pictures chosen
 * by hand; left out: nobody chose any) }, or { auto: true, tool }: the images are
 * chosen here (MLROtherFiltersAuto()); it travels with an icon as the parameter
 * "others".
 */

#ifndef __MLROtherFilters_js
#define __MLROtherFilters_js

#include "MLRCellStore.js"
#include "MLRImageAccess.js"
#include "MLRPersistence.js"
#include "MLRSolve.js"
#include "MLRStarRemoval.js"
#include "MLRSurveyFetch.js"
#include "../core/MLRMetadata.js"
#include "../core/MLRSetUp.js"
#include "../core/MLRSky.js"
#include "../core/MLRSkyClean.js"
#include "../core/MLRStore.js"

#ifndef VERSION
#define VERSION "0.0.1"
#endif

#define MLR_OTHERS_LEFT_MOST     0.8     // with more of the structure left, the images are said not to match
#define MLR_OTHERS_LINEAR_BELOW  0.1     // an image whose median is darker is taken for a linear one
#define MLR_OTHERS_SAME_STARS    0.4     // D393: a registered image shows more of the stars (0.67 to 0.92; two cells off: under 0.35)
#define MLR_OTHERS_COVERED       0.98    // D328: a picture must have so much of the image
#define MLR_OTHERS_SAME_FIELD    0.9     // D365: an image of this size remembered for another one shows its field
#define MLR_OTHERS_SCALE         0.05    // and be of a scale so different to be another telescope's

/*
 * The filter name in an image's header, or "".
 */
function MLRViewFilterName( view )
{
   try
   {
      const name = MLRReadMetadata( MLRViewKeywords( view ), MLRViewProperties( view ), {} ).filterName;
      return (typeof name === "string") ? name : "";
   }
   catch ( x )
   {
      return "";
   }
}

/*
 * The cells already made in this session, by the star removal tool and the
 * image's pixels, so that a tool runs once on an image however often the
 * detection runs.
 */
var s_MLROtherCells = {};

/*
 * D321: the last answer of MLRSkyClean(), by everything it was worked out from:
 * detecting again does not repeat it.
 */
var s_MLROtherClean = { key: "", result: null };

/*
 * D328 (design 7.55): where every MLR_PICTURE_STEP-th cell (of factor pixels)
 * of window's image lies in the image of window other, by the sky coordinates
 * of both: MLRSkyFromPicture()'s grid with covered (the share of the places
 * that lie on it) and scale (its pixels in one of window's); null when one of
 * them has no astrometric solution. PixInsight counts from the corner of the
 * first pixel.
 */
function MLROtherFilterGrid( window, other, factor )
{
   if ( !window.hasAstrometricSolution || !other.hasAstrometricSolution )
      return null;
   const width = Math.ceil( window.mainView.image.width/factor );
   const height = Math.ceil( window.mainView.image.height/factor );
   const W = other.mainView.image.width;
   const H = other.mainView.image.height;
   const step = MLR_PICTURE_STEP;
   const columns = Math.ceil( (width - 1)/step ) + 1;
   const rows = Math.ceil( (height - 1)/step ) + 1;
   const grid = { step, columns, rows, x: new Float64Array( columns*rows ).fill( NaN ), y: new Float64Array( columns*rows ).fill( NaN ), covered: 0, scale: NaN };
   let on = 0;
   for ( let j = 0, q = 0; j < rows; ++j )
      for ( let i = 0; i < columns; ++i, ++q )
      {
         let p = null;
         try
         {
            const c = window.imageToCelestial( (i*step + 0.5)*factor, (j*step + 0.5)*factor );
            p = (c !== null && c !== undefined) ? other.celestialToImage( c.x, c.y ) : null;
         }
         catch ( x )
         {
         }
         if ( p === null || p === undefined || !isFinite( p.x ) || !isFinite( p.y ) )
            continue;
         grid.x[q] = p.x - 0.5;
         grid.y[q] = p.y - 0.5;
         if ( p.x >= 0 && p.y >= 0 && p.x <= W && p.y <= H )
            ++on;
      }
   grid.covered = on/(columns*rows);
   const at = (rows >> 1)*columns + Math.max( 0, (columns >> 1) - 1 );
   grid.scale = Math.hypot( grid.x[at + 1] - grid.x[at], grid.y[at + 1] - grid.y[at] )/(step*factor);
   return grid;
}

/*
 * D328: the middle of a view on the sky and its diagonal, degrees, or null
 * without an astrometric solution.
 */
function MLROtherFilterField( view )
{
   const w = MLRSolutionWindow( view );
   if ( !w.hasAstrometricSolution )
      return null;
   try
   {
      const W = view.image.width;
      const H = view.image.height;
      const c = w.imageToCelestial( W/2, H/2 );
      const r = Math.PI/180;
      let far = 0;
      for ( const [ x, y ] of [ [ 0, 0 ], [ W, 0 ], [ 0, H ], [ W, H ] ] )
      {
         const p = w.imageToCelestial( x, y );
         const s = Math.pow( Math.sin( (p.y - c.y)*r/2 ), 2 ) + Math.cos( p.y*r )*Math.cos( c.y*r )*Math.pow( Math.sin( (p.x - c.x)*r/2 ), 2 );
         far = Math.max( far, 2*Math.asin( Math.sqrt( s ) )/r );
      }
      return (far > 0) ? { ra: ((c.x % 360) + 360) % 360, dec: c.y, size: 2*far } : null;
   }
   catch ( x )
   {
      return null;
   }
}

function MLROtherFilterViews( view )
{
   const W = view.image.width;
   const H = view.image.height;
   const own = MLRViewFilterName( view );
   const out = [];
   for ( const w of ImageWindow.windows )
   {
      const v = w.mainView;
      if ( v.id === view.window.mainView.id || MLRIsSolutionWindow( w ) )
         continue;
      const same = v.image.width === W && v.image.height === H;
      const filter = MLRViewFilterName( v );
      const q = { id: v.id, filter, close: MLRSkyTooClose( own, filter ), known: MLRLookupFilter( filter, null ).id !== null, channels: v.image.numberOfChannels, usable: same,
                  solved: false, other: false, reason: same ? "" : v.image.width + " x " + v.image.height + " px, this image " + W + " x " + H };
      out.push( q );
      // D328: of another size, but both know where on the sky they are
      const grid = same ? null : MLROtherFilterGrid( MLRSolutionWindow( view ), w, MLRSkyFactor( W ) );
      if ( grid === null )
         continue;
      q.solved = grid.covered >= MLR_OTHERS_COVERED;
      q.usable = q.solved;
      q.other = q.solved && Math.abs( Math.log( grid.scale ) ) > MLR_OTHERS_SCALE;
      if ( q.other )
         q.close = false;
      q.reason = q.solved ? "" : ((grid.covered > 0) ? "it shows only " + Math.floor( 100*grid.covered ) + " % of this image's field" : "it shows another part of the sky");
   }
   // those that can be used first (WBPP's crop masks are of another size)
   return out.filter( q => q.usable ).concat( out.filter( q => !q.usable ) );
}

/*
 * D469 (design 7.112): why an open image (an entry of MLROtherFilterViews()) is
 * not used without being asked for, or "": it must show this field through
 * another filter that is known, or come from another telescope. Not the maps that
 * WBPP puts beside its masters, and no survey picture (the tool takes these
 * itself).
 */
function MLROtherFilterUnasked( view, q )
{
   const other = View.viewById( q.id );
   if ( !q.usable )
      return q.reason;
   if ( MLRIsKeptPictureFile( other.window.filePath ) )
      return "a survey's picture";
   if ( /rejection|slope_?map|crop_?mask/i.test( q.id ) )
      return "a map, not a picture";
   if ( q.other )
      return "";
   if ( q.close )
      return "too near this image's own colour";
   return q.known ? MLROtherFilterFieldFault( view, other ) : "its filter is not known";
}

/*
 * The ids of the open images that are used without being asked for: of those
 * taken through one filter a linear one, as WBPP leaves it, else the first.
 * list: MLROtherFilterViews()'s, where it is known already; each entry gets
 * unasked, the reason why it is left alone, or "".
 */
function MLROtherFiltersAuto( view, list )
{
   const all = (list !== undefined) ? list : MLROtherFilterViews( view );
   const taken = {};
   const Dark = q =>
   {
      const im = View.viewById( q.id ).image;
      const a = Math.min( 512, im.width, im.height );
      const x = (im.width - a) >> 1;
      const y = (im.height - a) >> 1;
      return im.median( new Rect( x, y, x + a, y + a ) ) < MLR_OTHERS_LINEAR_BELOW;
   };
   for ( const q of all )
   {
      q.unasked = MLROtherFilterUnasked( view, q );
      if ( q.unasked !== "" || q.other )
         continue;
      const key = MLRLookupFilter( q.filter, null ).id;
      const before = taken[key];
      const linear = Dark( q );
      if ( before === undefined || linear && !before.linear )
      {
         if ( before !== undefined )
            before.q.unasked = q.id + " serves for this filter";
         taken[key] = { q, linear };
      }
      else
         q.unasked = before.q.id + " serves for this filter";
   }
   return all.filter( q => q.unasked === "" ).map( q => q.id );
}

/*
 * The images of the plan option others: { views, tool }, null without any.
 */
function MLROtherFiltersChosen( view, others )
{
   if ( others === undefined || others === null )
      return null;
   const views = (others.auto === true) ? MLROtherFiltersAuto( view ) : (others.views || []);
   return (views.length > 0) ? { views: views.slice(), tool: others.tool || "" } : null;
}

/*
 * D365 (design 7.74): what a view's header says of its place on the sky, for
 * MLROthersFieldFault().
 */
function MLROtherFilterPlace( view )
{
   const p = { ra: NaN, dec: NaN, object: "", folder: "" };
   for ( const k of MLRViewKeywords( view ) )
   {
      const name = k.name.toUpperCase();
      const text = String( k.value || "" ).replace( /'/g, "" ).trim();
      if ( name === "RA" && /^[-+0-9.eE]+$/.test( text ) )
         p.ra = Number( text );
      else if ( name === "DEC" && /^[-+0-9.eE]+$/.test( text ) )
         p.dec = Number( text );
      else if ( name === "OBJECT" )
         p.object = text;
   }
   const file = String( view.window.filePath || "" );
   if ( file.length > 0 )
      p.folder = File.extractDrive( file ) + File.extractDirectory( file );
   return p;
}

/*
 * Why the image other, of view's size, does not show view's field, or "": by
 * the astrometric solutions of both, else by their headers.
 */
function MLROtherFilterFieldFault( view, other )
{
   const grid = MLROtherFilterGrid( MLRSolutionWindow( view ), other.window, MLRSkyFactor( view.image.width ) );
   if ( grid !== null )
      return (grid.covered >= MLR_OTHERS_SAME_FIELD) ? "" : "it shows another part of the sky";
   return MLROthersFieldFault( MLROtherFilterPlace( view ), MLROtherFilterPlace( other ) );
}

/*
 * The entry (core/MLRSetUp.js) that a view is remembered by.
 */
function MLROtherFilterEntry( view, elsewhere )
{
   return { file: String( view.window.filePath || "" ), id: view.id, filter: MLRViewFilterName( view ),
            elsewhere: elsewhere === true || MLRIsKeptPictureFile( view.window.filePath ) };
}

/*
 * A remembered image as an open view: { view, own (its window was opened
 * here, not shown) }, or null when there is none any more. A file of several
 * images (a master of WBPP with its rejection maps) gives the first.
 */
function MLROtherFilterOpen( entry )
{
   if ( entry.file === "" )
   {
      const v = View.viewById( entry.id );
      return (v !== null && !v.isNull && String( v.window.filePath || "" ) === "" && MLRViewFilterName( v ) === entry.filter) ? { view: v, own: false } : null;
   }
   const open = ImageWindow.windows.filter( w => MLRSetUpSameFile( w.filePath, entry.file ) );
   if ( open.length > 0 )
      return { view: (open.find( w => w.mainView.id === entry.id ) || open[0]).mainView, own: false };
   if ( !File.exists( entry.file ) )
      return null;
   let windows = [];
   try
   {
      windows = MLROpenPicture( entry.file, entry.elsewhere ? MLR_SURVEY_HINTS : undefined );
   }
   catch ( x )
   {
   }
   if ( windows.length === 0 )
      return null;
   for ( const w of windows.slice( 1 ) )
      w.forceClose();
   // (by the name it had, not by another "integration")
   const view = windows[0].mainView;
   if ( view.id !== entry.id && /^[A-Za-z_][A-Za-z0-9_]*$/.test( entry.id ) && !ImageWindow.windows.some( w => w.mainView.id === entry.id ) )
      view.id = entry.id;
   return { view, own: true };
}

/*
 * True when an image looks linear (its sky is dark): what StarNet2 is told.
 */
function MLRLooksLinear( X )
{
   const some = [];
   for ( let q = 0, step = Math.max( 1, Math.floor( X.length/20011 ) ); q < X.length; q += step )
      some.push( X[q] );
   return MLRMedian( some ) < MLR_OTHERS_LINEAR_BELOW;
}

/*
 * The cells of an image (whole channels) as the sky is measured on: its
 * stars taken out by options.tool (a name of MLRStarTools(), "": none;
 * options.model as MLRRemoveStars() has it), else the star-suppressed cells
 * of its maps, cut (MLRSkyCut()). { cells: [ per channel ], stars (the tool that ran, or ""),
 * key (MLRStarsKey()), planes (the image without its stars when the tool
 * ran now, else null), seconds, reason (why the tool did not) }.
 */
function MLROtherFilterCells( channels, width, height, factor, options )
{
   const o = Object.assign( { tool: "", model: "" }, options || {} );
   const key = MLRStarsKey( channels );
   const kept = s_MLROtherCells[o.tool + "/" + factor + "/" + key];
   if ( kept !== undefined )
      return Object.assign( {}, kept, { planes: null } );
   const out = { cells: null, stars: "", key, planes: null, seconds: 0, reason: "" };
   if ( o.tool !== "" )
   {
      // D391: from an earlier session, when the tool would do the same again
      const how = { linear: MLRLooksLinear( channels[0] ), model: o.model };
      const text = MLRStarToolText( o.tool, how );
      const name = (text !== "") ? MLRCellsName( [ "stars 1 " + [ o.tool, how.linear, width, height, factor ].join( " " ), text ].concat( channels ) ) : "";
      const stored = MLRCellsRead( name );
      if ( stored !== null )
      {
         out.stars = o.tool;
         out.cells = stored.arrays;
         s_MLROtherCells[o.tool + "/" + factor + "/" + key] = out;
         return Object.assign( {}, out );
      }
      const r = MLRRemoveStars( channels, width, height, o.tool, how );
      out.seconds = r.seconds;
      if ( r.ok )
      {
         out.stars = o.tool;
         out.planes = r.planes;
         out.cells = MLRBuildMaps( r.planes, width, height, factor, { meanOnly: true } ).mean;
         MLRCellsWrite( name, {}, out.cells );
      }
      else
         out.reason = r.reason;
   }
   if ( out.cells === null )
   {
      const maps = MLRBuildMaps( channels, width, height, factor );
      out.cells = maps.suppressed.map( a => MLRSkyCut( a, maps.width, maps.height ) );
   }
   // (a tool that failed is tried again the next time)
   if ( out.reason === "" )
      s_MLROtherCells[o.tool + "/" + factor + "/" + key] = Object.assign( {}, out, { planes: null } );
   return out;
}

/*
 * D328: the cells of a picture of another size, as MLROtherFilterCells() gives
 * them. Its stars are taken out by their shape: the tools are made for images
 * at a camera's scale, not for a survey's plates.
 */
function MLROtherFilterPicture( view, picture, factor )
{
   const T = new ElapsedTime;
   const W = picture.image.width;
   const H = picture.image.height;
   const channels = MLRReadChannels( picture.image );
   const grid = MLROtherFilterGrid( MLRSolutionWindow( view ), picture.window, factor );
   const key = [ "picture", factor, grid.columns, grid.rows, grid.x[0], grid.y[0], grid.x[grid.x.length - 1], grid.y[grid.y.length - 1], MLRStarsKey( channels ) ].join( "/" );
   if ( s_MLROtherCells[key] === undefined )
   {
      const cells = channels.map( X => MLRSkyFromPicture( { data: X, width: W, height: H }, grid, Math.ceil( view.image.width/factor ), Math.ceil( view.image.height/factor ) ).cells );
      s_MLROtherCells[key] = { cells, stars: "", key: MLRStarsKey( channels ), planes: null, seconds: T.value, reason: "" };
   }
   return s_MLROtherCells[key];
}

/*
 * D313 (design 7.47): the nebula of a view from the images others names,
 * and the view's channels less it. options: progress( done, total, what: ""
 * or "clean" ), optics: { pitch (um), focalRatio, hole (radii, or null: not
 * known) }, for the images' own reflections (D321); pictures: the ids of
 * those that are a survey's, taken by the tool itself (D340); judge (D469): the
 * ids of those that nobody chose by hand: one that does not show this image's
 * nebula (MLRSkyLikeness()) is left out.
 * Returns { less (whole channels, or null: nothing could be used), cells
 * (the nebula per channel, or null for one without), width, height, factor,
 * used: [ { id, filter, survey (D340: taken by the tool itself) } ],
 * left (MLRSkyLeft()), stars: the view's own
 * MLROtherFilterCells(), cleaned: [ { id, found: true, false, or null: not
 * looked for } ] (D321: whether an image's own reflections were taken out of
 * it first; [] without optics), judged: [ { id, survey, like, used } ] (D469),
 * notes: [ what was left out, and why ] }. Images that are no longer open,
 * or of another size, are left out, and so are those made from the view's own
 * image (D432: they hold its reflections, which would pass for nebula). Everything runs with the stars out or
 * nothing does: where the tool fails on one image, all are taken as they
 * are.
 */
function MLROtherFilterSky( view, channels, others, options )
{
   const o = Object.assign( { progress: null, optics: null, pictures: [], judge: [] }, options || {} );
   const W = view.image.width;
   const H = view.image.height;
   const factor = MLRSkyFactor( W );
   const out = { less: null, cells: null, width: Math.ceil( W/factor ), height: Math.ceil( H/factor ), factor,
                 used: [], left: 1, stars: null, cleaned: [], judged: [], notes: [] };
   const open = MLROtherFilterViews( view );
   for ( const q of open )
      if ( o.pictures.indexOf( q.id ) >= 0 )
      {
         q.survey = true;
         q.other = q.solved;
         q.close = false;
      }
   let views = [];
   for ( const id of (others.views || []) )
   {
      if ( id === view.id )
         continue;
      const q = open.find( v => v.id === id );
      if ( q === undefined )
         out.notes.push( id + " is not open: left out" );
      else if ( !q.usable )
         out.notes.push( id + ((q.reason.indexOf( "it shows" ) === 0) ? " " + q.reason.replace( /^it /, "" ) : " has another size") + ": left out" );
      else if ( !q.solved && Math.abs( MLRSkySameGrain( channels[0], MLRReadChannels( View.viewById( id ).image )[0], W, H ) ) > MLR_SKY_GRAIN_SAME )
      {
         // (D469: said of one that was chosen)
         if ( o.judge.indexOf( id ) < 0 )
            out.notes.push( id + " was made from this image (it has the same noise), so the reflections are in it too: left out" );
         out.judged.push( { id, survey: false, like: NaN, used: false, why: "it was made from this image (it has the same noise), so the reflections are in it too" } );
      }
      else
         views.push( q );
   }
   if ( views.length === 0 )
      return out;
   const kept = MLRSettingsReadText( MLRPersistenceKey( "Stars/Model" ) );
   const model = (kept !== null && File.exists( kept )) ? kept : "";
   const Cells = tool =>
   {
      const list = [];
      const total = views.length + 1;
      for ( let k = 0; k < total; ++k )
      {
         if ( o.progress !== null )
            o.progress( k, total );
         if ( k > 0 && views[k - 1].solved )
         {
            list.push( MLROtherFilterPicture( view, View.viewById( views[k - 1].id ), factor ) );
            continue;
         }
         const X = (k === 0) ? channels : MLRReadChannels( View.viewById( views[k - 1].id ).image );
         const c = MLROtherFilterCells( X, W, H, factor, { tool, model } );
         if ( c.reason !== "" )
            return { list: null, reason: c.reason };
         list.push( c );
      }
      return { list, reason: "" };
   };
   let made = Cells( others.tool || "" );
   if ( made.list === null )
   {
      out.notes.push( "the stars could not be taken out (" + made.reason + "): the images are used with their stars" );
      made = Cells( "" );
   }
   out.stars = made.list[0];
   // D469: how much of this nebula each of them shows
   const judged = views.map( ( q, k ) =>
   {
      const like = Math.max( ...out.stars.cells.flatMap( a => made.list[k + 1].cells.map( b => MLRSkyLikeness( a, b, out.width, out.height ) ) ) );
      return { id: q.id, survey: q.survey === true, like, used: o.judge.indexOf( q.id ) < 0 || like >= MLR_OTHERSKY_LIKE, why: "" };
   } );
   out.judged = out.judged.concat( judged );
   made.list = made.list.filter( ( c, k ) => k === 0 || judged[k - 1].used );
   views = views.filter( ( q, k ) => judged[k].used );
   if ( views.length === 0 )
      return out;
   const refs = out.refs = MLROtherFilterClean( out, view, channels, views, made.list, o );
   out.cells = channels.map( ( X, c ) => (c < out.stars.cells.length) ?
                                         MLRSkyFromOthers( out.stars.cells[c], refs, out.width, out.height ) : null );
   if ( out.cells.every( N => N === null ) )
   {
      out.cells = null;
      out.notes.push( "the other images hold too little to tell the nebula from" );
      return out;
   }
   out.used = views.map( q => ( { id: q.id, filter: q.filter, survey: q.survey === true } ) );
   out.left = Math.min( ...out.cells.map( ( N, c ) => (N !== null) ? MLRSkyLeft( out.stars.cells[c], N, out.width, out.height ) : 1 ) );
   if ( out.left > MLR_OTHERS_LEFT_MOST )
      out.notes.push( MLROtherFilterLittle( view, channels, views, factor ) );
   out.less = MLROtherFilterLess( out, channels, W, H );
   return out;
}

/*
 * D393 (design 7.85): what is said where the other images tell little of an
 * image's nebula: which of them do not belong to it, by their stars; else that
 * there is little nebula to tell. (Pictures placed by their sky coordinates
 * are not compared.)
 */
function MLROtherFilterLittle( view, channels, views, factor )
{
   const own = views.filter( q => !q.solved );
   if ( own.length === 0 )
      return "they show little of this image's nebula: check that they show the same target";
   const W = view.image.width;
   const H = view.image.height;
   const Stars = X => MLRBuildMaps( [ X ], W, H, factor, { meanOnly: true } );
   const mine = Stars( channels[0] );
   const strange = own.filter( q => MLRSkySameStars( mine.mean[0], Stars( MLRReadChannels( View.viewById( q.id ).image )[0] ).mean[0],
                                                     mine.width, mine.height ) < MLR_OTHERS_SAME_STARS );
   if ( strange.length === 0 )
      return "they match this image (the same stars at the same places), but there is little nebula in it that stands out of the noise, so they change little";
   return strange.map( q => q.id ).join( ", " ) + ((strange.length === 1) ? " does" : " do") + " not have the stars of this image at the same places: check that " +
          ((strange.length === 1) ? "it shows the same target and is" : "they show the same target and are") + " registered to it";
}

/*
 * D321 (design 7.51): the cells of all channels of the images views, less the
 * reflections each of them has of its own (MLRSkyClean()); sets sky.cleaned.
 * list: the view's and their MLROtherFilterCells(); o: MLROtherFilterSky()'s
 * options.
 */
function MLROtherFilterClean( sky, view, channels, views, list, o )
{
   const own = MLRViewFilterName( view );
   const images = [];
   list.forEach( ( c, k ) =>
   {
      // (D328: another telescope's picture has no reflections of this kind)
      const filter = (k === 0) ? own : (views[k - 1].other ? "" : views[k - 1].filter);
      const lambda = MLRSkyWavelengths( filter, c.cells.length );
      c.cells.forEach( ( cells, j ) => images.push( { cells, lambda: lambda[j], filter, view: k } ) );
   } );
   const as = images.filter( q => q.view > 0 ).map( q => q.cells );
   if ( o.optics === null || !(o.optics.pitch > 0) || !(o.optics.focalRatio > 0) )
      return as;
   for ( const q of images )
      // the image itself from those that were chosen; they from it and each other, but for one that has them almost there
      q.from = images.map( ( p, i ) => i ).filter( i => images[i] !== q && ((q.view === 0) ? images[i].view > 0 :
                  (images[i].view === q.view || !MLRSkyTooClose( q.filter, images[i].filter ))) );
   const key = JSON.stringify( [ list.map( c => [ c.stars, c.key ] ), images.map( q => [ q.lambda, q.from ] ), o.optics, sky.factor ] );
   if ( s_MLROtherClean.key !== key )
   {
      const withStars = MLRBuildMaps( [ channels[0] ], view.image.width, view.image.height, sky.factor, { meanOnly: true } ).mean[0];
      const given = Object.assign( { width: sky.width, height: sky.height, star: MLRSkyBrightest( withStars, list[0].cells[0], sky.width, sky.height ) }, o.optics );
      // D391: from an earlier session of this version, when all that goes into it is the same
      const name = MLRCellsName( [ "clean " + VERSION, JSON.stringify( [ images.map( q => [ q.lambda, q.from ] ), given ] ) ].concat( images.map( q => q.cells ) ) );
      const stored = MLRCellsRead( name );
      if ( stored !== null )
         s_MLROtherClean = { key, result: Object.assign( { patterns: stored.arrays.map( a => (a.length > 0) ? a : null ) }, stored.note ) };
      else
      {
         const result = MLRSkyClean( images, Object.assign( { progress: ( done, total ) =>
         {
            if ( o.progress !== null )
               o.progress( done, total, "clean" );
         } }, given ) );
         MLRCellsWrite( name, { ladders: result.ladders, hole: result.hole }, result.patterns.map( p => (p !== null) ? p : new Float32Array( 0 ) ) );
         s_MLROtherClean = { key, result };
      }
   }
   const r = s_MLROtherClean.result;
   sky.cleaned = views.map( ( v, k ) =>
   {
      const mine = images.map( ( q, i ) => i ).filter( i => images[i].view === k + 1 );
      return { id: v.id, found: mine.some( i => r.patterns[i] !== null ) ? true : (mine.some( i => images[i].lambda > 0 ) ? false : null) };
   } ).filter( ( q, k ) => !views[k].other );
   const clean = [];
   images.forEach( ( q, i ) =>
   {
      if ( q.view > 0 )
         clean.push( (r.patterns[i] !== null) ? q.cells.map( ( v, n ) => v - r.patterns[i][n] ) : q.cells );
   } );
   return clean;
}

/*
 * D321: what became of the other images' own reflections, for the status line,
 * the report and the console; "" when they were not looked for.
 */
function MLROtherFilterCleanText( sky )
{
   const Ids = found => sky.cleaned.filter( q => q.found === found ).map( q => q.id ).join( ", " );
   const parts = [];
   if ( Ids( true ) !== "" )
      parts.push( "the reflections of " + Ids( true ) + " were taken out of the nebula" );
   if ( Ids( false ) !== "" )
      parts.push( ((parts.length > 0) ? "" : "no reflections of their own were found in the other filters: ") + ((parts.length > 0) ? "none were found in " : "") + Ids( false ) );
   if ( Ids( null ) !== "" )
      parts.push( "not looked for in " + Ids( null ) + " (its colour is not known, or it passes them all)" );
   return parts.join( "; " );
}

/*
 * Whole channels less the nebula of sky (MLROtherFilterSky()).
 */
function MLROtherFilterLess( sky, channels, W, H )
{
   return channels.map( ( X, c ) => (sky.cells[c] !== null && sky.cells[c] !== undefined) ?
                                    MLRSkyTaken( X, W, H, sky.cells[c], sky.width, sky.height, sky.factor ) : X );
}

/*
 * D392 (design 7.84): the nebula once more, now that the pattern is known. The
 * other images take a share of the reflections for nebula (R77: the more
 * images, the more of it, a quarter with twelve), and what is measured on the
 * image less that nebula comes out too faint by it. So the pattern (per
 * channel, on the sky's cells) goes out of the image's cells before the nebula
 * is worked out from the others. A sky like the one given, or null where that
 * leaves nothing to work with.
 */
function MLROtherFilterAgain( sky, channels, W, H, pattern )
{
   const cells = MLROtherFilterWithout( sky, pattern );
   if ( cells === null )
      return null;
   const out = Object.assign( {}, sky, { cells } );
   out.less = MLROtherFilterLess( out, channels, W, H );
   return out;
}

/*
 * The cells of the nebula worked out with pattern (per channel, on the sky's
 * cells) out of the image; null where that leaves nothing to work with.
 */
function MLROtherFilterWithout( sky, pattern )
{
   // (the others are the same in every pass and channel: a third less time)
   const kept = new Map;
   const cells = sky.cells.map( ( N, c ) => (N === null) ? null :
                                MLRSkyFromOthers( sky.stars.cells[c].map( ( v, q ) => v - pattern[c][q] ), sky.refs, sky.width, sky.height, { kept } ) );
   return cells.some( ( N, c ) => N === null && sky.cells[c] !== null ) ? null : cells;
}

/*
 * Keeps the cells of an image whose stars were taken out already (the
 * preview's Starless), so that the tool does not run on it again.
 */
function MLROtherFilterKeep( stars, width, height )
{
   const factor = MLRSkyFactor( width );
   const at = stars.tool + "/" + factor + "/" + stars.key;
   if ( s_MLROtherCells[at] === undefined )
      s_MLROtherCells[at] = { cells: MLRBuildMaps( stars.planes, width, height, factor, { meanOnly: true } ).mean,
                              stars: stars.tool, key: stars.key, planes: null, seconds: 0, reason: "" };
}

/*
 * The images sky was worked out from, in words: "Ha, OIII and 4 public
 * survey pictures" (D340: those the tool took itself are not named, their
 * windows are closed).
 */
function MLROtherFilterNames( sky )
{
   const own = sky.used.filter( q => q.survey !== true ).map( q => q.id ).join( ", " );
   const n = sky.used.filter( q => q.survey === true ).length;
   return own + ((n === 0) ? "" : ((own !== "") ? " and " : "") + n + " public survey picture" + ((n > 1) ? "s" : ""));
}

/*
 * The line of the used images, for the report and the console.
 */
function MLROtherFilterLine( sky )
{
   return "nebula worked out from " + MLROtherFilterNames( sky ) + ((sky.stars.stars !== "") ?
          " (stars taken out by " + sky.stars.stars + ")" : " (with their stars)") +
          " and set aside while the pattern was measured" + ((MLROtherFilterCleanText( sky ) !== "") ? "; " + MLROtherFilterCleanText( sky ) : "");
}

/*
 * The parameter "others": { views, tool }, no file name and no folder; and
 * (D340) surveys: true where the detection takes the survey pictures itself,
 * views then [] when it had no others.
 */
function MLROthersParameterText( plan )
{
   const p = (plan !== null && plan !== undefined) ? plan : {};
   const o = (p.others !== null && p.others !== undefined) ? p.others : null;
   const surveys = p.surveys !== null && p.surveys !== undefined;
   if ( o === null && !surveys )
      return null;
   const t = { views: (o !== null && Array.isArray( o.views )) ? o.views : [], tool: ((o !== null) ? o.tool : p.surveys.tool) || "" };
   if ( o !== null && o.auto === true )
      t.auto = true;
   if ( o !== null && Array.isArray( o.pictures ) )
      t.pictures = o.pictures;
   if ( surveys )
      t.surveys = true;
   return MLRParamEncode( JSON.stringify( t ) );
}

/*
 * D340: the plan option surveys ({ tool }) of an "others" text, or null.
 */
function MLRSurveysFromText( text )
{
   if ( typeof text !== "string" )
      return null;
   try
   {
      const o = JSON.parse( MLRParamDecode( text ) );
      return (o !== null && typeof o === "object" && o.surveys === true) ? { tool: (typeof o.tool === "string") ? o.tool : "" } : null;
   }
   catch ( x )
   {
      return null;
   }
}

/*
 * The plan option of an "others" text, or null (none, or not a valid one).
 */
function MLROthersFromText( text )
{
   if ( typeof text !== "string" )
      return null;
   try
   {
      const o = JSON.parse( MLRParamDecode( text ) );
      if ( o === null || typeof o !== "object" || !Array.isArray( o.views ) )
         return null;
      const tool = (typeof o.tool === "string") ? o.tool : "";
      if ( o.auto === true )
         return { auto: true, tool };
      const views = o.views.filter( id => typeof id === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test( id ) );
      const pictures = Array.isArray( o.pictures ) ? { pictures: MLR_SURVEYS.map( s => s.id ).filter( id => o.pictures.indexOf( id ) >= 0 ) } : {};
      return (views.length > 0 || o.pictures !== undefined) ? Object.assign( { views, tool }, pictures ) : null;
   }
   catch ( x )
   {
      return null;
   }
}

function MLRImportOthersParameters()
{
   return Parameters.has( "others" ) ? MLROthersFromText( Parameters.getString( "others" ) ) : null;
}

function MLRImportSurveysParameter()
{
   return Parameters.has( "others" ) ? MLRSurveysFromText( Parameters.getString( "others" ) ) : null;
}

#endif   // __MLROtherFilters_js

// ----------------------------------------------------------------------------
// EOF MLROtherFilters.js - Released 2027-01-01
// ----------------------------------------------------------------------------
