// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRGaia.js - Released 2026-12-30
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
 * The colour of a bright star of an image by photometry (design section 14.9,
 * D440 to D442): PixInsight's Gaia process asked for the stars of the image
 * and for the bright one, the rest in MLRStarColour.js.
 *
 *    scale = new MLRStarScale( view, channels, levels, windows )
 *    p     = scale.colourOf( { x, y, radius } )
 *            { ok, reason, colour, error, by, G, index, release, stars }
 *
 * windows: those whose astrometric solution may hold for the image, the
 * likeliest first (a wrong one shows: the stars are not where they should be).
 *
 * The databases are those the user has set up in the Gaia process, on this
 * computer: nothing is downloaded, and no setting of the process is changed.
 * A test gives a stand-in for MLRGaiaCatalogue (scale.catalogue).
 */

#ifndef __MLRGaia_js
#define __MLRGaia_js

#include "MLRImageAccess.js"
#include "../core/MLRStarColour.js"

#define MLR_GAIA_ENOUGH        400     // measured stars of the field after which no fainter ones are asked for
#define MLR_GAIA_MOST          20000   // stars of the field at most
#define MLR_GAIA_LIMIT         20000   // and of one search
#define MLR_GAIA_AROUND        60      // arcsec about the bright star, for its motion since Gaia's epoch

// the databases by the process's names for them; sure: the colour index of the
// brightest stars holds (R85: DR3's does not)
var MLR_GAIA_RELEASES = [ { number: 4, stars: "DataRelease_4", spectra: "DataRelease_4_SP", sure: true },
                          { number: 3, stars: "DataRelease_3", spectra: "DataRelease_3_SP", sure: false } ];

// how faint, step by step
var MLR_GAIA_STEPS = [ -5, 11, 12.5, 14, 15.5, 17, 18.5 ];

var MLRGaiaCatalogue = class
{
   constructor()
   {
      this.m_Has = {};
   }

   /*
    * Whether a database (a name of MLR_GAIA_RELEASES) is set up.
    */
   has( name )
   {
      if ( !(name in this.m_Has) )
      {
         let ok = false;
         if ( typeof Gaia !== "undefined" && Gaia[name] !== undefined )
            try
            {
               const G = new Gaia;
               G.command = "get-info";
               G.dataRelease = Gaia[name];
               G.verbosity = 0;
               ok = G.executeGlobal() && G.isValid;
            }
            catch ( x )
            {
            }
         this.m_Has[name] = ok;
      }
      return this.m_Has[name];
   }

   /*
    * The stars of a database about ( ra, dec ) (degrees), of the magnitudes
    * above low up to high, the brightest first: [ { ra, dec (in the year
    * given), G, index (BP - RP, or null), colours (MLRStarSpectrumColours(),
    * or null) } ].
    */
   search( name, ra, dec, radius, low, high, year )
   {
      const G = new Gaia;
      G.command = "search";
      G.dataRelease = Gaia[name];
      G.centerRA = ra;
      G.centerDec = dec;
      G.radius = radius;
      G.magnitudeLow = low;
      G.magnitudeHigh = high;
      G.sourceLimit = MLR_GAIA_LIMIT;
      G.sortBy = Gaia.SortBy_G;
      G.photonFluxUnits = true;
      G.generateTextOutput = false;
      G.verbosity = 0;
      if ( !G.executeGlobal() )
         throw new Error( "the search failed" );
      const bands = (G.databaseSpectrumCount > 0) ? MLRStarBands( G.databaseSpectrumStart, G.databaseSpectrumStep, G.databaseSpectrumCount ) : null;
      const years = year - 2000 - (G.databaseEpoch - 2451545)/365.25;
      const out = [];
      for ( const s of G.sources )
      {
         const g = s[Gaia.sources_magG];
         if ( !(g > low) )
            continue;
         const flags = s[Gaia.sources_flags];
         const Moved = v => (isFinite( v ) && (flags & GaiaFlag.NoPM) === 0) ? v*years/3.6e6 : 0;
         const flux = (bands !== null) ? s[Gaia.sources_flux] : null;
         out.push( { ra: s[Gaia.sources_ra] + Moved( s[Gaia.sources_pmra] )/Math.max( 1e-6, Math.cos( s[Gaia.sources_dec]*Math.PI/180 ) ),
                     dec: s[Gaia.sources_dec] + Moved( s[Gaia.sources_pmdec] ), G: g,
                     index: ((flags & (GaiaFlag.NoGBPMag | GaiaFlag.NoGRPMag)) === 0) ? s[Gaia.sources_magBP] - s[Gaia.sources_magRP] : null,
                     colours: (flux !== null && flux !== undefined && flux.length >= bands[0][0].length) ? MLRStarSpectrumColours( flux, bands ) : null } );
      }
      return out;
   }
};

