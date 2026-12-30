// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRAnimFrames.js - Released 2026-12-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.26
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * MLR Compare, the frames (design section 15, D415, D416): the common
 * size of images that differ in size, the part of it that is shown, the
 * reduction to the size of the output, how each frame is brightened, and where
 * its name stands.
 *
 * A canvas holds every frame at its own scale, each in its middle; what no
 * frame covers is black. A region is a part of the canvas in its pixels.
 */

#ifndef __MLRAnimFrames_js
#define __MLRAnimFrames_js

#include "MLRDisplay.js"

#define MLR_ANIM_SECONDS_MIN        0.05
#define MLR_ANIM_SECONDS_MAX        60
#define MLR_ANIM_ROUNDS_MAX         100    // of a video
#define MLR_ANIM_SIDE_MIN           100
#define MLR_ANIM_SIDE_MAX           4000
#define MLR_ANIM_REGION_MIN         16     // a smaller part is taken for a click
#define MLR_ANIM_STRETCHED_MEDIAN   0.1    // a median above it: not linear
#define MLR_ANIM_DARK_MEDIAN        0.01   // a median below it: linear, whatever the history says
#define MLR_ANIM_ALIKE_SIGMAS       3      // before and after: their medians are this near, in units of the larger noise,
#define MLR_ANIM_ALIKE_NOISE        0.3    // and their noise differs by less than this part of it;
#define MLR_ANIM_ALIKE_NEAR         0.25   // where the noise itself was changed: medians this near,
#define MLR_ANIM_ALIKE_RATIO        10     // and noises within this factor
#define MLR_ANIM_PRINT_MOST         16384  // differences of neighbouring samples that are kept to tell the noise by
#define MLR_ANIM_LIGHT_QUANTILE     0.999  // a correction's light at this quantile is shown white
#define MLR_ANIM_LIGHT_FAINT        0.002  // of that light; below it there is none
#define MLR_ANIM_LIGHT_EMPTY        0.33   // an image with more pixels of exactly 0 is a mask, not a sky
#define MLR_ANIM_AMOUNT_MOST        100    // of a stretch
#define MLR_ANIM_LIGHT_MOST         0.8    // the light (below) at that amount
#define MLR_ANIM_CLIP_MOST          -0.6   // and the black point, in units of the noise from the sky (the main window's Strong)

/*
 * A stretch is an amount from 0 to 100 (D423). Its presets, at the places they
 * have on the main window's slider (design 7.19): as the image is, PixInsight's
 * screen stretch and the boosted form of it. light: how bright the typical light
 * of a correction is shown (0: evenly from black to white); between the presets
 * in proportion.
 */
var MLR_ANIM_STRETCHES = [ { text: "None", amount: 0, light: 0 }, { text: "Basic STF", amount: MLR_DISPLAY_PRESETS[1].slider, light: 0.35 },
                           { text: "Boosted STF", amount: MLR_DISPLAY_PRESETS[2].slider, light: 0.65 } ];
var MLR_ANIM_BASIC = MLR_ANIM_STRETCHES[1].amount;

/*
 * In place of an amount: the stretch that the image has on PixInsight's screen
 * (D429). The amounts never use that one; they are worked out from the image.
 */
var MLR_ANIM_PI = "PI";
var MLR_ANIM_PI_TEXT = "PI Stretch";

var MLR_ANIM_STARLESS_NAME = " starless";   // after the name of a frame without its stars

/*
 * Processes that leave an image stretched, as an image's history names them.
 */
var MLR_ANIM_STRETCHERS = [ "HistogramTransformation", "GeneralizedHyperbolicStretch", "ArcsinhStretch", "MaskedStretch", "AutoHistogram",
                            "MultiscaleAdaptiveStretch" ];

/*
 * Where the names stand in the picture (D421); x, y: 0 at the left or the top,
 * 1 at the right or the bottom.
 */
var MLR_ANIM_PLACES = [ { key: "topLeft", text: "Top left", x: 0, y: 0 }, { key: "topCentre", text: "Top centre", x: 0.5, y: 0 },
                        { key: "topRight", text: "Top right", x: 1, y: 0 }, { key: "bottomLeft", text: "Bottom left", x: 0, y: 1 },
                        { key: "bottomCentre", text: "Bottom centre", x: 0.5, y: 1 }, { key: "bottomRight", text: "Bottom right", x: 1, y: 1 } ];

// ----------------------------------------------------------------------------
// Sizes
// ----------------------------------------------------------------------------

/*
 * The canvas of images of these sizes ([ { width, height } ]): the largest
 * width and the largest height, so that nothing of any frame is cut off.
 */
function MLRAnimCanvas( sizes )
{
   return { width: sizes.reduce( ( m, s ) => Math.max( m, s.width ), 0 ), height: sizes.reduce( ( m, s ) => Math.max( m, s.height ), 0 ) };
}

/*
 * Where an image lies in the canvas: in its middle, on whole pixels.
 */
function MLRAnimPlace( canvas, size )
{
   return { x: Math.floor( (canvas.width - size.width)/2 ), y: Math.floor( (canvas.height - size.height)/2 ) };
}

/*
 * A region { x, y, width, height } on whole pixels inside the canvas; null, and
 * one too small, stand for the whole.
 */
function MLRAnimRegion( canvas, region )
{
   const whole = { x: 0, y: 0, width: canvas.width, height: canvas.height };
   if ( region === null || region === undefined )
      return whole;
   const x0 = Math.max( 0, Math.min( canvas.width, Math.round( region.x ) ) );
   const y0 = Math.max( 0, Math.min( canvas.height, Math.round( region.y ) ) );
   const x1 = Math.max( x0, Math.min( canvas.width, Math.round( region.x + region.width ) ) );
   const y1 = Math.max( y0, Math.min( canvas.height, Math.round( region.y + region.height ) ) );
   if ( x1 - x0 < MLR_ANIM_REGION_MIN || y1 - y0 < MLR_ANIM_REGION_MIN )
      return whole;
   return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/*
 * The size of the output: the region's, reduced until its longest side is at
 * most longest pixels; never enlarged.
 */
function MLRAnimOutputSize( region, longest )
{
   const side = Math.max( region.width, region.height );
   const scale = Math.min( 1, longest/side );
   return { width: Math.max( 1, Math.round( scale*region.width ) ), height: Math.max( 1, Math.round( scale*region.height ) ) };
}

// ----------------------------------------------------------------------------
// Reduction
// ----------------------------------------------------------------------------

/*
 * The bins of n source pixels in [ from, to ) (region pixels) for out cells
 * over length pixels: the first cell each falls in and its share of it; the
 * rest goes to the next cell.
 */
function MLRAnimBins( from, to, length, out )
{
   const f = length/out;
   const first = new Int32Array( Math.max( 0, to - from ) );
   const share = new Float64Array( first.length );
   for ( let k = 0; k < first.length; ++k )
   {
      const a = from + k;
      let cell = Math.min( out - 1, Math.floor( a/f + 1e-9 ) );
      const edge = (cell + 1)*f;
      share[k] = (cell === out - 1) ? 1 : Math.max( 0, Math.min( 1, edge - a ) );
      first[k] = cell;
   }
   return { first, share, f };
}

/*
 * One channel of an image brought to the size of the output, as the means over
 * the area of each output pixel. The rows are given in any portions:
 *
 *    const r = new MLRAnimReducer( size, place, region, out );
 *    r.addRows( samples, y, rows )   image rows y ... y + rows - 1, columns
 *                                    r.x0 ... r.x1 - 1; needed are r.y0 ... r.y1 - 1
 *    r.result()                      out.width x out.height; 0 where the image is not
 */
var MLRAnimReducer = class
{
   constructor( size, place, region, out )
   {
      this.x0 = Math.max( 0, region.x - place.x );
      this.x1 = Math.max( this.x0, Math.min( size.width, region.x + region.width - place.x ) );
      this.y0 = Math.max( 0, region.y - place.y );
      this.y1 = Math.max( this.y0, Math.min( size.height, region.y + region.height - place.y ) );
      this.m_Width = out.width;
      this.m_Columns = MLRAnimBins( this.x0 + place.x - region.x, this.x1 + place.x - region.x, region.width, out.width );
      this.m_Rows = MLRAnimBins( this.y0 + place.y - region.y, this.y1 + place.y - region.y, region.height, out.height );
      this.m_Sum = new Float64Array( out.width*out.height );
      this.m_Line = new Float64Array( out.width + 1 );
   }

   addRows( samples, y, rows )
   {
      const n = this.x1 - this.x0;
      const first = this.m_Columns.first;
      const share = this.m_Columns.share;
      const line = this.m_Line;
      const w = this.m_Width;
      for ( let j = 0; j < rows; ++j )
      {
         line.fill( 0 );
         for ( let i = 0, q = j*n; i < n; ++i, ++q )
         {
            const v = samples[q];
            // (NaN and infinity count as nothing)
            if ( v - v !== 0 )
               continue;
            const c = first[i];
            const s = share[i]*v;
            line[c] += s;
            line[c + 1] += v - s;
         }
         const k = y + j - this.y0;
         const a = this.m_Rows.share[k];
         const r = this.m_Rows.first[k]*w;
         for ( let c = 0; c < w; ++c )
            this.m_Sum[r + c] += a*line[c];
         if ( a < 1 )
            for ( let c = 0; c < w; ++c )
               this.m_Sum[r + w + c] += (1 - a)*line[c];
      }
   }

   result()
   {
      const k = 1/(this.m_Columns.f*this.m_Rows.f);
      const out = new Float32Array( this.m_Sum.length );
      for ( let q = 0; q < out.length; ++q )
         out[q] = k*this.m_Sum[q];
      return out;
   }
};

// ----------------------------------------------------------------------------
// Brightness
// ----------------------------------------------------------------------------

/*
 * The background of an image from samples of each channel: { channels: [ {
 * med, sigma, count } ], median (their mean), light (MLRAnimLight() of an image
 * that is black for a good part, as a mask of what was removed; else null), print
 * (MLRAnimPrint(), per channel) }. Samples at 0 (borders) and at 1 (saturated) are left out.
 */
function MLRAnimStatistics( samples )
{
   let empty = Infinity;
   const channels = samples.map( a =>
   {
      const kept = new Float32Array( a.length );
      let n = 0;
      let zeros = 0;
      for ( let q = 0; q < a.length; ++q )
         if ( a[q] > 0 && a[q] < 1 )
            kept[n++] = a[q];
         else if ( a[q] === 0 )
            ++zeros;
      empty = Math.min( empty, zeros/a.length );
      const s = MLRDisplayMedianSigma( kept, n );
      return { med: s.med, sigma: s.sigma, count: n };
   } );
   return { channels, median: channels.reduce( ( s, c ) => s + c.med, 0 )/Math.max( 1, channels.length ), print: samples.map( a => MLRAnimPrint( a ) ),
            light: (empty > MLR_ANIM_LIGHT_EMPTY) ? MLRAnimLight( samples ) : null };
}

/*
 * Whether an image is linear, from its background and the names of the
 * processes in its history.
 */
function MLRAnimIsLinear( stats, processes )
{
   return stats.median < MLR_ANIM_DARK_MEDIAN || stats.median <= MLR_ANIM_STRETCHED_MEDIAN && !processes.some( p => MLR_ANIM_STRETCHERS.indexOf( p ) >= 0 );
}

/*
 * The light of a correction from samples of it (before minus after, per
 * channel): { white (its brightest light; 0: nothing), typical (its median, over
 * white), sign (-1: the second image is the brighter one) }. One of each for all
 * channels, so that its colour stays.
 */
function MLRAnimLight( samples )
{
   let plus = 0;
   let minus = 0;
   for ( const a of samples )
   {
      plus = Math.max( plus, MLRDisplayPositiveQuantile( a, MLR_ANIM_LIGHT_QUANTILE ) );
      minus = Math.max( minus, MLRDisplayPositiveQuantile( a.map( v => -v ), MLR_ANIM_LIGHT_QUANTILE ) );
   }
   const sign = (plus >= minus) ? 1 : -1;
   const white = Math.max( plus, minus );
   const least = MLR_ANIM_LIGHT_FAINT*white;
   let n = 0;
   const all = new Float32Array( samples.reduce( ( s, a ) => s + a.length, 0 ) );
   if ( white > 0 )
      for ( const a of samples )
         for ( let q = 0; q < a.length; ++q )
            if ( sign*a[q] > least )
               all[n++] = sign*a[q];
   return { white, typical: (n > 0) ? MLRDisplayMedianOf( all, n )/white : 0, sign };
}

/*
 * What the noise of an image is told by: differences of neighbouring samples.
 */
function MLRAnimPrint( samples )
{
   const step = Math.max( 2, Math.ceil( samples.length/MLR_ANIM_PRINT_MOST ) );
   const out = new Float32Array( Math.floor( samples.length/step ) );
   for ( let k = 0; k < out.length; ++k )
      out[k] = samples[k*step + 1] - samples[k*step];
   return out;
}

/*
 * Whether two images have the same noise, as before and after a correction: from
 * their prints in one channel.
 */
function MLRAnimSameNoise( a, b )
{
   if ( a === undefined || b === undefined || a.length !== b.length )
      return false;
   const x = new Float32Array( a.length );
   const y = new Float32Array( a.length );
   const d = new Float32Array( a.length );
   let n = 0;
   for ( let k = 0; k < a.length; ++k )
      if ( a[k] !== 0 || b[k] !== 0 )
      {
         x[n] = Math.abs( a[k] );
         y[n] = Math.abs( b[k] );
         d[n++] = Math.abs( a[k] - b[k] );
      }
   return n > 0 && MLRDisplayMedianOf( d, n ) < MLR_ANIM_ALIKE_NOISE*Math.min( MLRDisplayMedianOf( x, n ), MLRDisplayMedianOf( y, n ) );
}

/*
 * Whether two images are the same picture before and after something, so that one
 * stretch must serve both: in every channel the same noise and medians not far
 * apart, or, where the noise was changed, nearly the same median and a noise of
 * the same order. The larger noise is the measure of the medians: reflections over
 * a good part of an image raise both. It is not enough by itself: a map of rejected
 * pixels, whose values spread widely, would be alike to any image (D427).
 */
function MLRAnimAlike( a, b )
{
   return a.channels.length === b.channels.length && a.channels.every( ( p, c ) =>
   {
      const q = b.channels[c];
      const most = Math.max( p.sigma, q.sigma );
      const least = Math.min( p.sigma, q.sigma );
      const apart = Math.abs( p.med - q.med );
      return least > 0 && apart <= MLR_ANIM_ALIKE_SIGMAS*most &&
             (apart <= MLR_ANIM_ALIKE_NEAR*most && most <= MLR_ANIM_ALIKE_RATIO*least || MLRAnimSameNoise( (a.print || [])[c], (b.print || [])[c] ));
   } );
}

/*
 * An amount as a whole number from 0 to 100, or PixInsight's stretch; what is
 * neither gives the basic one.
 */
function MLRAnimAmount( value )
{
   if ( value === MLR_ANIM_PI )
      return value;
   const v = Number( value );
   return (v === v) ? Math.round( Math.max( 0, Math.min( MLR_ANIM_AMOUNT_MOST, v ) ) ) : MLR_ANIM_BASIC;
}

/*
 * An amount in words: its preset, or "STF 37".
 */
function MLRAnimAmountText( amount )
{
   if ( amount === MLR_ANIM_PI )
      return MLR_ANIM_PI_TEXT;
   const s = MLR_ANIM_STRETCHES.find( q => q.amount === amount );
   return (s !== undefined) ? s.text : "STF " + amount;
}

/*
 * How bright the typical light of a correction is shown at an amount.
 */
function MLRAnimAmountLight( amount )
{
   const stops = MLR_ANIM_STRETCHES.concat( { amount: MLR_ANIM_AMOUNT_MOST, light: MLR_ANIM_LIGHT_MOST } );
   const k = Math.max( 1, stops.findIndex( s => amount <= s.amount ) );
   const a = stops[k - 1];
   const b = stops[k];
   return a.light + (b.light - a.light)*(amount - a.amount)/(b.amount - a.amount);
}

/*
 * The black point c (in units of the noise from the sky) and the sky's grey B of an
 * amount, and share: how much of them is used, 1 from Basic on. Above Boosted only
 * the black point rises: the sky would soon be black at the main window's
 * strongest, which flattens it first.
 */
function MLRAnimSetting( amount )
{
   const basic = MLR_DISPLAY_PRESETS[1];
   const boosted = MLR_DISPLAY_PRESETS[2];
   if ( amount <= basic.slider )
      return { c: basic.c, B: basic.B, share: amount/basic.slider };
   if ( amount <= boosted.slider )
      return Object.assign( MLRDisplaySetting( amount ), { share: 1 } );
   return { c: boosted.c*Math.pow( MLR_ANIM_CLIP_MOST/boosted.c, (amount - boosted.slider)/(MLR_ANIM_AMOUNT_MOST - boosted.slider) ), B: boosted.B, share: 1 };
}

/*
 * The mapping of an amount for images with the same background: the darkest of
 * their black points, so that none loses its shadows, and the middle of their
 * medians at the amount's grey. An image that is there twice does not count more.
 * From None to Basic the sky's grey rises evenly. Basic is what PixInsight's
 * automatic screen stretch gives with its standard settings.
 */
function MLRAnimMapping( all, amount, linked )
{
   const p = MLRAnimSetting( amount );
   const channels = all[0].channels.map( ( x, c ) =>
   {
      const q = all.map( s => s.channels[c] );
      const med = (Math.min( ...q.map( s => s.med ) ) + Math.max( ...q.map( s => s.med ) ))/2;
      // (without noise, as in an image of few levels, black stays at 0)
      const sigma = q.every( s => s.sigma > 0 ) ? (Math.min( ...q.map( s => s.med + p.c*s.sigma ) ) - med)/p.c : -med/p.c;
      return { med0: med, sigma0: sigma, med1: med, sigma1: sigma, sBar: 0 };
   } );
   const full = MLRDisplayMapping( { channels }, { low: -1, c: p.c, B: p.B, w: 0 }, linked );
   // (an empty channel stays as it is)
   if ( !linked )
      full.forEach( ( m, c ) => { if ( !(channels[c].med0 > 0) ) { m.c0 = 0; m.m = 0.5; } } );
   if ( p.share === 1 )
      return full;
   const mean = channels.reduce( ( s, c ) => s + c.med0, 0 )/channels.length;
   return full.map( ( m, c ) =>
   {
      const med = linked ? mean : channels[c].med0;
      if ( !(med > 0) )
         return m;
      const c0 = p.share*m.c0;
      return { c0, m: MLRDisplayMTF( med + p.share*(p.B - med), med - c0 ), w: 0, sBar: 0 };
   } );
}

/*
 * Whose stretch of PixInsight's screen every frame has that is to have one: the
 * number of a frame, or -1 where there is none. frames: as MLRAnimStretches() has
 * them; wanted: per frame, whether it is to have one. With alike set, images that
 * show the same picture take that of the first of them that has one: PixInsight's
 * automatic stretches of before and after differ by what was corrected.
 */
function MLRAnimScreenOf( frames, wanted, alike )
{
   const own = frames.map( ( f, k ) => wanted[k] && !f.correction && f.screen !== null );
   const first = [];
   const out = frames.map( () => -1 );
   for ( const has of [ true, false ] )
      frames.forEach( ( f, k ) =>
      {
         if ( !wanted[k] || f.correction || own[k] !== has )
            return;
         const j = alike ? first.find( q => MLRAnimAlike( frames[q].stats, f.stats ) ) : undefined;
         if ( j !== undefined )
            out[k] = j;
         else if ( has )
         {
            out[k] = k;
            first.push( k );
         }
      } );
   return out;
}

/*
 * How every frame is brightened. frames: [ { stretch (an amount, or null: as
 * o.stretch says, for linear images only), linear, stats, screen (MLRAnimScreen()),
 * correction, light (of a correction or a mask, else null) } ]; o: { stretch,
 * linked (one stretch for the three colours), alike (one stretch for frames that
 * show the same picture) }. Returns per frame { amount, mapping
 * (MLRDisplayMapping()'s), white (what the pixels are divided by first), as (the
 * frame whose stretch it has, or its own number), missing (it was to have
 * PixInsight's stretch, and there is none) }.
 *
 * PixInsight's stretch is for any image that has one. Without one, and for a
 * correction, which is on no screen, it is the basic one, as far as the image is
 * linear.
 *
 * A correction is mostly black, so its background says nothing. It is shown from
 * 0 to its brightest light, with its typical light at a fixed grey: the ghost
 * around a star can be a hundred times brighter than the reflections.
 */
function MLRAnimStretches( frames, o )
{
   const groups = [];      // of frames that show the same picture: { amount, all (their stats), out (their results) }
   const wanted = frames.map( f => ((f.stretch !== null) ? f.stretch : o.stretch) === MLR_ANIM_PI );
   const screens = MLRAnimScreenOf( frames, wanted, o.alike === true );
   const result = frames.map( ( f, k ) =>
   {
      const n = f.stats.channels.length;
      if ( screens[k] >= 0 )
         return { amount: MLR_ANIM_PI, mapping: frames[screens[k]].screen, white: 1, as: screens[k], missing: false };
      const missing = wanted[k] && !f.correction && f.linear;
      const general = wanted[k] ? MLR_ANIM_BASIC : o.stretch;
      // (a correction is brightened also where linear images are not: it would be black)
      const amount = (f.stretch !== null && !wanted[k]) ? f.stretch : (f.correction ? Math.max( MLR_ANIM_BASIC, general ) : (f.linear ? general : 0));
      if ( f.light !== null && (f.correction || amount > 0) )
      {
         const mapping = MLRAnimIdentity( n );
         const light = MLRAnimAmountLight( amount );
         if ( f.light.typical > 0 && f.light.typical < light )
            for ( const m of mapping )
               m.m = MLRDisplayMTF( light, f.light.typical );
         return { amount, mapping, white: (f.light.white > 0) ? f.light.white : 1, as: k, missing };
      }
      if ( amount === 0 || !f.stats.channels.some( c => c.med > 0 ) )
         return { amount: 0, mapping: MLRAnimIdentity( n ), white: 1, as: k, missing };
      const out = { amount, mapping: null, white: 1, as: k, missing };
      const group = o.alike ? groups.find( g => g.amount === amount && MLRAnimAlike( g.all[0], f.stats ) ) : undefined;
      if ( group === undefined )
         groups.push( { amount, all: [ f.stats ], out: [ out ] } );
      else
      {
         out.as = group.out[0].as;
         group.all.push( f.stats );
         group.out.push( out );
      }
      return out;
   } );
   for ( const g of groups )
   {
      const mapping = MLRAnimMapping( g.all, g.amount, o.linked === true );
      for ( const out of g.out )
         out.mapping = mapping;
   }
   return result;
}

/*
 * The stretch an image of n channels has on PixInsight's screen, from its rows
 * [ midtones, black, white, .. ], as a mapping per channel, each with its own
 * white; null when there is none. (Its range expansion, for images with values
 * outside 0 to 1, is left out.)
 */
function MLRAnimScreen( stf, n )
{
   const rows = [];
   for ( let c = 0; c < n; ++c )
      rows.push( stf[c] );
   if ( rows.every( r => r[0] === 0.5 && r[1] === 0 && r[2] === 1 ) || rows.some( r => !(r[2] > r[1]) ) )
      return null;
   return rows.map( r => ( { c0: r[1]/r[2], m: r[0], w: 0, sBar: 0, white: r[2] } ) );
}

function MLRAnimIdentity( n )
{
   const out = [];
   for ( let c = 0; c < n; ++c )
      out.push( { c0: 0, m: 0.5, w: 0, sBar: 0 } );
   return out;
}

/*
 * A frame's pixels (AARRGGBB) from its reduced planes, one or three.
 */
function MLRAnimPixels( planes, stretch, width, height, out )
{
   return MLRDisplayRenderARGB( planes.map( ( p, c ) =>
   {
      const m = stretch.mapping[c];
      const white = stretch.white*((m.white > 0) ? m.white : 1);
      return (white === 1) ? p : p.map( v => v/white );
   } ), null, stretch.mapping, width, height, out, null );
}

/*
 * The box of a name of width x height pixels in a picture, pad pixels from its
 * edges, at a place (its key): { x0, y0, x1, y1 }, never outside the picture.
 */
function MLRAnimNameBox( place, picture, width, height, pad )
{
   const p = MLR_ANIM_PLACES.find( q => q.key === place ) || MLR_ANIM_PLACES[3];
   const At = ( share, room, size ) => Math.max( 0, Math.round( pad + share*(room - 2*pad - size) ) );
   const x0 = At( p.x, picture.width, width );
   const y0 = At( p.y, picture.height, height );
   return { x0, y0, x1: Math.min( picture.width, x0 + width ), y1: Math.min( picture.height, y0 + height ) };
}

/*
 * A time per frame within what the formats and a viewer take, in seconds, to
 * the hundredth; NaN gives the shortest.
 */
function MLRAnimSeconds( value )
{
   const v = Number( value );
   return Math.round( 100*Math.max( MLR_ANIM_SECONDS_MIN, Math.min( MLR_ANIM_SECONDS_MAX, (v === v) ? v : 0 ) ) )/100;
}

// ----------------------------------------------------------------------------
// The list of frames
// ----------------------------------------------------------------------------

/*
 * The order in which images were picked: order, without what is no longer
 * selected, then what is new, as the list has it.
 */
function MLRAnimPicked( order, selected )
{
   return order.filter( k => selected.indexOf( k ) >= 0 ).concat( selected.filter( k => order.indexOf( k ) < 0 ) );
}

/*
 * The list with the selected frames (their numbers) one place up (by -1) or
 * down (by 1), each other's order kept; those at the end stay there. This and
 * the next two return { frames, selected (their numbers now) }.
 */
function MLRAnimMove( frames, selected, by )
{
   const out = frames.slice();
   const on = frames.map( ( f, k ) => selected.indexOf( k ) >= 0 );
   const n = out.length;
   for ( let i = 1; i < n; ++i )
   {
      const k = (by < 0) ? i : n - 1 - i;
      const to = (by < 0) ? k - 1 : k + 1;
      if ( on[k] && !on[to] )
      {
         [ out[k], out[to] ] = [ out[to], out[k] ];
         [ on[k], on[to] ] = [ on[to], on[k] ];
      }
   }
   return { frames: out, selected: on.map( ( v, k ) => v ? k : -1 ).filter( k => k >= 0 ) };
}

/*
 * Copies of the selected frames, in their order, after the last of them.
 */
function MLRAnimDuplicate( frames, selected )
{
   const s = selected.slice().sort( ( a, b ) => a - b );
   if ( s.length === 0 )
      return { frames: frames.slice(), selected: [] };
   const at = s[s.length - 1] + 1;
   const copies = s.map( k => Object.assign( {}, frames[k], { source: frames[k].source.slice() } ) );
   return { frames: frames.slice( 0, at ).concat( copies, frames.slice( at ) ), selected: copies.map( ( c, k ) => at + k ) };
}

/*
 * Without the selected frames; the one that takes the first one's place is
 * selected then.
 */
function MLRAnimRemove( frames, selected )
{
   const out = frames.filter( ( f, k ) => selected.indexOf( k ) < 0 );
   const first = selected.reduce( ( m, k ) => Math.min( m, k ), frames.length );
   return { frames: out, selected: (out.length > 0 && selected.length > 0) ? [ Math.min( first, out.length - 1 ) ] : [] };
}

/*
 * Shows a frame with or without its stars; its name says so (D425): " starless"
 * comes after it, unless it ends so already or there is none, and only what was
 * put there goes again. Returns whether anything changed.
 */
function MLRAnimSetStarless( frame, on )
{
   if ( frame.source.length > 1 || frame.starless === on )
      return false;
   const ends = frame.caption.toLowerCase().endsWith( MLR_ANIM_STARLESS_NAME );
   if ( on && !ends && frame.caption.trim().length > 0 )
   {
      frame.caption = frame.caption.replace( /\s+$/, "" ) + MLR_ANIM_STARLESS_NAME;
      frame.named = true;
   }
   else if ( !on )
   {
      if ( frame.named && ends )
         frame.caption = frame.caption.substring( 0, frame.caption.length - MLR_ANIM_STARLESS_NAME.length );
      frame.named = false;
   }
   frame.starless = on;
   return true;
}

/*
 * A file's name as typed, without an extension of ours and without what file
 * systems do not take.
 */
function MLRAnimFileName( text )
{
   const name = String( text ).replace( /\.(webp|gif|webm)$/i, "" ).replace( /[\x00-\x1f<>:"|?*\x5c\x2f]/g, "_" ).replace( /[. ]+$/, "" ).trim();
   return (name.length > 0) ? name : "compare";
}

/*
 * A number of bytes in words.
 */
function MLRAnimBytesText( n )
{
   return (n >= 1e6) ? (n/1e6).toFixed( 1 ) + " MB" : Math.max( 1, Math.round( n/1e3 ) ) + " KB";
}

#endif   // __MLRAnimFrames_js

// ----------------------------------------------------------------------------
// EOF MLRAnimFrames.js - Released 2026-12-29
// ----------------------------------------------------------------------------