/*
 * The angle between two places { x (right ascension), y (declination) },
 * degrees.
 */
function MLRGaiaAngle( p, q )
{
   const D = Math.PI/180;
   const a = Math.sin( 0.5*(p.y - q.y)*D );
   const b = Math.sin( 0.5*(p.x - q.x)*D );
   return 2*Math.asin( Math.min( 1, Math.sqrt( a*a + Math.cos( p.y*D )*Math.cos( q.y*D )*b*b ) ) )/D;
}

var MLRStarScale = class
{
   constructor( view, channels, levels, windows )
   {
      this.windows = windows;
      this.window = null;        // the one whose solution is used
      this.channels = channels;
      this.levels = levels;
      this.W = view.image.width;
      this.H = view.image.height;
      this.catalogue = new MLRGaiaCatalogue;
      this.year = this.m_Year( view );
      this.m_Field = null;
   }

   /*
    * When the image was taken, in years (today without a date: the stars'
    * motion is all it is for).
    */
   m_Year( view )
   {
      const k = MLRViewKeywords( view ).find( q => q.name.toUpperCase() === "DATE-OBS" );
      const t = (k !== undefined) ? Date.parse( MLRKeywordText( k.value ) || "" ) : NaN;
      return 1970 + ((t === t) ? t : Date.now())/(365.25*86400000);
   }

   sky( x, y )
   {
      return this.window.imageToCelestial( new Point( x, y ) );
   }

   /*
    * The sources of a search with their places in the image; those outside
    * its part of the sky fall away.
    */
   m_Placed( sources )
   {
      const out = [];
      for ( const s of sources )
      {
         const p = this.window.celestialToImage( new Point( s.ra, s.dec ) );
         if ( p !== null && p.x > -100 && p.y > -100 && p.x < this.W + 100 && p.y < this.H + 100 )
            out.push( { x: p.x, y: p.y, G: s.G, index: s.index, colours: s.colours } );
      }
      return out;
   }

   /*
    * How the image's colours follow Gaia's (MLRStarFit()), measured once.
    */
   field()
   {
      if ( this.m_Field === null )
      {
         const release = MLR_GAIA_RELEASES.find( r => this.catalogue.has( r.spectra ) );
         let first = { ok: false, reason: (this.windows.length === 0) ? "this image has no astrometric solution" :
                                                                        "PixInsight has no Gaia database with spectra (DR4/SP or DR3/SP)" };
         for ( const w of (release !== undefined) ? this.windows : [] )
         {
            this.window = w;
            const field = this.m_MeasureField( release );
            if ( field.ok || w === this.windows[0] )
               first = field;
            if ( field.ok )
               break;
         }
         this.m_Field = first;
      }
      return this.m_Field;
   }

   m_MeasureField( release )
   {
      const No = reason => ( { ok: false, reason } );
      const centre = this.sky( this.W/2, this.H/2 );
      const corners = [ [ 0, 0 ], [ this.W, 0 ], [ 0, this.H ], [ this.W, this.H ] ].map( c => this.sky( c[0], c[1] ) );
      if ( centre === null || corners.some( c => c === null ) )
         return No( "the image's astrometric solution does not cover all of it" );
      const radius = 1.02*Math.max( ...corners.map( c => MLRGaiaAngle( centre, c ) ) );
      const stars = [];
      let measured = [];
      let r = null;
      for ( let k = 1; k < MLR_GAIA_STEPS.length; ++k )
      {
         MLRHeartbeat( "gaia" );
         const found = this.m_Placed( this.catalogue.search( release.spectra, centre.x, centre.y, radius, MLR_GAIA_STEPS[k - 1], MLR_GAIA_STEPS[k], this.year ) );
         stars.push( ...found );
         const last = k === MLR_GAIA_STEPS.length - 1 || stars.length >= MLR_GAIA_MOST;
         MLRHeartbeat( "field" );
         let more = found;
         if ( r === null )
         {
            r = MLRStarApertureRadius( this.channels, this.W, this.H, stars, this.levels, last ? 3 : 10 );
            more = stars;
         }
         if ( r !== null )
            measured.push( ...MLRStarPhotometry( this.channels, this.W, this.H, more, this.levels, r ) );
         if ( last || measured.length >= MLR_GAIA_ENOUGH )
            break;
      }
      if ( r !== null )
      {
         // those with a neighbour do not count
         const alone = MLRStarAlone( stars, MLR_STAR_NEAR*r );
         const at = new Set( stars.filter( ( s, k ) => alone[k] ).map( s => s.x + " " + s.y ) );
         measured = measured.filter( s => at.has( s.x + " " + s.y ) );
      }
      return MLRStarFit( measured );
   }

   /*
    * The faintest magnitude the star at ( x, y ) can have: that of the light
    * its saturated patch still shows.
    */
   m_Faintest( field, star )
   {
      const a = this.channels[1];
      let sum = 0;
      const n = Math.ceil( star.radius );
      for ( let y = Math.max( 0, Math.round( star.y ) - n ); y <= Math.min( this.H - 1, Math.round( star.y ) + n ); ++y )
         for ( let x = Math.max( 0, Math.round( star.x ) - n ); x <= Math.min( this.W - 1, Math.round( star.x ) + n ); ++x )
            if ( Math.hypot( x - star.x, y - star.y ) <= star.radius )
               sum += a[y*this.W + x];
      return (sum > 0) ? field.zero - 2.5*Math.log10( sum ) : Infinity;
   }

   /*
    * The colour of the star { x, y, radius (of its saturated patch, px) } (see
    * the head of this file).
    */
   colourOf( star )
   {
      try
      {
         const field = this.field();
         if ( !field.ok )
            return { ok: false, reason: field.reason };
         MLRHeartbeat( "gaia" );
         const at = this.sky( star.x, star.y );
         const beside = this.sky( star.x + 10, star.y );
         const near = Math.max( 6, 1.2*star.radius );
         const radius = MLR_GAIA_AROUND/3600 + near*MLRGaiaAngle( at, beside )/10;
         const most = this.m_Faintest( field, star );
         let first = null;
         for ( const release of MLR_GAIA_RELEASES )
         {
            const sources = [];
            for ( const name of [ release.spectra, release.stars ] )
               if ( this.catalogue.has( name ) )
                  for ( const s of this.m_Placed( this.catalogue.search( name, at.x, at.y, radius, -5, 21, this.year ) ) )
                     // (the same star in both)
                     if ( Math.hypot( s.x - star.x, s.y - star.y ) <= near && !sources.some( q => Math.abs( q.G - s.G ) < 0.1 && Math.hypot( q.x - s.x, q.y - s.y ) < 2 ) )
                        sources.push( { G: s.G, index: s.index, spectrum: s.colours, sure: release.sure, x: s.x, y: s.y } );
            const c = MLRStarColour( field, sources, most );
            if ( c.ok )
               return Object.assign( c, { release: release.number, stars: field.n } );
            if ( first === null || sources.length > 0 )
               first = c;
         }
         return first;
      }
      catch ( x )
      {
         if ( MLRIsCancel( x ) )
            throw x;
         return { ok: false, reason: "PixInsight's Gaia database could not be read" };
      }
   }
};

#endif   // __MLRGaia_js

// ----------------------------------------------------------------------------
// EOF MLRGaia.js - Released 2026-12-30
// ----------------------------------------------------------------------------
