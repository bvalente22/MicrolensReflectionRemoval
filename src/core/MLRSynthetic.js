// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRSynthetic.js - Released 2026-12-29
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
 * Seeded synthetic scenes (design section 9.1): sky and gradient, nebula,
 * field stars, a bright saturated star with its halo and two-fold streaks,
 * and the reflection artifact rendered from a reflector list with tilt,
 * band, obstruction and per-channel amplitudes. A scene returns the clean
 * image, the artifact-only layer and the composite separately, so that the
 * later milestones can score a removal (MLRMetrics.js).
 *
 *    scene = MLRSyntheticScene( spec )
 *    scene = MLRStandardScene( name, { seed, scale, mismatch } )
 *
 *    scene { name, seed, scale, width, height, channelCount, channelNames,
 *            clean[], artifact[], composite[]       one Float32Array per channel
 *            latticeArtifact[]                      the lattice part of artifact[]
 *            layers: { sky[], nebula[], fieldStars[], star[] } | null
 *            truth: { star, saturation, noiseSigma, skyLevel, tilt,
 *                     patternRadius, reflectors, components, fieldStars,
 *                     matchedSNR, latticeSNRPerPixel },
 *            spec }
 *
 * latticeArtifact[] (added in M6) is the share of the stored artifact that
 * the lattice orders drew: artifact x lattice/(lattice + zero orders) per
 * pixel, so composite - latticeArtifact is the clean image with the ghost
 * discs (design section 9.2, "cleanWithGhost").
 *
 * Standard scenes (MLR_SYNTHETIC_SCENE_NAMES):
 *
 *    window        Revised in M6 to R6's Sirius numbers (design revision 5):
 *                  ASI6200MC Pro OSC, SVX80T f/6.08; the ghost discs of the
 *                  two window faces (338 and 400 px, zero orders only), and
 *                  a lattice on another, effective reflector: K 5569 px,
 *                  s 0.1604 (ladder 905, 1886, 3057 px), disc radius 408 px,
 *                  orders to 4, Gaussian band 0.046 (+/- 2.3 %), third order
 *                  brightest, red only. Zero-order steps 20 %, 5 %, 8 % of
 *                  the local halo in R, G, B, disc offset (+34.3, -5.5) px.
 *                  A lattice fitted with K and the disc radius of the
 *                  338 px ghost cannot reproduce it.
 *    obstructedVanes  Added in M6, IC2220-like: mono H-alpha, 7.52 um
 *                  sampling (C5A-100M 2x2), CDK20 f/6.80; a lattice only (no
 *                  ghost) with K 6462 px (h 24.3 mm), s 0.1745, disc radius
 *                  465 px, annulus epsilon 0.42 (the train's nominal 0.39),
 *                  spider vanes at 40 and 129.5 degrees (four shadows) of
 *                  width 0.025, depth 0.6 and bright flanks +0.3 (R7's
 *                  profile, design revision 6), gradient g -0.9 on every
 *                  class, orders 1 and 2 at 0.3 % of
 *                  sky, pattern centre (-118, +42) px from the star, nebula.
 *                  M11k adds the option faintSource (the star dimmed, the
 *                  reflections brightened: MLRSyntheticObstructedVanesVariant()).
 *    evenOrders    Added in M6: the obstructedVanes train with a filled
 *                  pupil and no vanes or gradient, the first-order classes
 *                  at zero amplitude and the second-order ones present, for
 *                  the half-scale alias test.
 *    obstructed    the IC2220 train (C5A-100M binned 2x2, CDK20 f/6.80, 39 %
 *                  obstruction, H-alpha): annular discs from a filter
 *                  reflector of R0 350 px and S 843 px, amplitudes well above
 *                  the noise. M11g (design 9.1, revision 8.15) adds three
 *                  options (MLRSyntheticObstructedVariant()): nebula (a
 *                  bright structured patch over the upper third),
 *                  flatTopUnder (the star clipped under the frame's
 *                  saturation level, which clipped field stars hold) and
 *                  slowRatio (the train at f/8.5).
 *    coverGlass    R3's MN34230 class: 3.8 um pixels, H-alpha, f/7, the two
 *                  cover-glass faces at 0.60 and 1.025 mm (R0 22.6 and 38.5
 *                  px, S 55.4 and 94.6 px), maxOrder 3.
 *    null          the window scene with no artifact, a stronger nebula and
 *                  stronger streaks (section 9.2 null test).
 *    subThreshold  IC2220 reading A at IC2220's amplitude: lattice only, 0.9 %
 *                  of sky and 0.7 sigma per pixel, in nebula of similar
 *                  contrast (section 9.2 sub-threshold test).
 *    offFrame      Added in M7: the window train with the star at x = -150
 *                  px, outside the frame; its halo enters it.
 *    starless      Added in M7: the window scene without the star's own
 *                  light (halo, streaks, core); ghosts and lattice remain.
 *    twoSources    Added in M7: two saturated stars on the IC2220 train, each
 *                  with its own lattice (1 % and 0.7 % of sky) and its own
 *                  offset from one field model, t (-60, +10) px, k1 0.04.
 *    tiltedCoreless  Added in M7, R7's H-alpha frame: the RCOS-like train,
 *                  pattern centre 235 px from the star, a zero-order donut
 *                  about the pattern centre, the core replaced by a
 *                  noise-free patch of 90 px. Default scale 16.
 *    darkRing      Added in M11e (MLRSyntheticDarkRingScene(), not a spec):
 *                  one obstructed disc on flat sky with correlated noise,
 *                  its truth 0.03 radii smaller than the model, so that the
 *                  correction leaves a ring 0.3 sigma under the sky (the
 *                  background floor's scene); options ramp and colour.
 *
 * Scale. spec.scale divides every length that belongs to the reflection
 * geometry or the bright star (frame size, star position, R0, S, offsets,
 * halo radius, nebula length, edge widths). The plate map is linear in K, so
 * a scaled scene is geometrically similar: R0/S, the tilt (a0,b0), the
 * offset/R0 and the order layout are unchanged. Surface brightnesses (sky,
 * amplitudes, halo level at a given scaled radius) are unchanged. The field
 * stars are not scaled: their FWHM is a property of the seeing, and their
 * density is given per working megapixel. The noise sigma is given at full
 * scale and divided by the scale, which keeps the significance of a disc
 * (and of the whole pattern) unchanged, since both grow as the square root
 * of their pixel count; noise.perPixel = true keeps the per-pixel sigma
 * instead (the sub-threshold scene, whose definition is per pixel).
 * Full-scale window scenes are 9544 x 6361 x 3 pixels, so the standard
 * scenes default to a reduced scale (MLRSyntheticDefaultScale()).
 *
 * Saturation and the identity composite = clean + artifact. The clean image
 * is the sum of its layers plus Gaussian noise, clipped at the saturation
 * level. The artifact cannot raise a pixel above saturation, so the stored
 * artifact layer is the light it actually adds: zero where the clean image is
 * saturated, and at most saturation - clean elsewhere. Then, for every pixel,
 *
 *    composite[i] === Math.fround( clean[i] + artifact[i] )
 *
 * holds exactly, and composite[i] - clean[i] === artifact[i] wherever
 * clean[i] > 0 (Sterbenz), which is every pixel of the standard scenes.
 *
 * Mismatch mode (spec.mismatch, section 9.1), so that a solver is not only
 * tested against its own renderer:
 *
 *    rayDiscs      discs are ray-summed instead of rasterised: pupil points on
 *                  a Vogel spiral, each with its own wavelength in the band
 *                  (no discrete passband samples), are mapped through the
 *                  exact plate map and splatted bilinearly. Every ray carries
 *                  the same weight, so the surface brightness follows the
 *                  plate-map Jacobian (it falls as g^4 towards the outer
 *                  orders) with a mean of 1 over the disc; the renderer draws
 *                  unit height everywhere. Edge widths become a radial
 *                  jitter of the pupil points.
 *    pupil         non-uniform pupil P(rho) = 1 + k (1 + eps^2 - 2 rho^2),
 *                  mean 1 over the (annular) pupil; k = pupil.
 *    jitter        each lattice order's amplitude is multiplied by
 *                  max( 0, 1 + jitter g ), g ~ N(0,1), shared by the channels,
 *                  which breaks the class tie of the model.
 *
 * Determinism: the noise, nebula, field stars and jitter each draw from their
 * own MLRRandom stream derived from the seed, so switching one component off
 * does not change the others. The artifact does not depend on the seed except
 * through the jitter.
 *
 * Choices where design section 9.1 and R5 leave room (reported with M4):
 *
 * - The R5 class amplitudes are listed as (1,0) (2,0) (1,1) (2,1) (2,2) =
 *   8.1, 5.9, 3.1, 4.7, 5.7 x 1e-5; they are mapped to MLROrderClasses()
 *   order (1,0), (1,1), (2,0), (2,1), (2,2). The zero-order step in R is
 *   8.1e-5/0.05 = 1.62e-3; G and B follow from the halo fractions (5 % and
 *   8 % against 20 %), with one halo for all channels.
 * - The halo is a softened power law peak (1 + (r/rh)^2)^-p. For the window
 *   scene rh = 12 px and p = 1.3 give 8.1e-3 at 338 px (so the R step is 20 %
 *   of it) and a saturated radius of about 52 px, as R5 measured.
 * - The R disc is 3.5 % larger (350 against 338 px) with a 34 px edge; G and
 *   B edges are taken as 4 px. The outer-face disc (400 px, "weak") is given
 *   20 % of the inner step in every channel. The band is 0.10, the OSC seed
 *   of section 7.10, which also matches the 395 px first-order disc of R5.
 * - Obstructed scene: the disc offset (-40, +26) px points along the star's
 *   radial direction from the frame centre (assumed). Sub-threshold scene:
 *   the physical reading A (annular discs of R0 350 px, no zero order) at
 *   R5's amplitude; R5's own blobs are smaller and show no hole (design 4.4).
 * - Cover-glass scene: f/7 (separate discs in H-alpha), a frame cropped to
 *   1400 x 1100 px around the star, and amplitudes that R3 does not give
 *   (chosen a few percent of the local halo).
 *
 * Changes made in M6 (reported):
 *
 * - The window scene follows R6 (see above); obstructedVanes and evenOrders
 *   are new; latticeArtifact[] is returned.
 * - Nebula: each value-noise octave is turned by (o + 1) pi/5, and its grid
 *   values are hashed from the cell indices. The M4 grids were axis-aligned,
 *   a sensor-aligned periodic structure that a real nebula does not have
 *   and that a lattice fit keys on (it made dense aligned lattices beat
 *   their rotated null, and lattice classes appear in channels without a
 *   lattice). The nebula of every scene is a new realisation.
 * - Reflector lattices may carry epsilon, vanes (width, depth, flank),
 *   gradient (one, or one per class), bandShape and phi; the ray-summed
 *   discs of mismatch mode follow the vanes and the gradient.
 * - Ray-summed discs whose box misses the frame are skipped (speed).
 *
 * Changes made in M7 (reported):
 *
 * - spec.companions: more sources, each { x, y, halo, streaks, colour, core,
 *   tilt: { a0, b0 }, amplitudeScale }, drawn with the same reflectors and
 *   a gain on their amplitudes; field stars avoid their cores too; the truth
 *   lists them (truth.companions, with their pattern centres).
 * - star.core { radius, value }: a replaced core, a noise-free patch that
 *   replaces the clean light and the artifact within radius.
 * - A halo level of 0 is a starless scene (MLRSyntheticRenderStar() draws
 *   nothing); truth.star gains visible and core.
 * - MLRSyntheticRenderStar() can add into its layers, and
 *   MLRSyntheticRenderArtifact() takes an amplitude gain (1 by default:
 *   every earlier scene is bit-identical).
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRSynthetic_js
#define __MLRSynthetic_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"
#include "MLRRenderer.js"

#define MLR_SYN_SATURATION          1
#define MLR_SYN_MOFFAT_BETA         3
#define MLR_SYN_STAMP_FWHM          6        // field-star stamp radius, in FWHM
#define MLR_SYN_CORE_MARGIN         3        // rCore = farthest saturated pixel + 3 px (section 7.3)
#define MLR_SYN_STAR_EXCLUSION      2        // field stars avoid 2 saturated radii
#define MLR_SYN_PLACEMENT_TRIES     64
#define MLR_SYN_RAYS_PER_PIXEL      6
#define MLR_SYN_MIN_RAYS            256
#define MLR_SYN_TILT_RAYS_PER_PIXEL 24       // M9b: the ray-traced tilted reflector
#define MLR_SYN_PUPIL_TABLE_SIZE    33
#define MLR_SYN_GOLDEN_ANGLE        2.399963229728653    // pi (3 - sqrt( 5 )), Vogel spiral
#define MLR_SYN_SQRT2_FRACTION      0.41421356237309515  // sqrt( 2 ) - 1, band sequence
#define MLR_SYN_PLASTIC_FRACTION    0.7548776662466927   // 1/rho (plastic number), edge sequence
#define MLR_SYN_STREAM_NOISE        1
#define MLR_SYN_STREAM_NEBULA       2
#define MLR_SYN_STREAM_STARS        3
#define MLR_SYN_STREAM_JITTER       4
#define MLR_SYN_STREAM_HOT          9        // M9b: the hot pixels of the singleSub scenes
#define MLR_SYN_STREAM_PATCH        10       // M11g: the bright nebula patch (option nebula)
#define MLR_SYN_STREAM_NOISY        11       // M11j: the noise raised away from some reflections (noisyBut)
#define MLR_SYN_NEBULA_ANGLE        0.6283185307179586   // rad, pi/5: octave o is turned (o + 1) pi/5

var MLR_SYNTHETIC_SCENE_NAMES = [ "window", "obstructed", "coverGlass", "null", "subThreshold", "obstructedVanes",
                                  "evenOrders", "offFrame", "starless", "twoSources", "tiltedCoreless",
                                  "windowGhost", "ghostDonut", "haloShoulder", "ghostNoLattice",
                                  "twoSurfaces", "twoSurfacesLattice", "twoSurfacesTilted", "haloCurved",
                                  "starlessMaster", "starlessMasterStar", "tiltWide", "singleSub", "singleSubCalibrated",
                                  "haloCurvedBlob", "shiftedSub", "faintSub",
                                  "edgeTails", "windowObliquity", "obstructedVanesObliquity", "tiltedReflector",
                                  "tiltedReflectorChiefRay", "tiltedReflectorOneSided",
                                  "kappaBarrel", "kappaBarrelTwoRadii", "kappaBarrelZero", "kappaBarrelBroadband",
                                  "kappaBarrelFive", "kappaBarrelFiveZero", "secondLatticeNear",
                                  "secondLatticeNearStrong",
                                  "stackedTilt", "flippedPierSides", "flippedPierSidesMirror", "flippedPierSidesShares",
                                  "flippedPierSidesStarless", "reseatShift", "reseatShiftThree", "reseatShiftNear",
                                  "masterTriple", "fresnelVanes", "fresnelCentred" ];

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

/*
 * An independent generator for one component of a scene: the seed and the
 * stream number are mixed into one 32-bit MLRRandom seed.
 */
function MLRSyntheticRandom( seed, stream )
{
   return new MLRRandom( (Math.imul( seed >>> 0, 0x9E3779B1 ) ^ Math.imul( stream, 0x85EBCA77 )) >>> 0 );
}

/*
 * A Float64Array of count values from a number (repeated), an array-like of
 * count values, or undefined/null (zeros).
 */
function MLRSyntheticPerChannel( value, count, name )
{
   const out = new Float64Array( count );
   if ( value === undefined || value === null )
      return out;
   if ( typeof value === "number" )
      return out.fill( value );
   if ( value.length !== count )
      throw new Error( "MLRSynthetic: " + name + " needs " + count + " channel values, got " + value.length );
   for ( let c = 0; c < count; ++c )
      out[c] = value[c];
   return out;
}

/*
 * Fractional part.
 */
function MLRSyntheticFrac( x )
{
   return x - Math.floor( x );
}

/*
 * Angle a - b wrapped to (-pi, pi].
 */
function MLRSyntheticAngleDiff( a, b )
{
   let d = (a - b)%(2*Math.PI);
   if ( d > Math.PI )
      d -= 2*Math.PI;
   else if ( d <= -Math.PI )
      d += 2*Math.PI;
   return d;
}

/*
 * Per-class lattice amplitudes for every channel: classAmplitudes (one per
 * order class, MLROrderClasses() order) times channelFactors[c].
 */
function MLRSyntheticLatticeAmplitudes( classAmplitudes, channelFactors )
{
   const out = [];
   for ( let c = 0; c < channelFactors.length; ++c )
   {
      const a = new Float64Array( classAmplitudes.length );
      for ( let k = 0; k < classAmplitudes.length; ++k )
         a[k] = classAmplitudes[k]*channelFactors[c];
      out.push( a );
   }
   return out;
}

// ----------------------------------------------------------------------------
// Bright star
// ----------------------------------------------------------------------------

/*
 * Peak of the halo peak (1 + (r/radius)^2)^-power that has the value level
 * at radius at.
 */
function MLRSyntheticHaloPeak( level, at, radius, power )
{
   const t = at/radius;
   return level*Math.pow( 1 + t*t, power );
}

/*
 * Value of the halo { peak, radius, power } at radius r.
 */
function MLRSyntheticHaloValue( halo, r )
{
   const t = r/halo.radius;
   return halo.peak*Math.pow( 1 + t*t, -halo.power );
}

/*
 * Radius at which the halo falls to the saturation level (0 when its peak is
 * below it).
 */
function MLRSyntheticHaloSaturationRadius( halo, saturation )
{
   const q = Math.pow( halo.peak/saturation, 1/halo.power ) - 1;
   return (q > 0) ? halo.radius*Math.sqrt( q ) : 0;
}

/*
 * Streak modulation at angle theta (radians): 1 + Sum a exp( -d^2/(2 w^2) ),
 * d the wrapped angle to each streak.
 */
function MLRSyntheticStreakFactor( streaks, theta )
{
   let m = 1;
   for ( let k = 0; k < streaks.length; ++k )
   {
      const d = MLRSyntheticAngleDiff( theta, streaks[k].angle )/streaks[k].width;
      m += streaks[k].amplitude*Math.exp( -0.5*d*d );
   }
   return m;
}

/*
 * Renders the bright star (halo times streak modulation, per-channel colour)
 * into the per-channel layers.
 */
function MLRSyntheticRenderStar( layers, width, height, star, add )
{
   const halo = star.halo;
   const nc = layers.length;
   if ( !(halo.peak > 0) )
   {
      // a starless scene (M7): the star's own light is absent
      if ( !add )
         for ( let c = 0; c < nc; ++c )
            layers[c].fill( 0 );
      return;
   }
   const invR2 = 1/(halo.radius*halo.radius);
   const streaks = star.streaks;
   // M9: a shoulder (a smooth knee of the halo, haloShoulder scene)
   const shoulder = (halo.shoulder !== undefined && halo.shoulder !== null) ? halo.shoulder : null;
   const shoulderK = (shoulder !== null) ? 2/Math.log( shoulder.width ) : 0;
   // M9b: a bend of the log slope (haloCurved): exp( -k ( L - Lb )^2/2 ),
   // L = ln( r/r0 ), beyond Lb = ln( inner/r0 ); the log slope falls by k
   // per unit of ln r there
   const bend = (halo.bend !== undefined && halo.bend !== null) ? halo.bend : null;
   const bendLb = (bend !== null) ? Math.log( bend.inner/bend.r0 ) : 0;
   for ( let y = 0; y < height; ++y )
   {
      const dy = y - star.y;
      const row = y*width;
      for ( let x = 0; x < width; ++x )
      {
         const dx = x - star.x;
         let v = halo.peak*Math.pow( 1 + (dx*dx + dy*dy)*invR2, -halo.power );
         if ( streaks.length > 0 )
            v *= MLRSyntheticStreakFactor( streaks, Math.atan2( dy, dx ) );
         if ( shoulder !== null )
         {
            const r = Math.max( Math.sqrt( dx*dx + dy*dy ), 1e-9 );
            v *= 1 + shoulder.amount*0.5*(1 - Math.tanh( shoulderK*Math.log( r/shoulder.r0 ) ));
         }
         if ( bend !== null )
         {
            const L = Math.log( Math.max( Math.sqrt( dx*dx + dy*dy ), 1e-9 )/bend.r0 ) - bendLb;
            if ( L > 0 )
               v *= Math.exp( -0.5*bend.k*L*L );
         }
         for ( let c = 0; c < nc; ++c )
            if ( add )
               layers[c][row + x] += v*star.colour[c];
            else
               layers[c][row + x] = v*star.colour[c];
      }
   }
   // M9b: edgeless discs of smooth light, exp( -r^2/(2 (R/2)^2) )
   for ( const b of (star.blobs || []) )
   {
      const cx = star.x + b.dx;
      const cy = star.y + b.dy;
      const s2 = 2*(b.radius/2)*(b.radius/2);
      const R1 = 2.5*b.radius;
      for ( let y = Math.max( 0, Math.floor( cy - R1 ) ); y <= Math.min( height - 1, Math.ceil( cy + R1 ) ); ++y )
         for ( let x = Math.max( 0, Math.floor( cx - R1 ) ); x <= Math.min( width - 1, Math.ceil( cx + R1 ) ); ++x )
         {
            const e = Math.exp( -((x - cx)*(x - cx) + (y - cy)*(y - cy))/s2 );
            for ( let c = 0; c < nc; ++c )
               layers[c][y*width + x] += b.amplitude[c]*e;
         }
   }
   // M9: narrow rings about an offset centre (the Sirius 259 and 470 px
   // rings of the windowGhost scene): part of the light that stays
   for ( const ring of (star.rings || []) )
   {
      const cx = star.x + ring.dx;
      const cy = star.y + ring.dy;
      const h = ring.width/2;
      const R1 = ring.R + h + 1;
      for ( let y = Math.max( 0, Math.floor( cy - R1 ) ); y <= Math.min( height - 1, Math.ceil( cy + R1 ) ); ++y )
         for ( let x = Math.max( 0, Math.floor( cx - R1 ) ); x <= Math.min( width - 1, Math.ceil( cx + R1 ) ); ++x )
         {
            const d = Math.abs( Math.hypot( x - cx, y - cy ) - ring.R );
            if ( d >= h )
               continue;
            const t = 1 - d/h;
            for ( let c = 0; c < nc; ++c )
               layers[c][y*width + x] += ring.amplitude[c]*t;
         }
   }
}

/*
 * A replaced star core (M7, R7): every pixel within core.radius of the star
 * is set to core.value x colour[c], noise-free, in the clean image, and the
 * artifact there is removed (the patch replaces everything under it).
 * Returns the number of pixels replaced.
 */
function MLRSyntheticReplaceCore( clean, artifacts, width, height, star, core )
{
   if ( core === null || core === undefined || !(core.radius > 0) )
      return 0;
   const r = core.radius;
   let count = 0;
   for ( let y = Math.max( 0, Math.ceil( star.y - r ) ); y <= Math.min( height - 1, Math.floor( star.y + r ) ); ++y )
      for ( let x = Math.max( 0, Math.ceil( star.x - r ) ); x <= Math.min( width - 1, Math.floor( star.x + r ) ); ++x )
      {
         if ( (x - star.x)*(x - star.x) + (y - star.y)*(y - star.y) > r*r )
            continue;
         const k = y*width + x;
         for ( let c = 0; c < clean.length; ++c )
         {
            clean[c][k] = core.value*star.colour[c];
            for ( const a of artifacts )
               a[c][k] = 0;
         }
         ++count;
      }
   return count;
}

// ----------------------------------------------------------------------------
// Sky and nebula
// ----------------------------------------------------------------------------

/*
 * Sky level (1 + gx u + gy v + curvature (u^2 + v^2)) about the frame
 * centre, u and v in units of the larger frame dimension.
 */
function MLRSyntheticRenderSky( layer, width, height, level, sky )
{
   const xc = (width - 1)/2;
   const yc = (height - 1)/2;
   const d = Math.max( width, height );
   const gx = sky.gradient[0];
   const gy = sky.gradient[1];
   const k = sky.curvature;
   for ( let y = 0; y < height; ++y )
   {
      const v = (y - yc)/d;
      const row = y*width;
      for ( let x = 0; x < width; ++x )
      {
         const u = (x - xc)/d;
         layer[row + x] = level*(1 + gx*u + gy*v + k*(u*u + v*v));
      }
   }
}

/*
 * A uniform value in [-1, 1) for grid cell (i, j) of a stream base: a
 * 32-bit integer hash (multiply-xorshift) of the three.
 */
function MLRSyntheticCellValue( base, i, j )
{
   let h = (base ^ Math.imul( i + 0x9E37, 0x85EBCA6B ) ^ Math.imul( j + 0x7F4A, 0xC2B2AE35 )) >>> 0;
   h ^= h >>> 16;
   h = Math.imul( h, 0x7FEB352D );
   h ^= h >>> 15;
   h = Math.imul( h, 0x846CA68B );
   h ^= h >>> 16;
   return 2*(h >>> 0)*MLR_UINT32_TO_UNIT - 1;
}

/*
 * Smooth random structure: octaves of value noise (uniform values on a grid
 * of spacing length/2^o, interpolated with smoothstep weights, so C1),
 * weighted persistence^o, standardised to zero mean and unit deviation, then
 * z = field - threshold mapped to z^2/(1 + z) for z > 0 and 0 otherwise.
 * threshold is in standard deviations (0 covers about half the frame).
 * Returns a Float32Array of unit scale; the channels multiply it by their
 * amplitudes.
 */
function MLRSyntheticNebulaField( width, height, nebula, rng )
{
   const n = width*height;
   const field = new Float64Array( n );
   let weight = 1;
   let length = nebula.length;
   for ( let o = 0; o < nebula.octaves; ++o )
   {
      // Each octave's grid is turned by its own angle (changed in M6): an
      // axis-aligned value-noise grid is a sensor-aligned periodic structure,
      // which a real nebula is not and which a lattice fit keys on.
      const theta = MLR_SYN_NEBULA_ANGLE*(o + 1);
      const ct = Math.cos( theta );
      const st = Math.sin( theta );
      let uMin = Infinity;
      let uMax = -Infinity;
      let vMin = Infinity;
      let vMax = -Infinity;
      for ( const [ cx, cy ] of [ [ 0, 0 ], [ width, 0 ], [ 0, height ], [ width, height ] ] )
      {
         uMin = Math.min( uMin, cx*ct + cy*st );
         uMax = Math.max( uMax, cx*ct + cy*st );
         vMin = Math.min( vMin, -cx*st + cy*ct );
         vMax = Math.max( vMax, -cx*st + cy*ct );
      }
      const gw = Math.ceil( (uMax - uMin)/length ) + 2;
      const gh = Math.ceil( (vMax - vMin)/length ) + 2;
      // grid values hashed from the cell indices (not drawn in sequence),
      // so the same cell gets the same value whatever the grid size: the
      // rotated grid of a scaled scene may round to one more cell
      const base = rng.nextUint32();
      const grid = new Float64Array( gw*gh );
      for ( let j = 0; j < gh; ++j )
         for ( let i = 0; i < gw; ++i )
            grid[j*gw + i] = MLRSyntheticCellValue( base, i, j );
      for ( let y = 0; y < height; ++y )
      {
         const row = y*width;
         for ( let x = 0; x < width; ++x )
         {
            const gy = (-x*st + y*ct - vMin)/length;
            const j = Math.floor( gy );
            let fy = gy - j;
            fy = fy*fy*(3 - 2*fy);
            const gx = (x*ct + y*st - uMin)/length;
            const i = Math.floor( gx );
            let fx = gx - i;
            fx = fx*fx*(3 - 2*fx);
            const k = j*gw + i;
            const top = grid[k] + fx*(grid[k + 1] - grid[k]);
            const bottom = grid[k + gw] + fx*(grid[k + gw + 1] - grid[k + gw]);
            field[row + x] += weight*(top + fy*(bottom - top));
         }
      }
      weight *= nebula.persistence;
      length /= 2;
   }
   let mean = 0;
   for ( let k = 0; k < n; ++k )
      mean += field[k];
   mean /= n;
   let ss = 0;
   for ( let k = 0; k < n; ++k )
      ss += (field[k] - mean)*(field[k] - mean);
   const sd = Math.sqrt( ss/n ) || 1;
   const out = new Float32Array( n );
   for ( let k = 0; k < n; ++k )
   {
      const z = (field[k] - mean)/sd - nebula.threshold;
      out[k] = (z > 0) ? z*z/(1 + z) : 0;
   }
   return out;
}

// ----------------------------------------------------------------------------
// Field stars
// ----------------------------------------------------------------------------

/*
 * Draws the field stars: density per working megapixel uniformly over the
 * frame, plus patternCount stars uniformly over the pattern annulus
 * [rMin, rMax] about the bright star. Peaks follow a power law of slope
 * (N(>p) ~ p^-slope) between peakMin and peakMax; OSC colours are
 * (1 + t spread, 1, 1 - t spread), t uniform in [-1, 1]. Stars closer than
 * rExclude to the bright star are dropped (their draws are still made).
 * Returns [ { x, y, fwhm, beta, peak: Float64Array, flux: null } ].
 */
function MLRSyntheticDrawFieldStars( fs, width, height, nc, star, rExclude, rMin, rMax, rng )
{
   const list = [];
   const ratio = Math.pow( fs.peakMin/fs.peakMax, fs.slope );
   function Peak()
   {
      return fs.peakMin*Math.pow( 1 - rng.uniform()*(1 - ratio), -1/fs.slope );
   }
   function Colour( p )
   {
      const t = rng.uniform( -1, 1 );
      const out = new Float64Array( nc );
      for ( let c = 0; c < nc; ++c )
         out[c] = p;
      if ( nc === 3 )
      {
         out[0] = p*(1 + fs.colourSpread*t);
         out[2] = p*(1 - fs.colourSpread*t);
      }
      return out;
   }
   const count = Math.round( fs.density*width*height/1e6 );
   for ( let k = 0; k < count; ++k )
   {
      const x = rng.uniform( 0, width - 1 );
      const y = rng.uniform( 0, height - 1 );
      const peak = Colour( Peak() );
      if ( Math.hypot( x - star.x, y - star.y ) >= rExclude )
         list.push( { x, y, fwhm: fs.fwhm, beta: fs.beta, peak, flux: null } );
   }
   const margin = MLR_SYN_STAMP_FWHM*fs.fwhm;
   if ( rMax > rMin )
      for ( let k = 0; k < fs.patternCount; ++k )
         for ( let t = 0; t < MLR_SYN_PLACEMENT_TRIES; ++t )
         {
            const r = Math.sqrt( rMin*rMin + rng.uniform()*(rMax*rMax - rMin*rMin) );
            const a = rng.uniform( 0, 2*Math.PI );
            const x = star.x + r*Math.cos( a );
            const y = star.y + r*Math.sin( a );
            if ( x >= margin && x <= width - 1 - margin && y >= margin && y <= height - 1 - margin )
            {
               list.push( { x, y, fwhm: fs.fwhm, beta: fs.beta, peak: Colour( Peak() ), flux: null } );
               break;
            }
         }
   return list;
}

/*
 * Adds Moffat stars I(r) = peak (1 + r^2/alpha^2)^-beta, point-sampled at
 * pixel centres over a stamp of MLR_SYN_STAMP_FWHM FWHM, into the layers.
 * Sets each star's flux[c] to the sum of what it added.
 */
function MLRSyntheticRenderFieldStars( layers, width, height, list )
{
   const nc = layers.length;
   for ( let s = 0; s < list.length; ++s )
   {
      const st = list[s];
      const alpha = st.fwhm/(2*Math.sqrt( Math.pow( 2, 1/st.beta ) - 1 ));
      const invA2 = 1/(alpha*alpha);
      const rs = MLR_SYN_STAMP_FWHM*st.fwhm;
      const x0 = Math.max( 0, Math.ceil( st.x - rs ) );
      const x1 = Math.min( width - 1, Math.floor( st.x + rs ) );
      const y0 = Math.max( 0, Math.ceil( st.y - rs ) );
      const y1 = Math.min( height - 1, Math.floor( st.y + rs ) );
      const flux = new Float64Array( nc );
      for ( let y = y0; y <= y1; ++y )
         for ( let x = x0; x <= x1; ++x )
         {
            const r2 = (x - st.x)*(x - st.x) + (y - st.y)*(y - st.y);
            if ( r2 > rs*rs )
               continue;
            const p = Math.pow( 1 + r2*invA2, -st.beta );
            for ( let c = 0; c < nc; ++c )
            {
               const v = st.peak[c]*p;
               layers[c][y*width + x] += v;
               flux[c] += v;
            }
         }
      st.flux = flux;
   }
}

// ----------------------------------------------------------------------------
// Artifact: ray-summed discs (mismatch mode)
// ----------------------------------------------------------------------------

/*
 * Pupil profile table for the renderer: P(rho) = 1 + k (1 + eps^2 - 2 rho^2)
 * at MLR_SYN_PUPIL_TABLE_SIZE radii, or null for k = 0.
 */
function MLRSyntheticPupilTable( k, epsilon )
{
   if ( !k )
      return null;
   const t = new Float64Array( MLR_SYN_PUPIL_TABLE_SIZE );
   for ( let i = 0; i < t.length; ++i )
   {
      const rho = i/(t.length - 1);
      t[i] = 1 + k*(1 + epsilon*epsilon - 2*rho*rho);
   }
   return t;
}

/*
 * The exact landing point (px, relative to the star) of a ray that leaves
 * the sensor upwards with direction cosines (a, b), reflects once off a plane
 * reflector at height h = K/2 px above the star that is tilted by
 * rayTilt.tauRad towards rayTilt.azimuthDeg (its normal (sin tau cos az,
 * sin tau sin az, cos tau)), and comes back to the sensor (M9b: the
 * tiltedReflector scene of design 9.1, R11). With tau 0 it is the plate map
 * K (a, b)/sqrt( 1 - a^2 - b^2 ). Returns { x, y }.
 */
function MLRSyntheticTiltedLanding( K, rayTilt, a, b )
{
   const t = rayTilt.tauRad;
   const az = rayTilt.azimuthDeg*Math.PI/180;
   const nx = Math.sin( t )*Math.cos( az );
   const ny = Math.sin( t )*Math.sin( az );
   const nz = Math.cos( t );
   const g = Math.sqrt( Math.max( 0, 1 - a*a - b*b ) );
   const h = K/2;
   const un = a*nx + b*ny + g*nz;
   const lam = h*nz/un;
   const px = lam*a;
   const py = lam*b;
   const pz = lam*g;
   const vx = a - 2*un*nx;
   const vy = b - 2*un*ny;
   const vz = g - 2*un*nz;
   const mu = -pz/vz;
   return { x: px + mu*vx, y: py + mu*vy };
}

/*
 * Adds weight x the ray-summed disc of order (m,n) of a geometry into out (a
 * tile image), for a star { x, y, a0, b0 }. See the file header (mismatch
 * mode). options: raysPerPixel, edgeWidth (full-resolution pixels; a radial
 * jitter of the pupil points), pupil (k of the pupil profile). Returns the
 * number of rays.
 */
function MLRSyntheticRayOrderInto( out, tile, star, geometry, m, n, weight, options )
{
   const raysPerPixel = MLROption( options, "raysPerPixel", MLR_SYN_RAYS_PER_PIXEL );
   const edgeWidth = MLROption( options, "edgeWidth", 0 );
   const pupil = MLROption( options, "pupil", 0 );
   const isZero = m === 0 && n === 0;
   // M9b: an exactly ray-traced tilted reflector (scene tiltedReflector)
   const rayTilt = (geometry.rayTilt !== undefined && geometry.rayTilt !== null) ? geometry.rayTilt : null;
   const NA = isZero ? geometry.NA : ((geometry.latticeNA > 0) ? geometry.latticeNA : geometry.NA);
   const epsilon = geometry.epsilon;
   const band = isZero ? 0 : geometry.band;
   const s = isZero ? 0 : geometry.s;
   const K = geometry.K;
   const a0 = star.a0 || 0;
   const b0 = star.b0 || 0;
   const unit = MLROrderDirection( m, n, 1, 0, 0, geometry.phi );   // rotated (m,n)
   // pupil terms of the lattice orders (M6): vane shadows drop rays, the
   // gradient weights them; the passband stays uniform (a mismatch against
   // the Gaussian band of the model)
   const vanes = (!isZero && geometry.vanes !== undefined && geometry.vanes !== null) ? geometry.vanes : null;
   const vaneNormals = [];
   if ( vanes !== null )
      for ( const deg of vanes.anglesDeg )
         vaneNormals.push( [ -Math.sin( deg*Math.PI/180 ), Math.cos( deg*Math.PI/180 ) ] );
   const gradient = isZero ? 0 : MLRClassGradient( geometry, { i: Math.max( Math.abs( m ), Math.abs( n ) ),
                                                                j: Math.min( Math.abs( m ), Math.abs( n ) ) } );
   const unitLength = Math.hypot( unit.a, unit.b );
   const ex = (unitLength > 0) ? unit.a/unitLength : 0;
   const ey = (unitLength > 0) ? unit.b/unitLength : 0;
   const ca = a0 + s*unit.a;
   const cb = b0 + s*unit.b;
   const g2c = 1 - ca*ca - cb*cb;
   if ( !(g2c > 0) )
      return 0;
   // a disc (with its band and jitter margin) that misses the tile adds
   // nothing: skip its rays (M6, for the orders to 4 of the revised window)
   {
      const margin = 1 + band + 2*(edgeWidth > 0 ? edgeWidth : 0)/Math.max( 1, K*NA );
      const box = MLRDiscBoundingBox( K, Math.min( 0.999, NA*margin + s*band ), ca, cb );
      if ( box !== null )
      {
         const half = (tile.scale - 1)/2;
         const x0 = tile.x0*tile.scale + half - star.x;
         const y0 = tile.y0*tile.scale + half - star.y;
         const x1 = x0 + (tile.width - 1)*tile.scale;
         const y1 = y0 + (tile.height - 1)*tile.scale;
         const pad = 2*tile.scale + ((rayTilt !== null) ? 3*K*Math.abs( rayTilt.tauRad ) : 0);
         if ( box.maxX < x0 - pad || box.minX > x1 + pad || box.maxY < y0 - pad || box.minY > y1 + pad )
            return 0;
      }
   }
   const e2 = epsilon*epsilon;
   const pupilArea = Math.PI*NA*NA*(1 - e2);
   const area = pupilArea*K*K/(g2c*g2c);
   const count = Math.max( MLR_SYN_MIN_RAYS, Math.ceil( area*raysPerPixel ) );
   const radiusPx = K*NA/g2c;
   const spread = (radiusPx > 0) ? edgeWidth/radiusPx : 0;

   // pass 1: the pixel area of the disc, Sum (pupil area per ray) K^2/g^4
   let sum4 = 0;
   for ( let pass = 0; pass < 2; ++pass )
   {
      const q = (pass === 1) ? weight*pupilArea*K*K*sum4/(count*count)/(tile.scale*tile.scale) : 0;
      const half = (tile.scale - 1)/2;
      for ( let k = 0; k < count; ++k )
      {
         const rho = Math.sqrt( e2 + (1 - e2)*(k + 0.5)/count );
         const theta = k*MLR_SYN_GOLDEN_ANGLE;
         const radial = rho*(1 + spread*(MLRSyntheticFrac( (k + 0.5)*MLR_SYN_PLASTIC_FRACTION ) - 0.5));
         const f = 1 + band*(MLRSyntheticFrac( (k + 0.5)*MLR_SYN_SQRT2_FRACTION ) - 0.5);
         const a = a0 + s*f*unit.a + NA*radial*Math.cos( theta );
         const b = b0 + s*f*unit.b + NA*radial*Math.sin( theta );
         const g2 = 1 - a*a - b*b;
         if ( !(g2 > 0) )
            continue;
         if ( pass === 0 )
         {
            sum4 += 1/(g2*g2);
            continue;
         }
         let lx;
         let ly;
         if ( rayTilt !== null )
         {
            const p = MLRSyntheticTiltedLanding( K, rayTilt, a, b );
            lx = p.x;
            ly = p.y;
         }
         else
         {
            const gInv = 1/Math.sqrt( g2 );
            lx = K*a*gInv;
            ly = K*b*gInv;
         }
         const u = (star.x + lx - half)/tile.scale - tile.x0;
         const v = (star.y + ly - half)/tile.scale - tile.y0;
         const i = Math.floor( u );
         const j = Math.floor( v );
         if ( i < -1 || j < -1 || i >= tile.width || j >= tile.height )
            continue;
         const fx = u - i;
         const fy = v - j;
         let w = q*(1 + pupil*(1 + e2 - 2*rho*rho));
         if ( vanes !== null || gradient !== 0 )
         {
            const pu = rho*Math.cos( theta );
            const pv = rho*Math.sin( theta );
            // vane profile: core darkened by depth, flanks of the same width
            // raised by flank (design revision 6)
            let factor = 1;
            for ( const nv of vaneNormals )
            {
               const d = Math.abs( pu*nv[0] + pv*nv[1] );
               if ( d < vanes.width )
                  factor *= 1 - ((vanes.depth >= 0) ? vanes.depth : 1);
               else if ( d < 2*vanes.width )
                  factor *= 1 + ((vanes.flank > 0) ? vanes.flank : 0);
            }
            if ( !(factor > 0) )
               continue;
            w *= factor;
            if ( gradient !== 0 )
               w *= Math.max( 0, 1 + gradient*(pu*ex + pv*ey) );
         }
         if ( j >= 0 )
         {
            if ( i >= 0 )
               out[j*tile.width + i] += w*(1 - fx)*(1 - fy);
            if ( i + 1 < tile.width )
               out[j*tile.width + i + 1] += w*fx*(1 - fy);
         }
         if ( j + 1 < tile.height )
         {
            if ( i >= 0 )
               out[(j + 1)*tile.width + i] += w*(1 - fx)*fy;
            if ( i + 1 < tile.width )
               out[(j + 1)*tile.width + i + 1] += w*fx*fy;
         }
      }
   }
   return count;
}

// ----------------------------------------------------------------------------
// Artifact
// ----------------------------------------------------------------------------

/*
 * A copy of a zero-order geometry whose disc radius is r0Scale times larger,
 * with the same K (so the same offset): NA = R'/sqrt( R'^2 + K^2 ).
 */
function MLRSyntheticScaledDiscGeometry( geometry, r0Scale )
{
   if ( r0Scale === 1 )
      return geometry;
   const g = Object.assign( {}, geometry );
   const R = MLRPupilRadiusOnAxis( geometry.K, geometry.NA, 1 )*r0Scale;
   g.NA = R/Math.sqrt( R*R + geometry.K*geometry.K );
   g.R0 = R;
   return g;
}

/*
 * The zero-order geometry of a reflector in channel c: the disc scaled by
 * r0Scale and, for another surface (M9b), its own hole ratio zeroEpsilon.
 */
function MLRSyntheticZeroGeometry( zero, amp, c )
{
   const zg = MLRSyntheticScaledDiscGeometry( zero, (amp !== undefined) ? amp.r0Scale[c] : 1 );
   if ( amp === undefined || amp.zeroEpsilon === null || amp.zeroEpsilon === undefined )
      return zg;
   return Object.assign( {}, zg, { epsilon: amp.zeroEpsilon } );
}

/*
 * The star a zero order is drawn about: the source with the common tilt, or
 * (M9b, zeroOffset) with the tilt that puts this reflector's zero order at
 * the given offset from the star.
 */
function MLRSyntheticZeroStar( star, zero, amp )
{
   if ( amp === undefined || amp.zeroOffset === null || amp.zeroOffset === undefined )
      return star;
   const t = MLRTiltFromOffset( amp.zeroOffset.dx, amp.zeroOffset.dy, zero.K );
   return Object.assign( {}, star, { a0: t.a, b0: t.b } );
}

/*
 * The copies a lattice is drawn as (M9b, design 7.17): [ { star, lattice,
 * weight } ], each copy drawn from the same source with its own pattern
 * centre (the reflector's pattern centre plus the copy's offset) and turned
 * by its phi; one copy of weight 1 without amp.copies.
 */
function MLRSyntheticLatticeCopies( star, lattice, amp )
{
   if ( amp === undefined || amp.copies === null || amp.copies === undefined )
      return [ { star, lattice, weight: 1 } ];
   const c = MLRPlateMap( star.a0 || 0, star.b0 || 0, lattice.K );
   return amp.copies.map( cp =>
   {
      const t = MLRTiltFromOffset( c.x + cp.dx, c.y + cp.dy, lattice.K );
      return { star: Object.assign( {}, star, { a0: t.a, b0: t.b } ),
               lattice: (cp.phi !== 0) ? Object.assign( {}, lattice, { phi: (lattice.phi || 0) + cp.phi } ) : lattice,
               weight: cp.weight };
   } );
}

/*
 * Per-order jitter factors for each reflector with a lattice:
 * factors[r][class][order], 1 without jitter.
 */
function MLRSyntheticJitterFactors( geometries, jitter, rng )
{
   const factors = [];
   for ( let r = 0; r < geometries.length; ++r )
   {
      const g = geometries[r].lattice;
      if ( g === null )
      {
         factors.push( null );
         continue;
      }
      const classes = MLROrderClasses( g.maxOrder );
      const perClass = [];
      for ( let c = 0; c < classes.length; ++c )
      {
         const f = new Float64Array( classes[c].orders.length );
         for ( let k = 0; k < f.length; ++k )
            f[k] = (jitter > 0) ? Math.max( 0, 1 + jitter*rng.gaussian() ) : 1;
         perClass.push( f );
      }
      factors.push( perClass );
   }
   return factors;
}

/*
 * Renders the artifact of every reflector into one Float32Array per channel.
 * When latticeOut is an array, it receives one more Float32Array per channel
 * with the lattice orders alone.
 */
function MLRSyntheticRenderArtifact( w, geometries, jitterFactors, star, latticeOut, amplitudeScale )
{
   const gain = (amplitudeScale > 0) ? amplitudeScale : 1;
   const tile = MLRNewTile( 0, 0, w.width, w.height, 1 );
   const mismatch = w.mismatch;
   const rays = mismatch !== null && mismatch.rayDiscs;
   const pupilK = (mismatch !== null) ? mismatch.pupil : 0;
   const raysPerPixel = (mismatch !== null) ? mismatch.raysPerPixel : MLR_SYN_RAYS_PER_PIXEL;
   const profile = rays ? null : MLRSyntheticPupilTable( pupilK, w.instrument.obstruction );
   const out = [];
   for ( let c = 0; c < w.channelCount; ++c )
   {
      const img = new Float32Array( w.width*w.height );
      const lat = new Float32Array( w.width*w.height );
      for ( let r = 0; r < w.reflectors.length; ++r )
      {
         const amp = w.amplitudes[w.reflectors[r].id];
         if ( amp === undefined )
            continue;
         const zero = geometries[r].zero;
         if ( zero !== null && amp.zero[c] !== 0 )
         {
            const zg = MLRSyntheticZeroGeometry( zero, amp, c );
            const zs = MLRSyntheticZeroStar( star, zero, amp );
            if ( rays )
               MLRSyntheticRayOrderInto( img, tile, zs, zg, 0, 0, amp.zero[c]*gain,
                                         { raysPerPixel, edgeWidth: amp.edgeWidth[c], pupil: pupilK } );
            else
            {
               // M9: the ghost's radial gradient gR of design 4.6 (rasterised
               // discs only), 1 + gR (rho - rhoM)/(1 - eps), on top of the
               // pupil table
               let zp = profile;
               if ( amp.zeroGradient !== 0 )
               {
                  const eps = zg.epsilon || 0;
                  const rm = (1 + eps)/2;
                  zp = new Float64Array( MLR_SYN_PUPIL_TABLE_SIZE );
                  for ( let k = 0; k < zp.length; ++k )
                  {
                     const rho = k/(zp.length - 1);
                     zp[k] = MLRPupilProfile( rho, profile )*(1 + amp.zeroGradient*(rho - rm)/(1 - eps));
                  }
               }
               // M11m (design 9.1, revision 8.20): a brighter band at the rim
               if ( amp.zeroRim !== undefined && amp.zeroRim !== 0 )
               {
                  const base = zp;
                  zp = new Float64Array( MLR_SYN_PUPIL_TABLE_SIZE );
                  for ( let k = 0; k < zp.length; ++k )
                  {
                     const rho = k/(zp.length - 1);
                     const u = (rho - 1)/amp.zeroRimWidth;
                     zp[k] = MLRPupilProfile( rho, base )*(1 + amp.zeroRim*Math.exp( -0.5*u*u ));
                  }
               }
               MLRRenderZeroOrder( tile, zs, zg, { out: img, weight: amp.zero[c]*gain, edgeWidth: amp.edgeWidth[c],
                                                   profile: zp, vanes: amp.zeroVanes } );
            }
         }
         const lattice = geometries[r].lattice;
         if ( lattice !== null )
         {
            const classes = MLROrderClasses( lattice.maxOrder );
            for ( let k = 0; k < classes.length && k < amp.lattice[c].length; ++k )
            {
               const A = amp.lattice[c][k];
               if ( !A )
                  continue;
               const orders = classes[k].orders;
               for ( let o = 0; o < orders.length; ++o )
               {
                  const weight = A*jitterFactors[r][k][o]*gain;
                  if ( weight === 0 )
                     continue;
                  const copies = MLRSyntheticLatticeCopies( star, lattice, amp );
                  for ( const cp of copies )
                     if ( rays || (cp.lattice.rayTilt !== undefined && cp.lattice.rayTilt !== null) )
                        MLRSyntheticRayOrderInto( lat, tile, cp.star, cp.lattice, orders[o][0], orders[o][1],
                                                  weight*cp.weight,
                                                  { raysPerPixel: rays ? raysPerPixel : MLR_SYN_TILT_RAYS_PER_PIXEL,
                                                    edgeWidth: amp.latticeEdgeWidth, pupil: pupilK } );
                     else
                        MLRRenderOrder( tile, cp.star, cp.lattice, orders[o][0], orders[o][1],
                                        Object.assign( { out: lat, weight: weight*cp.weight, edgeWidth: amp.latticeEdgeWidth, profile },
                                                       (w.vaneDepth !== null && w.vaneDepth[orders[o][0] + "," + orders[o][1]] !== undefined) ?
                                                       { vane: w.vaneDepth[orders[o][0] + "," + orders[o][1]] } : {} ) );
               }
            }
         }
      }
      // the lattice is drawn into its own layer and added, so the layer can
      // be returned; the sum is the same picture as drawing into one image
      for ( let k = 0; k < img.length; ++k )
         img[k] += lat[k];
      out.push( img );
      if ( Array.isArray( latticeOut ) )
         latticeOut.push( lat );
   }
   return out;
}

/*
 * Farthest extent of the pattern from the star, in working pixels: over
 * every rendered component, the farthest corner of the disc bounding boxes
 * (lattice orders at the red end of the band).
 */
function MLRSyntheticPatternRadius( w, geometries, star )
{
   let rMax = 0;
   function Extend( K, NA, a, b )
   {
      const box = MLRDiscBoundingBox( K, NA, a, b );
      if ( box === null )
         return;
      for ( const x of [ box.minX, box.maxX ] )
         for ( const y of [ box.minY, box.maxY ] )
            rMax = Math.max( rMax, Math.hypot( x, y ) );
   }
   for ( let r = 0; r < w.reflectors.length; ++r )
   {
      const amp = w.amplitudes[w.reflectors[r].id];
      if ( amp === undefined )
         continue;
      const zero = geometries[r].zero;
      if ( zero !== null )
         for ( let c = 0; c < w.channelCount; ++c )
            if ( amp.zero[c] !== 0 )
               Extend( zero.K, MLRSyntheticScaledDiscGeometry( zero, amp.r0Scale[c] ).NA, star.a0, star.b0 );
      const g = geometries[r].lattice;
      if ( g !== null )
      {
         const classes = MLROrderClasses( g.maxOrder );
         for ( let k = 0; k < classes.length; ++k )
         {
            let used = false;
            for ( let c = 0; c < w.channelCount; ++c )
               used = used || amp.lattice[c][k] !== 0;
            if ( !used )
               continue;
            for ( const [ m, n ] of classes[k].orders )
            {
               const d = MLROrderDirection( m, n, g.s*(1 + g.band/2), star.a0, star.b0, g.phi );
               if ( d.propagates )
                  Extend( g.K, (g.latticeNA > 0) ? g.latticeNA : g.NA, d.a, d.b );
            }
         }
      }
   }
   return rMax;
}

// ----------------------------------------------------------------------------
// Specification
// ----------------------------------------------------------------------------

/*
 * Resolves the mismatch option: null/false (none), true (all defaults) or an
 * object { rayDiscs (true), pupil (0.25), jitter (0.10), raysPerPixel (6) }.
 */
function MLRSyntheticMismatchOptions( mismatch )
{
   if ( mismatch === undefined || mismatch === null || mismatch === false )
      return null;
   const m = (mismatch === true) ? {} : mismatch;
   return {
      rayDiscs: MLROption( m, "rayDiscs", true ),
      pupil: MLROption( m, "pupil", 0.25 ),
      jitter: MLROption( m, "jitter", 0.10 ),
      raysPerPixel: MLROption( m, "raysPerPixel", MLR_SYN_RAYS_PER_PIXEL )
   };
}

/*
 * The working (scaled, per-channel, validated) form of a scene spec. Lengths
 * of the spec are full-scale pixels; see the file header for what scales.
 *
 * spec: name, seed (1), scale (1), width, height, channels ([ "L" ]),
 *       saturation (1), keepLayers (true),
 *       sky: { level[], gradient: [ gx, gy ], curvature },
 *       noise: { sigma[], perPixel (false) },
 *       nebula: null | { amplitude[], length, octaves (4), persistence (0.5),
 *                        threshold (0) },
 *       fieldStars: null | { density (per working MP), patternCount, fwhm,
 *                            beta (3), peakMin, peakMax, slope (0.7),
 *                            colourSpread (0.3) },
 *       star: { x, y, halo: { radius, power, peak | level and at },
 *               colour[] (1), streaks: [ { angle (deg), amplitude,
 *               width (deg), partner (amplitude of the 180-degree partner,
 *               default the same; 0 for none) } ] },
 *       instrument: { focalRatio, obstruction (0) },
 *       reflectors: [ MLRReflector ] (R0, S, discRadiusOverride in px),
 *       tilt: { a0, b0 } | offset: { dx, dy, reflectorId } (zero-order disc
 *       offset of that reflector, px),
 *       amplitudes: { reflectorId: { zero[], lattice: [ [ per class ] per
 *                     channel ], r0Scale[] (1), edgeWidth[] (px, 0),
 *                     latticeEdgeWidth (px, 0) } },
 *       mismatch: see MLRSyntheticMismatchOptions().
 */
function MLRSyntheticWorkingSpec( spec )
{
   const scale = (spec.scale > 0) ? spec.scale : 1;
   const names = (spec.channels !== undefined) ? spec.channels.slice() : [ "L" ];
   const nc = names.length;
   if ( !(spec.width > 0) || !(spec.height > 0) )
      throw new Error( "MLRSyntheticScene(): width and height are required" );
   const width = Math.max( 1, Math.round( spec.width/scale ) );
   const height = Math.max( 1, Math.round( spec.height/scale ) );

   const sky = spec.sky || {};
   const noise = spec.noise || {};
   const perPixel = noise.perPixel === true;
   const sigma = MLRSyntheticPerChannel( noise.sigma, nc, "noise.sigma" );
   if ( !perPixel )
      for ( let c = 0; c < nc; ++c )
         sigma[c] /= scale;

   let nebula = null;
   if ( spec.nebula !== undefined && spec.nebula !== null )
      nebula = {
         amplitude: MLRSyntheticPerChannel( spec.nebula.amplitude, nc, "nebula.amplitude" ),
         length: spec.nebula.length/scale,
         octaves: MLROption( spec.nebula, "octaves", 4 ),
         persistence: MLROption( spec.nebula, "persistence", 0.5 ),
         threshold: MLROption( spec.nebula, "threshold", 0 )
      };

   let fieldStars = null;
   if ( spec.fieldStars !== undefined && spec.fieldStars !== null )
   {
      const f = spec.fieldStars;
      fieldStars = {
         density: MLROption( f, "density", 0 ),
         patternCount: MLROption( f, "patternCount", 0 ),
         fwhm: MLROption( f, "fwhm", 3 ),
         beta: MLROption( f, "beta", MLR_SYN_MOFFAT_BETA ),
         peakMin: f.peakMin,
         peakMax: f.peakMax,
         slope: MLROption( f, "slope", 0.7 ),
         colourSpread: MLROption( f, "colourSpread", 0.3 )
      };
      if ( !(fieldStars.peakMin > 0) || !(fieldStars.peakMax > fieldStars.peakMin) )
         throw new Error( "MLRSyntheticScene(): fieldStars needs 0 < peakMin < peakMax" );
   }

   const s = spec.star;
   if ( s === undefined || s === null )
      throw new Error( "MLRSyntheticScene(): a bright star is required" );
   const star = MLRSyntheticWorkingStar( s, scale, nc );
   // companion sources (M7): more stars, each with its own tilt and a gain
   // on every reflector's amplitudes
   const companions = [];
   for ( const cs of (spec.companions || []) )
      companions.push( Object.assign( MLRSyntheticWorkingStar( cs, scale, nc ), {
         tilt: { a0: cs.tilt.a0, b0: cs.tilt.b0 },
         amplitudeScale: (cs.amplitudeScale > 0) ? cs.amplitudeScale : 1
      } ) );

   const instrument = {
      focalRatio: spec.instrument.focalRatio,
      obstruction: MLROption( spec.instrument, "obstruction", 0 )
   };
   const reflectors = [];
   for ( const r of (spec.reflectors || []) )
   {
      let lattice = null;
      if ( r.lattice !== null && r.lattice !== undefined )
      {
         lattice = Object.assign( {}, r.lattice );
         if ( lattice.S > 0 )
            lattice.S /= scale;
         if ( lattice.discRadiusOverride > 0 )
            lattice.discRadiusOverride /= scale;
         // the pupil terms of M9b: lengths in full-scale px
         if ( lattice.holeEdgeWidth > 0 )
            lattice.holeEdgeWidth /= scale;
         if ( lattice.edgeTailLength > 0 )
            lattice.edgeTailLength /= scale;
      }
      reflectors.push( MLRNewReflector( {
         id: r.id, kind: r.kind, R0: (r.R0 > 0) ? r.R0/scale : null, zeroOrder: r.zeroOrder,
         lattice, source: r.source, hMm: r.hMm
      } ) );
   }

   // the tilt, from the full-scale offset (scale-free)
   let tilt = { a0: 0, b0: 0 };
   if ( spec.tilt !== undefined && spec.tilt !== null )
      tilt = { a0: spec.tilt.a0, b0: spec.tilt.b0 };
   else if ( spec.offset !== undefined && spec.offset !== null )
   {
      let ref = null;
      for ( const r of spec.reflectors )
         if ( r.id === spec.offset.reflectorId )
            ref = r;
      if ( ref === null || !(ref.R0 > 0) )
         throw new Error( "MLRSyntheticScene(): offset.reflectorId must name a reflector with an R0" );
      const t = MLRTiltFromOffset( spec.offset.dx, spec.offset.dy, 2*instrument.focalRatio*ref.R0 );
      tilt = { a0: t.a, b0: t.b };
   }

   const amplitudes = {};
   for ( const r of reflectors )
   {
      const a = (spec.amplitudes || {})[r.id];
      if ( a === undefined )
         continue;
      const classCount = (r.lattice !== null) ? MLROrderClassCount( r.lattice.maxOrder ) : 0;
      const lattice = [];
      for ( let c = 0; c < nc; ++c )
      {
         const row = new Float64Array( classCount );
         if ( a.lattice !== undefined && a.lattice !== null )
         {
            if ( a.lattice.length !== nc )
               throw new Error( "MLRSyntheticScene(): amplitudes." + r.id + ".lattice needs one row per channel" );
            for ( let k = 0; k < classCount && k < a.lattice[c].length; ++k )
               row[k] = a.lattice[c][k];
         }
         lattice.push( row );
      }
      const edgeWidth = MLRSyntheticPerChannel( a.edgeWidth, nc, "edgeWidth" );
      for ( let c = 0; c < nc; ++c )
         edgeWidth[c] /= scale;
      amplitudes[r.id] = {
         zero: MLRSyntheticPerChannel( a.zero, nc, "amplitudes." + r.id + ".zero" ),
         // M9: the ghost's radial gradient gR (design 4.6) and vane shadows
         zeroGradient: (a.zeroGradient !== undefined) ? a.zeroGradient : 0,
         zeroVanes: (a.zeroVanes !== undefined && a.zeroVanes !== null) ? MLRCopyVanes( a.zeroVanes ) : null,
         // M11m (design 9.1, revision 8.20): a band brighter by zeroRim at
         // the rim, of width zeroRimWidth in the pupil radius (0: none)
         zeroRim: (a.zeroRim !== undefined) ? a.zeroRim : 0,
         zeroRimWidth: (a.zeroRimWidth > 0) ? a.zeroRimWidth : 0.06,
         // M9b: a zero order of another surface with its own hole ratio and
         // its own centre (an offset from the star, full-scale px, in place
         // of the common tilt)
         zeroEpsilon: (a.zeroEpsilon >= 0) ? a.zeroEpsilon : null,
         zeroOffset: (a.zeroOffset !== undefined && a.zeroOffset !== null) ?
                     { dx: a.zeroOffset.dx/scale, dy: a.zeroOffset.dy/scale } : null,
         lattice,
         r0Scale: (a.r0Scale !== undefined) ? MLRSyntheticPerChannel( a.r0Scale, nc, "r0Scale" ) :
                                              MLRSyntheticPerChannel( 1, nc, "r0Scale" ),
         edgeWidth,
         latticeEdgeWidth: MLROption( a, "latticeEdgeWidth", 0 )/scale,
         // M9b (design 7.17): the lattice as the weighted mean of copies at
         // these offsets from its pattern centre (full-scale px), each turned
         // by phiDeg; null: drawn once
         copies: (a.copies !== undefined && a.copies !== null && a.copies.length > 0) ?
                 a.copies.map( c => ( { dx: (c.dx || 0)/scale, dy: (c.dy || 0)/scale, weight: c.weight,
                                        phi: (c.phiDeg || 0)*Math.PI/180 } ) ) : null
      };
   }

   return {
      name: spec.name || "custom",
      seed: (spec.seed !== undefined) ? spec.seed : 1,
      noiseSeed: (spec.noiseSeed !== undefined && spec.noiseSeed !== null) ? spec.noiseSeed : null,
      // M11j: the pixel noise raised by factor farther than radii disc radii
      // from the middles of the listed lattice orders
      // M11j: a factor on the vane shadows of some lattice orders ("m,n"),
      // drawn as a reflection's vane value (MLRRenderOrder()'s option vane)
      vaneDepth: (spec.vaneDepth !== undefined && spec.vaneDepth !== null) ? Object.assign( {}, spec.vaneDepth ) : null,
      noisyBut: (spec.noisyBut !== undefined && spec.noisyBut !== null) ?
                { orders: spec.noisyBut.orders.map( o => [ o[0], o[1] ] ), factor: spec.noisyBut.factor,
                  radii: MLROption( spec.noisyBut, "radii", 1.2 ) } : null,
      scale,
      width,
      height,
      channelCount: nc,
      channelNames: names,
      saturation: MLROption( spec, "saturation", MLR_SYN_SATURATION ),
      keepLayers: spec.keepLayers !== false,
      sky: {
         level: MLRSyntheticPerChannel( sky.level, nc, "sky.level" ),
         gradient: (sky.gradient !== undefined) ? [ sky.gradient[0], sky.gradient[1] ] : [ 0, 0 ],
         curvature: MLROption( sky, "curvature", 0 )
      },
      noise: { sigma, perPixel },
      nebula,
      fieldStars,
      star,
      companions,
      instrument,
      reflectors,
      tilt,
      amplitudes,
      fixedFieldStars: (spec.fixedFieldStars || []).map( f => ( { dx: f.dx/scale, dy: f.dy/scale, fwhm: f.fwhm,
                                                                  peak: MLRSyntheticPerChannel( f.peak, nc, "fixedFieldStars.peak" ) } ) ),
      mismatch: MLRSyntheticMismatchOptions( spec.mismatch ),
      // M11g: the nebula patch and the flat top (full-scale lengths divided
      // by scale)
      nebulaPatch: (spec.nebulaPatch !== undefined && spec.nebulaPatch !== null) ? {
         region: spec.nebulaPatch.region.map( v => v/scale ), count: spec.nebulaPatch.count,
         sigma: [ spec.nebulaPatch.sigma[0]/scale, spec.nebulaPatch.sigma[1]/scale ], taper: spec.nebulaPatch.taper/scale,
         keepOut: spec.nebulaPatch.keepOut/scale,
         amplitude: MLRSyntheticPerChannel( spec.nebulaPatch.amplitude, nc, "nebulaPatch.amplitude" ),
         // M11h: lattice orders kept clear ([ m, n ]), clearFactor disc
         // radii about their middles; smooth: the blobs alone, no taper
         clearOrders: (spec.nebulaPatch.clearOrders || []).map( o => [ o[0], o[1] ] ),
         clearFactor: MLROption( spec.nebulaPatch, "clearFactor", 1.3 ) } : null,
      flatTop: (spec.flatTop !== undefined && spec.flatTop !== null) ? Object.assign( {}, spec.flatTop ) : null
   };
}

/*
 * The working form of a star spec { x, y, halo: { radius, power, peak | level
 * and at }, colour[], streaks[], core: { radius, value } (M7) }: lengths
 * divided by scale, streak angles in radians with their 180-degree
 * partners. A halo level of 0 is a starless scene (M7).
 */
function MLRSyntheticWorkingStar( s, scale, nc )
{
   const haloRadius = s.halo.radius/scale;
   const haloPeak = (s.halo.peak > 0) ? s.halo.peak :
                    ((s.halo.level > 0) ? MLRSyntheticHaloPeak( s.halo.level, s.halo.at/scale, haloRadius, s.halo.power ) : 0);
   const streaks = [];
   for ( const st of (s.streaks || []) )
   {
      const sw = st.width*Math.PI/180;
      streaks.push( { angle: st.angle*Math.PI/180, amplitude: st.amplitude, width: sw } );
      const partner = (st.partner !== undefined) ? st.partner : st.amplitude;
      if ( partner !== 0 )
         streaks.push( { angle: (st.angle + 180)*Math.PI/180, amplitude: partner, width: sw } );
   }
   const shoulder = (s.halo.shoulder !== undefined && s.halo.shoulder !== null) ?
                    { r0: s.halo.shoulder.r0/scale, width: s.halo.shoulder.width, amount: s.halo.shoulder.amount } : null;
   const rings = (s.rings || []).map( r => ( { R: r.R/scale, width: r.width/scale, dx: (r.dx || 0)/scale, dy: (r.dy || 0)/scale,
                                              amplitude: MLRSyntheticPerChannel( r.amplitude, nc, "rings.amplitude" ) } ) );
   // M9b: smooth discs of light without an edge (haloCurved variant)
   const blobs = (s.blobs || []).map( b => ( { dx: (b.dx || 0)/scale, dy: (b.dy || 0)/scale, radius: b.radius/scale,
                                              amplitude: MLRSyntheticPerChannel( b.amplitude, nc, "blobs.amplitude" ) } ) );
   const bend = (s.halo.bend !== undefined && s.halo.bend !== null) ?
                { r0: s.halo.bend.r0/scale, inner: s.halo.bend.inner/scale, k: s.halo.bend.k } : null;
   return {
      x: s.x/scale,
      y: s.y/scale,
      halo: { peak: haloPeak, radius: haloRadius, power: s.halo.power, shoulder, bend },
      rings,
      blobs,
      colour: (s.colour !== undefined) ? MLRSyntheticPerChannel( s.colour, nc, "star.colour" ) :
                                         MLRSyntheticPerChannel( 1, nc, "star.colour" ),
      streaks,
      core: (s.core !== undefined && s.core !== null && s.core.radius > 0) ?
            { radius: s.core.radius/scale, value: s.core.value } : null
   };
}

// ----------------------------------------------------------------------------
// Scene
// ----------------------------------------------------------------------------

/*
 * Builds a scene from a spec (MLRSyntheticWorkingSpec()). See the file
 * header for the returned object.
 */
function MLRSyntheticScene( spec )
{
   const w = MLRSyntheticWorkingSpec( spec );
   const W = w.width;
   const H = w.height;
   const n = W*H;
   const nc = w.channelCount;
   const sat = w.saturation;
   const star = { x: w.star.x, y: w.star.y, a0: w.tilt.a0, b0: w.tilt.b0 };

   // geometry and the pattern extent
   const geometries = [];
   for ( const r of w.reflectors )
      geometries.push( MLRReflectorGeometry( r, w.reflectors, w.instrument ) );
   // M10b (tests): spec.latticeInterior ({ orders: { "m,n": template } },
   // MLRInteriorValue()) draws the lattice discs with an interior pattern
   // instead of the ramp
   if ( spec.latticeInterior !== undefined && spec.latticeInterior !== null )
      for ( const g of geometries )
         if ( g.lattice !== null )
            g.lattice = Object.assign( {}, g.lattice, { interior: spec.latticeInterior } );
   const patternRadius = MLRSyntheticPatternRadius( w, geometries, star );
   const rSatHalo = MLRSyntheticHaloSaturationRadius( w.star.halo, sat );

   // clean layers
   const skyLayers = [];
   const nebulaLayers = [];
   const starLayers = [];
   const fieldLayers = [];
   for ( let c = 0; c < nc; ++c )
   {
      const sky = new Float32Array( n );
      MLRSyntheticRenderSky( sky, W, H, w.sky.level[c], w.sky );
      skyLayers.push( sky );
      starLayers.push( new Float32Array( n ) );
      fieldLayers.push( new Float32Array( n ) );
   }
   MLRSyntheticRenderStar( starLayers, W, H, w.star );
   for ( const cs of w.companions )
      MLRSyntheticRenderStar( starLayers, W, H, cs, true );
   if ( w.nebula !== null )
   {
      const field = MLRSyntheticNebulaField( W, H, w.nebula, MLRSyntheticRandom( w.seed, MLR_SYN_STREAM_NEBULA ) );
      for ( let c = 0; c < nc; ++c )
      {
         const layer = new Float32Array( n );
         const a = w.nebula.amplitude[c];
         for ( let k = 0; k < n; ++k )
            layer[k] = a*field[k];
         nebulaLayers.push( layer );
      }
   }
   else
      for ( let c = 0; c < nc; ++c )
         nebulaLayers.push( new Float32Array( n ) );
   // M11g: the bright nebula patch (option nebula of obstructed)
   let patchField = null;
   if ( w.nebulaPatch !== null )
   {
      // M11h: the lattice orders kept clear, as circles about their middles
      const clear = [];
      const gl = (geometries.length > 0) ? geometries[0].lattice : null;
      if ( w.nebulaPatch.clearOrders.length > 0 && gl !== null )
      {
         const R = MLRPupilRadiusOnAxis( gl.K, (gl.latticeNA > 0) ? gl.latticeNA : gl.NA, 1 );
         for ( const o of w.nebulaPatch.clearOrders )
         {
            const p = MLROrderPosition( o[0], o[1], gl, star.a0, star.b0 );
            if ( p !== null )
               clear.push( { x: star.x + p.x, y: star.y + p.y, r: w.nebulaPatch.clearFactor*R } );
         }
      }
      patchField = MLRSyntheticNebulaPatch( W, H, (clear.length > 0) ? Object.assign( {}, w.nebulaPatch, { clear } ) : w.nebulaPatch,
                                            star, MLRSyntheticRandom( w.seed, MLR_SYN_STREAM_PATCH ) );
      for ( let c = 0; c < nc; ++c )
      {
         const a = w.nebulaPatch.amplitude[c];
         const layer = nebulaLayers[c];
         for ( let k = 0; k < n; ++k )
            layer[k] += a*patchField[k];
      }
   }
   let fieldStars = [];
   if ( w.fieldStars !== null )
   {
      const rExclude = Math.max( MLR_SYN_STAR_EXCLUSION*rSatHalo, MLR_SYN_STAMP_FWHM*w.fieldStars.fwhm );
      fieldStars = MLRSyntheticDrawFieldStars( w.fieldStars, W, H, nc, star, rExclude, rExclude, patternRadius,
                                               MLRSyntheticRandom( w.seed, MLR_SYN_STREAM_STARS ) );
      // field stars also avoid the companions' cores (the draws are made)
      for ( const cs of w.companions )
      {
         const rc = Math.max( MLR_SYN_STAR_EXCLUSION*MLRSyntheticHaloSaturationRadius( cs.halo, sat ),
                              MLR_SYN_STAMP_FWHM*w.fieldStars.fwhm );
         fieldStars = fieldStars.filter( f => Math.hypot( f.x - cs.x, f.y - cs.y ) >= rc );
      }
      MLRSyntheticRenderFieldStars( fieldLayers, W, H, fieldStars );
   }
   // M9: field stars at fixed offsets from the source (tiltedCoreless: the
   // flux-check stars), not scaled in size (seeing)
   if ( w.fixedFieldStars.length > 0 )
   {
      const fixed = w.fixedFieldStars.map( f => ( { x: star.x + f.dx, y: star.y + f.dy, fwhm: f.fwhm, beta: MLR_SYN_MOFFAT_BETA,
                                                   peak: Float64Array.from( f.peak ), flux: null, fixed: true } ) );
      MLRSyntheticRenderFieldStars( fieldLayers, W, H, fixed );
      fieldStars = fieldStars.concat( fixed );
   }

   // clean = layers + noise, clipped at saturation
   const clean = [];
   // M9b: a copy of a scene can draw its noise alone anew (spec.noiseSeed)
   const noiseRng = MLRSyntheticRandom( (w.noiseSeed !== null) ? w.noiseSeed : w.seed, MLR_SYN_STREAM_NOISE );
   // M11g (option flatTopUnder): the star's core clipped at flatTop.level of
   // the saturation level, then a ramp of flatTop.ramp of that level across
   // the core (dark on the left) and the noise, as a stack leaves them
   const flatTop = w.flatTop;
   const clipLevel = (flatTop !== null) ? flatTop.level*sat : Infinity;
   let clipRadius = 0;
   if ( flatTop !== null )
   {
      clipRadius = Math.max( 1, MLRSyntheticHaloSaturationRadius( w.star.halo, clipLevel ) );
      for ( const b of w.star.blobs )
         if ( b.dx === 0 && b.dy === 0 && b.amplitude[0] > clipLevel )
            clipRadius = Math.max( clipRadius, 0.5*b.radius*Math.sqrt( 2*Math.log( b.amplitude[0]/clipLevel ) ) );
   }
   // M11j (option noisyBut of tiltedCoreless): the pixels whose noise is
   // raised, from a stream of their own (the scene's noise is unchanged)
   let noisy = null;
   let noisyRng = null;
   if ( w.noisyBut !== null && geometries.length > 0 && geometries[0].lattice !== null && w.noisyBut.factor > 1 )
   {
      const gl = geometries[0].lattice;
      const R = w.noisyBut.radii*MLRPupilRadiusOnAxis( gl.K, (gl.latticeNA > 0) ? gl.latticeNA : gl.NA, 1 );
      const keep = [];
      for ( const o of w.noisyBut.orders )
      {
         const p = MLROrderPosition( o[0], o[1], gl, star.a0, star.b0 );
         if ( p !== null )
            keep.push( { x: star.x + p.x, y: star.y + p.y } );
      }
      noisy = new Uint8Array( n );
      for ( let y = 0; y < H; ++y )
         for ( let x = 0; x < W; ++x )
            if ( keep.every( k => (x - k.x)*(x - k.x) + (y - k.y)*(y - k.y) > R*R ) )
               noisy[y*W + x] = 1;
      noisyRng = MLRSyntheticRandom( w.seed, MLR_SYN_STREAM_NOISY );
   }
   for ( let c = 0; c < nc; ++c )
   {
      const img = new Float32Array( n );
      const sigma = w.noise.sigma[c];
      const extra = (noisy !== null) ? sigma*Math.sqrt( w.noisyBut.factor*w.noisyBut.factor - 1 ) : 0;
      const sky = skyLayers[c];
      const neb = nebulaLayers[c];
      const st = starLayers[c];
      const fs = fieldLayers[c];
      for ( let k = 0; k < n; ++k )
      {
         let v = sky[k] + neb[k] + fs[k] + st[k];
         if ( v > clipLevel && st[k] > fs[k] )
         {
            const x = k % W;
            const u = Math.max( 0, Math.min( 1, 0.5 + (x - star.x)/(2*clipRadius) ) );
            v = clipLevel*(1 - flatTop.ramp*(1 - u));
         }
         if ( sigma > 0 )
            v += noiseRng.gaussian( 0, sigma );
         if ( extra > 0 && noisy[k] === 1 )
            v += noisyRng.gaussian( 0, extra );
         img[k] = (v < sat) ? v : sat;
      }
      clean.push( img );
   }

   // artifact and composite
   const jitterFactors = MLRSyntheticJitterFactors( geometries, (w.mismatch !== null) ? w.mismatch.jitter : 0,
                                                    MLRSyntheticRandom( w.seed, MLR_SYN_STREAM_JITTER ) );
   const latticeLayers = [];
   const artifact = MLRSyntheticRenderArtifact( w, geometries, jitterFactors, star, latticeLayers );
   for ( const cs of w.companions )
   {
      const lat2 = [];
      const a2 = MLRSyntheticRenderArtifact( w, geometries, jitterFactors,
                                             { x: cs.x, y: cs.y, a0: cs.tilt.a0, b0: cs.tilt.b0 }, lat2, cs.amplitudeScale );
      for ( let c = 0; c < nc; ++c )
         for ( let k = 0; k < n; ++k )
         {
            artifact[c][k] += a2[c][k];
            latticeLayers[c][k] += lat2[c][k];
         }
   }
   // replaced cores (M7): the patch replaces the clean light and the artifact
   MLRSyntheticReplaceCore( clean, [ artifact, latticeLayers ], W, H, w.star, w.star.core );
   for ( const cs of w.companions )
      MLRSyntheticReplaceCore( clean, [ artifact, latticeLayers ], W, H, cs, cs.core );
   const composite = [];
   const latticeArtifact = [];
   for ( let c = 0; c < nc; ++c )
   {
      const a = artifact[c];
      const lat = latticeLayers[c];
      const cl = clean[c];
      const out = new Float32Array( n );
      for ( let k = 0; k < n; ++k )
      {
         const raw = a[k];
         let v = raw;
         if ( cl[k] >= sat || !(v > 0) )
            v = 0;
         else if ( v > sat - cl[k] )
            v = sat - cl[k];
         const sum = Math.fround( cl[k] + v );
         a[k] = sum - cl[k];
         out[k] = cl[k] + a[k];
         // the lattice share of what was stored
         lat[k] = (raw > 0 && lat[k] > 0) ? a[k]*Math.min( 1, lat[k]/raw ) : 0;
      }
      composite.push( out );
      latticeArtifact.push( lat );
   }
   // M9: the ghost's own layer (the zero orders' share of the stored artifact)
   const ghostArtifact = [];
   for ( let c = 0; c < nc; ++c )
   {
      const g = new Float32Array( n );
      const a = artifact[c];
      const lat = latticeArtifact[c];
      for ( let k = 0; k < n; ++k )
         g[k] = a[k] - lat[k];
      ghostArtifact.push( g );
   }

   // truth
   function SaturatedRadius( sx, sy, halo )
   {
      let r = 0;
      const box = Math.ceil( MLRSyntheticHaloSaturationRadius( halo, sat )*2 + 3 );
      for ( let y = Math.max( 0, Math.floor( sy - box ) ); y <= Math.min( H - 1, Math.ceil( sy + box ) ); ++y )
         for ( let x = Math.max( 0, Math.floor( sx - box ) ); x <= Math.min( W - 1, Math.ceil( sx + box ) ); ++x )
            for ( let c = 0; c < nc; ++c )
               if ( clean[c][y*W + x] >= sat )
                  r = Math.max( r, Math.hypot( x - sx, y - sy ) );
      return r;
   }
   const rSaturated = SaturatedRadius( star.x, star.y, w.star.halo );
   for ( const st of fieldStars )
   {
      const k = Math.round( st.y )*W + Math.round( st.x );
      st.inPattern = false;
      for ( let c = 0; c < nc; ++c )
         if ( artifact[c][k] > 0 )
            st.inPattern = true;
   }
   const matchedSNR = new Float64Array( nc );
   const latticeSNRPerPixel = new Float64Array( nc );
   for ( let c = 0; c < nc; ++c )
   {
      let ss = 0;
      for ( let k = 0; k < n; ++k )
         ss += artifact[c][k]*artifact[c][k];
      const sigma = w.noise.sigma[c];
      matchedSNR[c] = (sigma > 0) ? Math.sqrt( ss )/sigma : Infinity;
   }

   const components = [];
   for ( let r = 0; r < w.reflectors.length; ++r )
   {
      const ref = w.reflectors[r];
      const amp = w.amplitudes[ref.id];
      const zero = geometries[r].zero;
      if ( zero !== null )
      {
         const R0 = new Float64Array( nc );
         const hole = new Float64Array( nc );
         const zs = MLRSyntheticZeroStar( star, zero, amp );
         const offset = MLROrderPosition( 0, 0, zero, zs.a0, zs.b0 );
         let zeroEpsilon = zero.epsilon;
         for ( let c = 0; c < nc; ++c )
         {
            const zg = MLRSyntheticZeroGeometry( zero, amp, c );
            zeroEpsilon = zg.epsilon;
            R0[c] = MLRPupilRadiusOnAxis( zg.K, zg.NA, 1 );
            hole[c] = (zg.epsilon > 0) ? MLRPupilRadiusOnAxis( zg.K, zg.NA, zg.epsilon ) : 0;
         }
         components.push( {
            reflectorId: ref.id, kind: ref.kind, part: "zero",
            amplitude: (amp !== undefined) ? Float64Array.from( amp.zero ) : new Float64Array( nc ),
            R0, holeRadius: hole, K: zero.K, epsilon: zeroEpsilon,
            offset: { x: offset.x, y: offset.y },
            centre: { x: star.x + offset.x, y: star.y + offset.y },
            edgeWidth: (amp !== undefined) ? Float64Array.from( amp.edgeWidth ) : new Float64Array( nc ),
            gradient: (amp !== undefined) ? amp.zeroGradient : 0
         } );
      }
      const g = geometries[r].lattice;
      if ( g !== null )
      {
         const classes = MLROrderClasses( g.maxOrder );
         const amplitudes = [];
         for ( let c = 0; c < nc; ++c )
            amplitudes.push( (amp !== undefined) ? Float64Array.from( amp.lattice[c] ) : new Float64Array( classes.length ) );
         if ( amp !== undefined )
            for ( let c = 0; c < nc; ++c )
               if ( w.noise.sigma[c] > 0 )
                  latticeSNRPerPixel[c] = Math.max( latticeSNRPerPixel[c], amp.lattice[c][0]/w.noise.sigma[c] );
         const rayTilt = (g.rayTilt !== undefined && g.rayTilt !== null) ? g.rayTilt : null;
         const centre = (rayTilt !== null) ? MLRSyntheticTiltedLanding( g.K, rayTilt, star.a0, star.b0 ) :
                        MLRPlateMap( star.a0, star.b0, g.K );
         components.push( {
            reflectorId: ref.id, kind: ref.kind, part: "lattice", rayTilt,
            obliquity: g.obliquity === true, edgeTail: g.edgeTail || 0, edgeTailLength: g.edgeTailLength || 0,
            S: g.S, s: g.s, K: g.K, band: g.band, phi: g.phi, maxOrder: g.maxOrder, epsilon: g.epsilon,
            tiedTo: ref.lattice.tiedTo,
            discRadius: MLRPupilRadiusOnAxis( g.K, (g.latticeNA > 0) ? g.latticeNA : g.NA, 1 ),
            bandShape: g.bandShape || "tophat",
            vanes: (g.vanes !== undefined) ? g.vanes : null,
            gradient: g.gradient || 0,
            patternCentre: { x: star.x + centre.x, y: star.y + centre.y },
            // M9b: the copies a stacked lattice is drawn as (design 7.17)
            copies: (amp !== undefined && amp.copies !== null) ?
                    amp.copies.map( cp => ( { x: star.x + centre.x + cp.dx, y: star.y + centre.y + cp.dy,
                                              weight: cp.weight, phi: cp.phi } ) ) : null,
            ladder: MLRLadderRadii( g.K, g.s, 4 ),
            classes: classes.map( k => k.id ),
            amplitudes,
            orderFactors: jitterFactors[r]
         } );
         // M10f: the vane lines drawn (scenes that have them only)
         if ( g.vaneLines !== undefined && g.vaneLines !== null )
            components[components.length - 1].vaneLines = g.vaneLines;
      }
   }

   // companion sources (M7): position, tilt, saturation and, per lattice
   // reflector, the pattern centre
   const companions = [];
   for ( const cs of w.companions )
   {
      const rs = SaturatedRadius( cs.x, cs.y, cs.halo );
      const centres = [];
      for ( let r = 0; r < w.reflectors.length; ++r )
         if ( geometries[r].lattice !== null )
         {
            const p = MLRPlateMap( cs.tilt.a0, cs.tilt.b0, geometries[r].lattice.K );
            centres.push( { reflectorId: w.reflectors[r].id, x: cs.x + p.x, y: cs.y + p.y } );
         }
      companions.push( { x: cs.x, y: cs.y, a0: cs.tilt.a0, b0: cs.tilt.b0, rSaturated: rs,
                         rCore: rs + MLR_SYN_CORE_MARGIN, amplitudeScale: cs.amplitudeScale,
                         core: cs.core, patternCentres: centres } );
   }

   const result = {
      name: w.name,
      seed: w.seed,
      scale: w.scale,
      width: W,
      height: H,
      channelCount: nc,
      channelNames: w.channelNames,
      clean,
      artifact,
      composite,
      latticeArtifact,
      ghostArtifact,
      layers: w.keepLayers ? { sky: skyLayers, nebula: nebulaLayers, fieldStars: fieldLayers, star: starLayers } : null,
      truth: {
         star: {
            x: star.x, y: star.y, a0: star.a0, b0: star.b0,
            rSaturated, rCore: rSaturated + MLR_SYN_CORE_MARGIN,
            halo: Object.assign( {}, w.star.halo ),
            visible: w.star.halo.peak > 0,
            core: w.star.core
         },
         companions,
         saturation: sat,
         noiseSigma: Float64Array.from( w.noise.sigma ),
         skyLevel: Float64Array.from( w.sky.level ),
         tilt: { a0: star.a0, b0: star.b0 },
         instrument: Object.assign( {}, w.instrument ),
         patternRadius,
         reflectors: w.reflectors,
         components,
         fieldStars,
         matchedSNR,
         latticeSNRPerPixel,
         mismatch: w.mismatch
      },
      spec
   };
   // M11g: the nebula patch (its field, peak 1, and its region) and the
   // flat top (its level and radius), when the scene has them
   if ( patchField !== null )
      result.truth.nebulaPatch = { field: patchField, region: w.nebulaPatch.region.slice(), taper: w.nebulaPatch.taper,
                                   amplitude: Float64Array.from( w.nebulaPatch.amplitude ) };
   if ( flatTop !== null )
      result.truth.flatTop = { level: clipLevel, radius: clipRadius, ramp: flatTop.ramp };
   // M9b: star removal, a single sub's defects, a warp (MLRSyntheticPostProcess())
   MLRSyntheticPostProcess( result, spec );
   return result;
}

/*
 * The truth component of a scene for (reflectorId, part), or null.
 */
function MLRSyntheticComponent( scene, reflectorId, part )
{
   for ( const c of scene.truth.components )
      if ( c.reflectorId === reflectorId && c.part === part )
         return c;
   return null;
}

/*
 * Flat truth values for MLRParameterErrors(): for a zero order { R0, x, y,
 * amplitude } of a channel, for a lattice { S, amplitude } with the (1,0)
 * class amplitude.
 */
function MLRSyntheticParameterTruth( scene, reflectorId, part, channel )
{
   const c = MLRSyntheticComponent( scene, reflectorId, part );
   if ( c === null )
      throw new Error( "MLRSyntheticParameterTruth(): no " + part + " component for " + reflectorId );
   const ch = channel || 0;
   if ( part === "zero" )
      return { R0: c.R0[ch], x: c.centre.x, y: c.centre.y, amplitude: c.amplitude[ch] };
   return { S: c.S, amplitude: c.amplitudes[ch][0] };
}

/*
 * Pattern support: a Uint8Array of the frame, 1 where the artifact is
 * positive (above threshold, default 0) in any channel.
 */
function MLRSyntheticPatternMask( scene, threshold )
{
   const t = (threshold > 0) ? threshold : 0;
   const mask = new Uint8Array( scene.width*scene.height );
   for ( let c = 0; c < scene.channelCount; ++c )
   {
      const a = scene.artifact[c];
      for ( let k = 0; k < mask.length; ++k )
         if ( a[k] > t )
            mask[k] = 1;
   }
   return mask;
}

// ----------------------------------------------------------------------------
// Standard scenes
// ----------------------------------------------------------------------------

/*
 * Lattice of the revised window scene (design revision 5, section 9.1): the
 * order ladder that R6 measured on Sirius (905, 1886, 3057 px) as K 5569 px
 * and s 0.1604, disc radius 408 px, orders to 4. The class amplitudes (R,
 * MLROrderClasses( 4 ) order) put the third order brightest, at about one
 * native-pixel sigma, as R6 measured under the strokes (2.6 to 8.9e-5).
 */
var MLR_SYN_WINDOW_LATTICE = {
   K: 5569,
   s: 0.1604,
   discRadius: 408,
   band: 0.046,
   maxOrder: 4,
   amplitudes: [ 5.5e-5, 4.5e-5, 6.0e-5, 5.5e-5, 7.0e-5,              // (1,0) (1,1) (2,0) (2,1) (2,2)
                 8.5e-5, 6.0e-5, 4.5e-5, 3.0e-5,                      // (3,0) (3,1) (3,2) (3,3)
                 2.5e-5, 2.0e-5, 1.5e-5, 1.0e-5, 1.0e-5 ]             // (4,0) ... (4,4)
};

/*
 * IC2220-like lattice of the obstructedVanes and evenOrders scenes (R6
 * section 7): K 6462 px at 7.52 um sampling (h 24.3 mm), s = 0.6563/3.76.
 */
var MLR_SYN_IC2220_LATTICE = {
   K: 6462,
   s: 0.6563/3.76,
   focalRatio: 6.80,
   band: 0.012,
   offset: { dx: -118, dy: 42 }
};

/*
 * Window class, modelled on R6's Sirius measurements (see the file header).
 * Revised in M6: the M4 scene had a lattice of S 868 px tied to the 338 px
 * inner face; now the ghost discs are zero orders only and the lattice is
 * its own effective reflector ("windowLattice", zeroOrder false, R0 =
 * K/(2N) only to carry K).
 */
function MLRSyntheticWindowSpec()
{
   const L = MLR_SYN_WINDOW_LATTICE;
   const N = 6.08;
   const zeroR = 8.1e-5/0.05;                                      // the M4 zero-order step in R
   const zero = [ zeroR, zeroR*5/20, zeroR*8/20 ];                 // 20 %, 5 %, 8 % of one halo
   return {
      name: "window",
      description: "Window class after R6's Sirius measurements: ASI6200MC Pro, SVX80T f/6.08, ghost discs of " +
                   "the window faces at 338 and 400 px, a red-only lattice of K 5569 px, s 0.1604 (ladder 905, " +
                   "1886, 3057 px), disc radius 408 px, orders to 4, third order brightest",
      defaultScale: 8,
      width: 9544,
      height: 6361,
      channels: [ "R", "G", "B" ],
      saturation: MLR_SYN_SATURATION,
      sky: { level: [ 4.0e-3, 4.2e-3, 3.6e-3 ], gradient: [ 0.08, -0.05 ], curvature: 0.03 },
      noise: { sigma: [ 1.0e-4, 0.8e-4, 1.1e-4 ] },
      nebula: { amplitude: [ 6e-4, 2e-4, 3e-4 ], length: 1200, octaves: 4, threshold: 0.3 },
      fieldStars: { density: 300, patternCount: 40, fwhm: 3.0, peakMin: 5e-4, peakMax: 0.3, slope: 0.7 },
      star: {
         x: 5405.2, y: 3007.6,
         halo: { radius: 12, power: 1.3, level: 8.1e-3, at: 338 },
         streaks: [ { angle: 30, amplitude: 0.35, width: 1.2 }, { angle: 117, amplitude: 0.30, width: 1.2 } ]
      },
      instrument: { focalRatio: N, obstruction: 0 },
      reflectors: [
         { id: "windowInner", kind: "windowInner", R0: 338, zeroOrder: true, source: "profile", hMm: 7.73,
           lattice: null },
         { id: "windowOuter", kind: "windowOuter", R0: 400, zeroOrder: true, source: "profile", hMm: 9.15,
           lattice: null },
         { id: "windowLattice", kind: "windowOuter", R0: L.K/(2*N), zeroOrder: false, source: "profile",
           hMm: L.K*3.76/2000,
           lattice: { S: MLRFirstOrderSpacing( L.K, L.s ), band: L.band, bandShape: "gaussian", maxOrder: L.maxOrder,
                      tiedTo: null, discRadiusOverride: L.discRadius } }
      ],
      offset: { dx: 34.3, dy: -5.5, reflectorId: "windowInner" },
      amplitudes: {
         windowInner: {
            zero,
            r0Scale: [ 350/338, 1, 1 ],
            edgeWidth: [ 34, 4, 4 ]
         },
         windowOuter: {
            zero: [ 0.2*zero[0], 0.2*zero[1], 0.2*zero[2] ],
            edgeWidth: [ 4, 4, 4 ]
         },
         windowLattice: {
            lattice: MLRSyntheticLatticeAmplitudes( L.amplitudes, [ 1, 0, 0 ] ),
            latticeEdgeWidth: 4
         }
      }
   };
}

/*
 * IC2220-like obstructed scene with vanes and a gradient (see the file
 * header). Choices (M6): the nebula is 2 % of sky (6.5 times the lattice),
 * length 800 px; class amplitudes (1,0) (1,1) (2,0) (2,1) (2,2) =
 * 1, 1.05, 1.2, 0.8, 0.8 x 0.3 % of sky, following R6's ratios loosely.
 */
function MLRSyntheticObstructedVanesSpec()
{
   const L = MLR_SYN_IC2220_LATTICE;
   const N = L.focalRatio;
   const sky = 5.1e-4;
   const a = 0.003*sky;
   return {
      name: "obstructedVanes",
      description: "IC2220-like: mono H-alpha, CDK20 f/6.80, C5A-100M 2x2 (7.52 um), lattice only, K 6462 px " +
                   "(24.3 mm), s 0.1745, disc radius 465 px, annulus epsilon 0.42, four vane shadows, gradient " +
                   "-0.9, orders 1 and 2 at 0.3 % of sky, nebula",
      defaultScale: 8,
      width: 5832,
      height: 4375,
      channels: [ "L" ],
      saturation: MLR_SYN_SATURATION,
      sky: { level: [ sky ], gradient: [ -0.06, 0.04 ], curvature: 0.02 },
      noise: { sigma: [ 6.6e-6 ] },
      nebula: { amplitude: [ 0.02*sky ], length: 800, octaves: 4, threshold: 0.3 },
      fieldStars: { density: 400, patternCount: 40, fwhm: 2.8, peakMin: 3e-5, peakMax: 0.2, slope: 0.7 },
      star: {
         x: 1571.9, y: 3060.8,
         halo: { radius: 2.5, power: 1.15, level: 2.5e-4, at: 350 },
         streaks: [ { angle: 40.0, amplitude: 0.5, width: 0.8 }, { angle: 129.5, amplitude: 0.5, width: 0.8 } ]
      },
      instrument: { focalRatio: N, obstruction: 0.39 },
      reflectors: [
         { id: "filter", kind: "filter", R0: L.K/(2*N), zeroOrder: false, source: "profile", hMm: 24.3,
           lattice: { S: MLRFirstOrderSpacing( L.K, L.s ), band: L.band, maxOrder: 2, tiedTo: null,
                      discRadiusOverride: 465, epsilon: 0.42,
                      vanes: { anglesDeg: [ 40.0, 129.5 ], width: 0.025, depth: 0.6, flank: 0.3 },
                      gradient: -0.9 } }
      ],
      tilt: MLRSyntheticTiltFromOffset( L.offset.dx, L.offset.dy, L.K ),
      amplitudes: {
         filter: {
            lattice: [ [ a, 1.05*a, 1.2*a, 0.8*a, 0.8*a ] ],
            latticeEdgeWidth: 3
         }
      }
   };
}

/*
 * M11k (design 9.1, revision 8.18): the option faintSource of the
 * obstructedVanes scene, { star, gain, focalRatio }: the star's own light
 * (its halo, with the core and the spikes it carries) multiplied by star,
 * the reflections' amplitudes by gain, and no patch: a pattern that holds
 * more light than the star it stands about (R37's scenes: the star 0.03, the
 * reflections 15). focalRatio (the train's 6.80 when absent): the train at
 * that ratio, the discs scaled with it (K unchanged), as the obstructed
 * scene's slowRatio. M11m (design 9.1, revision 8.20): zero, the amplitude
 * of a zero order drawn on the lattice's surface (none when absent; the
 * train has none), edge width 3 px.
 */
function MLRSyntheticObstructedVanesVariant( spec, options )
{
   const faint = MLROption( options, "faintSource", null );
   if ( faint === null || faint === undefined )
      return spec;
   const f = (faint.star !== undefined) ? faint.star : 1;
   spec.star.halo = Object.assign( {}, spec.star.halo, { level: spec.star.halo.level*f } );
   const g = (faint.gain !== undefined) ? faint.gain : 1;
   for ( const id of Object.keys( spec.amplitudes ) )
   {
      const A = spec.amplitudes[id];
      if ( Array.isArray( A.lattice ) )
         A.lattice = A.lattice.map( row => Array.from( row, v => v*g ) );
      if ( A.zero !== undefined )
         A.zero = Array.isArray( A.zero ) ? A.zero.map( v => v*g ) : A.zero*g;
   }
   if ( faint.focalRatio !== undefined && faint.focalRatio > 0 )
   {
      const N0 = spec.instrument.focalRatio;
      const N = faint.focalRatio;
      spec.instrument.focalRatio = N;
      spec.reflectors[0].R0 *= N0/N;
      spec.reflectors[0].lattice.discRadiusOverride *= N0/N;
   }
   if ( faint.zero > 0 )
   {
      spec.reflectors[0].zeroOrder = true;
      spec.amplitudes.filter.zero = [ faint.zero ];
      spec.amplitudes.filter.edgeWidth = [ 3 ];
   }
   spec.description += "; the star at " + f + " of its light and the reflections at " + g + " times theirs" +
                       ((faint.focalRatio > 0) ? ", f/" + faint.focalRatio : "") +
                       ((faint.zero > 0) ? ", a zero order at " + faint.zero : "");
   return spec;
}

/*
 * The half-scale alias test (see the file header): the obstructedVanes train
 * with a filled pupil, disc radius 450 px, no vanes or gradient, a weaker
 * nebula, first-order classes (1,0) and (1,1) at zero and (2,0) (2,1) (2,2)
 * = 1, 0.5, 1 x 0.5 % of sky.
 */
function MLRSyntheticEvenOrdersSpec()
{
   const spec = MLRSyntheticObstructedVanesSpec();
   const L = MLR_SYN_IC2220_LATTICE;
   const a = 0.005*spec.sky.level[0];
   spec.name = "evenOrders";
   spec.description = "Half-scale alias test: the obstructedVanes train with a filled pupil, first-order amplitude " +
                      "zero, second orders at 0.5 % of sky";
   spec.instrument = { focalRatio: L.focalRatio, obstruction: 0 };
   spec.nebula = { amplitude: [ 0.01*spec.sky.level[0] ], length: 800, octaves: 4, threshold: 0.3 };
   spec.reflectors = [
      { id: "filter", kind: "filter", R0: L.K/(2*L.focalRatio), zeroOrder: false, source: "profile", hMm: 24.3,
        lattice: { S: MLRFirstOrderSpacing( L.K, L.s ), band: L.band, maxOrder: 2, tiedTo: null,
                   discRadiusOverride: 450 } }
   ];
   spec.amplitudes = { filter: { lattice: [ [ 0, 0, a, 0.5*a, a ] ], latticeEdgeWidth: 3 } };
   return spec;
}

/*
 * Obstructed mono narrowband scene on the IC2220 train (see the file header).
 */
/*
 * M11g (design 9.1, revision 8.15): the bright nebula patch of the option
 * nebula. A seeded sum of patch.count smooth Gaussian blobs, their sigma
 * uniform in patch.sigma and their centres uniform in patch.region
 * ( [ x0, y0, x1, y1 ] ), each of weight 0.4 to 1, times a window that is
 * 1 in the region and falls smoothly to 0 over patch.taper outside it, and
 * 0 within patch.keepOut of the star (rising over patch.taper beyond it).
 * Returns a Float64Array of W x H scaled to a peak of 1.
 */
function MLRSyntheticNebulaPatch( W, H, patch, star, rng )
{
   const n = W*H;
   const field = new Float64Array( n );
   const r = patch.region;
   for ( let b = 0; b < patch.count; ++b )
   {
      const cx = rng.uniform( r[0], r[2] );
      const cy = rng.uniform( r[1], r[3] );
      const sigma = rng.uniform( patch.sigma[0], patch.sigma[1] );
      const weight = rng.uniform( 0.4, 1 );
      const reach = 3*sigma;
      const k = 1/(2*sigma*sigma);
      for ( let y = Math.max( 0, Math.floor( cy - reach ) ); y <= Math.min( H - 1, Math.ceil( cy + reach ) ); ++y )
         for ( let x = Math.max( 0, Math.floor( cx - reach ) ); x <= Math.min( W - 1, Math.ceil( cx + reach ) ); ++x )
         {
            const d2 = (x - cx)*(x - cx) + (y - cy)*(y - cy);
            field[y*W + x] += weight*Math.exp( -k*d2 );
         }
   }
   const Step = t => (t <= 0) ? 0 : ((t >= 1) ? 1 : 0.5 - 0.5*Math.cos( Math.PI*t ));
   let peak = 0;
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         const dx = Math.max( r[0] - x, 0, x - r[2] );
         const dy = Math.max( r[1] - y, 0, y - r[3] );
         const outside = Math.hypot( dx, dy );
         const taper = 1 - Step( outside/patch.taper );
         let keep = Step( (Math.hypot( x - star.x, y - star.y ) - patch.keepOut)/patch.taper );
         // M11h: circles kept clear (option nebulaUnder of obstructed)
         if ( patch.clear !== undefined )
            for ( const c of patch.clear )
               keep *= Step( (Math.hypot( x - c.x, y - c.y ) - c.r)/patch.taper );
         const q = y*W + x;
         field[q] *= taper*keep;
         if ( field[q] > peak )
            peak = field[q];
      }
   if ( peak > 0 )
      for ( let q = 0; q < n; ++q )
         field[q] /= peak;
   return field;
}

/*
 * M11g (design 9.1, revision 8.15): the three options of the obstructed
 * scene, applied to its spec (lengths in full-scale px):
 *
 *    nebula        a patch of 60 blobs of sigma 60 to 300 px over the
 *                  region x < 3600, y < 2250 (31.7 % of the frame; the
 *                  lattice's rows -1 and -2 lie in it), tapered over 250 px,
 *                  none within 350 px of the star, peak nebulaAmplitude
 *                  (4e-4: the detection as built accepts no lattice)
 *    flatTopUnder  the star's core clipped at 0.979 of the saturation level
 *                  with a 0.5 % ramp across it and the noise added after
 *                  the clip; eleven field stars on a grid (FWHM
 *                  flatTopFwhm 1.5 px, peak flatTopPeak 2) clipped at the
 *                  saturation level: they hold the frame's maximum with a
 *                  pixel each (not bright by their saturated area) and
 *                  carry a third of the star's flux, so the star has under
 *                  20 times the median candidate's flux
 *    nebulaUnder   M11h (design 9.1, revision 8.16): the patch over the
 *                  whole frame (nebulaUnderCount 160 blobs of sigma 60 to
 *                  300 px, tapered over 150 px, none within 350 px of the
 *                  star, peak nebulaUnderAmplitude), clear within
 *                  nebulaUnderClear (1.3) disc radii of the discs (1,0) and
 *                  (2,0): two discs on one side on clean sky, the others in
 *                  the patch or off the frame
 *    ghostSecond   M11h: the lattice's own zero order off and a second
 *                  surface at ghostSecondRatio (0.68) of its height, whose
 *                  centre ghost (R0 0.68 x 350 px) has 0.68 of the
 *                  lattice's K and of its offset; the pattern offset
 *                  ghostSecondOffset (-90, +30) px, 95 px from the star
 *    nebulaSmooth  M11h (for M11i): nebulaSmoothCount (12) blobs of sigma
 *                  600 to 2000 px over the whole frame, none within 350 px
 *                  of the star, peak nebulaSmoothAmplitude (M11i: 2e-4,
 *                  where the detection accepts nothing at the first attempt
 *                  and the retry's third step accepts the pattern: K -0.5 %,
 *                  the centre on the truth, ratio 10.7; at 3e-4 the step
 *                  finds it exactly at a ratio of 5.6, at 4e-4 accepts it
 *                  2.5 % short)
 *    slowRatio     the train at slowFocalRatio, f/8.5 (disc 0.0588 K: R0
 *                  350 x 6.8/8.5 px, K and S unchanged; outside the bound of
 *                  0.075 K, inside that of the second size 0.060 K; design
 *                  9.1 named f/9.5, see the design's As built (M11g)), the
 *                  lattice at slowAmplitude (1) of its amplitudes
 *    zeroRim       M11m (design 9.1, revision 8.20): the zero order drawn
 *                  brighter at its rim by this share, a band of
 *                  exp( -1/2 ((rho - 1)/zeroRimWidth)^2 ), zeroRimWidth
 *                  0.06 of the radius (0: none, as before)
 *    zeroGain      M11m: the zero order's amplitude times this (1)
 *    zeroGradient  M11m: the zero order's radial gradient gR (0): its rim
 *                  at 1 + gR/2, its hole's edge at 1 - gR/2 of its
 *                  amplitude
 */
function MLRSyntheticObstructedVariant( spec, options )
{
   // M11m: the zero order's rim, brightness and gradient
   const rim = MLROption( options, "zeroRim", 0 );
   if ( rim !== 0 )
   {
      spec.amplitudes.filter.zeroRim = rim;
      spec.amplitudes.filter.zeroRimWidth = MLROption( options, "zeroRimWidth", 0.06 );
   }
   const zeroGain = MLROption( options, "zeroGain", 1 );
   if ( zeroGain !== 1 )
      spec.amplitudes.filter.zero = spec.amplitudes.filter.zero.map( v => zeroGain*v );
   const zeroGradient = MLROption( options, "zeroGradient", 0 );
   if ( zeroGradient !== 0 )
      spec.amplitudes.filter.zeroGradient = zeroGradient;
   if ( MLROption( options, "nebula", false ) === true )
      spec.nebulaPatch = { region: [ 0, 0, 3600, 2250 ], count: 60, sigma: [ 60, 300 ], taper: 250, keepOut: 350,
                           amplitude: [ MLROption( options, "nebulaAmplitude", 4e-4 ) ] };
   if ( MLROption( options, "flatTopUnder", false ) === true )
   {
      spec.flatTop = { level: 0.979, ramp: 0.005 };
      // a broader core than the halo alone gives at this scale: a smooth
      // disc of light, clipped over about 28 px (full scale) about the star
      spec.star.blobs = [ { dx: 0, dy: 0, radius: 40, amplitude: [ MLROption( options, "flatTopCore", 2.6 ) ] } ];
      const peak = MLROption( options, "flatTopPeak", 2 );
      const fwhm = MLROption( options, "flatTopFwhm", 1.5 );
      // a grid over the frame, none within 900 px of the star, centred on
      // pixel centres at the default scale of 8
      spec.fixedFieldStars = [];
      for ( const y of [ 704, 2200, 3704 ] )
         for ( const x of [ 704, 2104, 3504, 4904 ] )
            if ( Math.hypot( x - spec.star.x, y - spec.star.y ) >= 900 )
               spec.fixedFieldStars.push( { dx: x - spec.star.x, dy: y - spec.star.y, fwhm, peak } );
   }
   // M11h (design 9.1, revision 8.16): nebulaUnder, ghostSecond,
   // nebulaSmooth (see MLRSyntheticObstructedVariant()'s comment)
   if ( MLROption( options, "nebulaUnder", false ) === true )
      spec.nebulaPatch = { region: [ 0, 0, spec.width, spec.height ], count: MLROption( options, "nebulaUnderCount", 160 ),
                           sigma: [ 60, 300 ], taper: 150, keepOut: MLROption( options, "nebulaUnderKeepOut", 350 ),
                           clearOrders: [ [ 1, 0 ], [ 2, 0 ] ],
                           clearFactor: MLROption( options, "nebulaUnderClear", 1.3 ),
                           amplitude: [ MLROption( options, "nebulaUnderAmplitude", 4e-4 ) ] };
   if ( MLROption( options, "ghostSecond", false ) === true )
   {
      // the lattice's own zero order off; a second surface at 0.68 of its
      // height (so 0.68 of its K, and 0.68 of its offset from the star)
      const f = MLROption( options, "ghostSecondRatio", 0.68 );
      spec.reflectors[0].zeroOrder = false;
      spec.reflectors.push( { id: "surface2", kind: "filter", R0: f*350, zeroOrder: true, source: "profile", hMm: f*17.9,
                              lattice: null } );
      spec.amplitudes.surface2 = { zero: [ MLROption( options, "ghostSecondAmplitude", 5e-5 ) ], edgeWidth: [ 3 ] };
      const o = MLROption( options, "ghostSecondOffset", [ -90, 30 ] );
      spec.offset = { dx: o[0], dy: o[1], reflectorId: "filter" };
   }
   if ( MLROption( options, "nebulaSmooth", false ) === true )
      spec.nebulaPatch = { region: [ 0, 0, spec.width, spec.height ], count: MLROption( options, "nebulaSmoothCount", 12 ),
                           sigma: [ 600, 2000 ], taper: 250, keepOut: 350,
                           amplitude: [ MLROption( options, "nebulaSmoothAmplitude", 2e-4 ) ] };
   if ( MLROption( options, "slowRatio", false ) === true )
   {
      const N = MLROption( options, "slowFocalRatio", 8.5 );
      spec.instrument.focalRatio = N;
      spec.reflectors[0].R0 = 350*6.8/N;
      const g = MLROption( options, "slowAmplitude", 1 );
      const a = spec.amplitudes.filter;
      a.lattice = a.lattice.map( row => row.map( v => g*v ) );
   }
   return spec;
}

/*
 * M11g (design 9.1, nebulaNulls): the null scene with the option nebula:
 * the same patch over the left third of the window frame (x < 3300 px,
 * 34.6 %; the star at x 5405), its peak nebulaAmplitude times the scene's
 * own nebula per channel (4); the scene's own nebula times nullNebula (1).
 */
function MLRSyntheticNullVariant( spec, options )
{
   if ( MLROption( options, "nebula", false ) === true )
   {
      const g = MLROption( options, "nebulaAmplitude", 4 );
      spec.nebulaPatch = { region: [ 0, 0, 3300, spec.height ], count: 120, sigma: [ 60, 300 ], taper: 250, keepOut: 350,
                           amplitude: spec.nebula.amplitude.map( a => g*a ) };
   }
   const k = MLROption( options, "nullNebula", 1 );
   if ( k !== 1 )
      spec.nebula.amplitude = spec.nebula.amplitude.map( a => k*a );
   return spec;
}

function MLRSyntheticObstructedSpec()
{
   return {
      name: "obstructed",
      description: "Obstructed mono H-alpha scene on the IC2220 train: C5A-100M 2x2, CDK20 f/6.80, " +
                   "obstruction 0.39, filter reflector R0 350 px, S 843 px, annular discs",
      defaultScale: 8,
      width: 5832,
      height: 4375,
      channels: [ "L" ],
      saturation: MLR_SYN_SATURATION,
      sky: { level: [ 5.1e-4 ], gradient: [ -0.06, 0.04 ], curvature: 0.02 },
      noise: { sigma: [ 6.6e-6 ] },
      nebula: { amplitude: [ 4e-5 ], length: 800, octaves: 4, threshold: 0.2 },
      fieldStars: { density: 400, patternCount: 40, fwhm: 2.8, peakMin: 3e-5, peakMax: 0.2, slope: 0.7 },
      star: {
         x: 1571.9, y: 3060.8,
         halo: { radius: 2.5, power: 1.15, level: 2.5e-4, at: 350 },
         streaks: [ { angle: 40.0, amplitude: 0.5, width: 0.8 }, { angle: 129.5, amplitude: 0.5, width: 0.8 } ]
      },
      instrument: { focalRatio: 6.80, obstruction: 0.39 },
      reflectors: [
         { id: "filter", kind: "filter", R0: 350, zeroOrder: true, source: "profile", hMm: 17.9,
           lattice: { S: 843, band: 0.01, maxOrder: 2, tiedTo: null } }
      ],
      offset: { dx: -40, dy: 26, reflectorId: "filter" },
      amplitudes: {
         filter: {
            zero: [ 5e-5 ],
            lattice: [ [ 1.5e-5, 0.6e-5, 1.0e-5, 0.8e-5, 0.9e-5 ] ],
            edgeWidth: [ 3 ],
            latticeEdgeWidth: 3
         }
      }
   };
}

/*
 * Cover-glass class with R3's numbers (see the file header).
 */
function MLRSyntheticCoverGlassSpec()
{
   const instrument = { pitchUm: 3.8, binning: 1, resampleScale: 1, focalRatio: 7, obstruction: 0 };
   const lattice = { band: 0.01, maxOrder: 3, tiedTo: null };
   const inner = MLRReflectorFromHeight( { id: "coverInner", kind: "coverGlass", hMm: 0.60, lambdaUm: 0.6563, lattice },
                                         instrument );
   const outer = MLRReflectorFromHeight( { id: "coverOuter", kind: "coverGlass", hMm: 1.025, lambdaUm: 0.6563, lattice },
                                         instrument );
   const latticeInner = [ 1.2e-3, 8e-4, 6e-4, 5e-4, 4e-4, 3e-4, 2.5e-4, 2e-4, 1.5e-4 ];
   const latticeOuter = latticeInner.map( a => 0.5*a );
   return {
      name: "coverGlass",
      description: "Cover-glass class after R3: MN34230 3.8 um, H-alpha, f/7, faces at 0.60 and 1.025 mm " +
                   "(R0 22.6 and 38.5 px, S 55.4 and 94.6 px), maxOrder 3, frame cropped about the star",
      defaultScale: 1,
      width: 1400,
      height: 1100,
      channels: [ "L" ],
      saturation: MLR_SYN_SATURATION,
      sky: { level: [ 2e-3 ], gradient: [ 0.05, 0.03 ], curvature: 0.02 },
      noise: { sigma: [ 5e-5 ] },
      nebula: { amplitude: [ 3e-4 ], length: 500, octaves: 4, threshold: 0.2 },
      fieldStars: { density: 300, patternCount: 30, fwhm: 3.2, peakMin: 2e-4, peakMax: 0.3, slope: 0.7 },
      star: {
         x: 700.3, y: 560.7,
         halo: { radius: 4, power: 1.25, level: 1, at: 10 },
         streaks: [ { angle: 75, amplitude: 0.2, width: 1.5 } ]
      },
      instrument: { focalRatio: instrument.focalRatio, obstruction: 0 },
      reflectors: [ inner, outer ],
      tilt: { a0: 0.004, b0: -0.002 },
      amplitudes: {
         coverInner: { zero: [ 6e-3 ], lattice: [ latticeInner ], edgeWidth: [ 1 ], latticeEdgeWidth: 1 },
         coverOuter: { zero: [ 3e-3 ], lattice: [ latticeOuter ], edgeWidth: [ 1.5 ], latticeEdgeWidth: 1.5 }
      }
   };
}

/*
 * Null scene: the window scene without an artifact, with a stronger nebula
 * and stronger streaks.
 */
function MLRSyntheticNullSpec()
{
   const spec = MLRSyntheticWindowSpec();
   spec.name = "null";
   spec.description = "Null test: the window scene with every artifact amplitude zero, a nebula three times " +
                      "stronger and stronger two-fold streaks";
   spec.nebula = { amplitude: [ 1.8e-3, 6e-4, 9e-4 ], length: 1200, octaves: 4, threshold: 0 };
   spec.star.streaks = [ { angle: 30, amplitude: 0.6, width: 1.2 }, { angle: 117, amplitude: 0.5, width: 1.5 },
                         { angle: 162, amplitude: 0.3, width: 1.0 } ];
   for ( const id in spec.amplitudes )
   {
      const a = spec.amplitudes[id];
      a.zero = [ 0, 0, 0 ];
      if ( a.lattice !== undefined )
         a.lattice = MLRSyntheticLatticeAmplitudes( a.lattice[0].map( () => 0 ), [ 0, 0, 0 ] );
   }
   return spec;
}

/*
 * Sub-threshold scene: IC2220 reading A at IC2220's amplitude (see the file
 * header).
 */
function MLRSyntheticSubThresholdSpec()
{
   const sky = 5.1e-4;
   const amplitude = 0.009*sky;             // 0.9 % of sky, 4.6e-6
   return {
      name: "subThreshold",
      description: "Sub-threshold test after IC2220 reading A: filter reflector R0 350 px, S 843 px, " +
                   "lattice only, 0.9 % of sky and 0.7 sigma per pixel, in nebula of similar contrast",
      defaultScale: 8,
      width: 5832,
      height: 4375,
      channels: [ "L" ],
      saturation: MLR_SYN_SATURATION,
      sky: { level: [ sky ], gradient: [ -0.06, 0.04 ], curvature: 0.02 },
      noise: { sigma: [ amplitude/0.7 ], perPixel: true },
      nebula: { amplitude: [ 3*amplitude ], length: 600, octaves: 4, threshold: -0.3 },
      fieldStars: { density: 400, patternCount: 40, fwhm: 2.8, peakMin: 3e-5, peakMax: 0.2, slope: 0.7 },
      star: {
         x: 1571.9, y: 3060.8,
         halo: { radius: 2.5, power: 1.15, level: 2.5e-4, at: 350 },
         streaks: [ { angle: 40.0, amplitude: 0.5, width: 0.8 }, { angle: 129.5, amplitude: 0.5, width: 0.8 } ]
      },
      instrument: { focalRatio: 6.80, obstruction: 0.39 },
      reflectors: [
         { id: "filter", kind: "filter", R0: 350, zeroOrder: false, source: "profile", hMm: 17.9,
           lattice: { S: 843, band: 0.01, maxOrder: 2, tiedTo: null } }
      ],
      tilt: MLRSyntheticTiltFromOffset( -37, 2, 2*6.80*350 ),
      amplitudes: {
         filter: {
            lattice: [ [ amplitude, 0.5*amplitude, 0.33*amplitude, 0.25*amplitude, 0.2*amplitude ] ],
            latticeEdgeWidth: 3
         }
      }
   };
}

/*
 * Starless scene (M7): the window scene with the bright star's own light
 * removed (no halo, no streaks, no core), as a star-removal tool leaves it;
 * the ghost discs and the lattice stay. The source position is known only
 * from the lattice.
 */
function MLRSyntheticStarlessSpec()
{
   const spec = MLRSyntheticWindowSpec();
   spec.name = "starless";
   spec.description = "Starless: the window scene with the star's halo, streaks and core removed; ghost discs and " +
                      "the red-only lattice remain";
   spec.star.halo = { radius: 12, power: 1.3, level: 0, at: 338 };
   spec.star.streaks = [];
   return spec;
}

/*
 * Off-frame scene (M7): the window train with the star 150 px left of the
 * frame (x = -150), focused on the sensor but outside the delivered image;
 * its halo enters the frame, its lattice covers the right of it.
 */
function MLRSyntheticOffFrameSpec()
{
   const spec = MLRSyntheticWindowSpec();
   spec.name = "offFrame";
   spec.description = "Off-frame: the window train with the star 150 px outside the left frame edge";
   spec.star.x = -150;
   return spec;
}

/*
 * Two sources (M7) on the IC2220 train of obstructedVanes: star A where the
 * obstructedVanes star is, star B at (4300, 1250) with 0.7 times the halo and
 * the lattice. Pattern-centre offsets follow one field model about the frame
 * centre c0, delta = t + k1 (x* - c0) with t = (-60, +10) px and k1 = 0.04:
 * A (-113.7, +45.0) px, B (-4.6, -27.5) px. Lattice 1 % of sky for A.
 */
var MLR_SYN_TWO_SOURCES_FIELD = { t: { x: -60, y: 10 }, k1: 0.04 };

function MLRSyntheticTwoSourcesSpec()
{
   const spec = MLRSyntheticObstructedVanesSpec();
   const L = MLR_SYN_IC2220_LATTICE;
   const f = MLR_SYN_TWO_SOURCES_FIELD;
   const xc = (spec.width - 1)/2;
   const yc = (spec.height - 1)/2;
   function Tilt( x, y )
   {
      return MLRSyntheticTiltFromOffset( f.t.x + f.k1*(x - xc), f.t.y + f.k1*(y - yc), L.K );
   }
   spec.name = "twoSources";
   spec.description = "Two sources on the IC2220 train: two saturated stars, each with its own lattice (1 % and " +
                      "0.7 % of sky) and its own pattern-centre offset from one field model";
   const a = 0.01*spec.sky.level[0];
   spec.amplitudes.filter.lattice = [ [ a, 1.05*a, 1.2*a, 0.8*a, 0.8*a ] ];
   spec.tilt = Tilt( spec.star.x, spec.star.y );
   const halo = spec.star.halo;
   spec.companions = [ {
      x: 4300, y: 1250,
      halo: { radius: halo.radius, power: halo.power, level: 0.7*halo.level, at: halo.at },
      streaks: spec.star.streaks.map( s => Object.assign( {}, s ) ),
      tilt: Tilt( 4300, 1250 ),
      amplitudeScale: 0.7
   } ];
   return spec;
}

/*
 * Tilted filter with a replaced core (M7, R7's H-alpha frame): the RCOS-like
 * train (IMX455 full frame, 610 mm RC at f/8.27, filter reflector at 35.4 mm,
 * disc 1135 px, epsilon 0.546, vanes at 40.8 and 130.65 degrees, g +1 on
 * (1,0) and -1 on (1,1)), the pattern centre (-51.7, +229.5) px from the
 * star (235 px), a zero-order donut of the same reflector about the pattern
 * centre (3 % of sky), and the star core replaced by a noise-free patch of
 * radius 90 px at 0.0146, so the star cannot be centred and its position
 * comes from the spikes. Default scale 16.
 */
function MLRSyntheticTiltedCorelessSpec()
{
   const spec = MLRSyntheticObstructedVanesSpec();
   const Kp = 2*35.4*1000/3.76;
   const N = 8.27;
   const sky = 4.16e-3;
   const s = 0.65628/3.76;
   spec.name = "tiltedCoreless";
   spec.description = "Tilted filter, replaced core (R7 H-alpha): K 18830 px, disc 1135 px, epsilon 0.546, vanes, " +
                      "pattern centre 235 px from the star, zero-order donut about the pattern centre, core replaced " +
                      "within 90 px";
   spec.defaultScale = 16;
   spec.width = 9576;
   spec.height = 6388;
   spec.sky = { level: [ sky ], gradient: [ 0.03, -0.02 ], curvature: 0.01 };
   spec.noise = { sigma: [ 1.5e-4 ] };
   spec.nebula = { amplitude: [ 0.004*sky ], length: 2400, octaves: 4, threshold: 0.3 };
   spec.star = { x: 4835.4, y: 3147.1, halo: { radius: 3, power: 1.2, level: 2e-3, at: 400 },
                 streaks: [ { angle: 40.8, amplitude: 0.5, width: 0.6 }, { angle: 130.65, amplitude: 0.5, width: 0.6 } ],
                 core: { radius: 90, value: 0.0146 } };
   spec.instrument = { focalRatio: N, obstruction: 0.546 };
   spec.reflectors = [ { id: "filter", kind: "filter", R0: Kp/(2*N), zeroOrder: true, source: "profile", hMm: 35.4,
                         lattice: { S: MLRFirstOrderSpacing( Kp, s ), band: 0.005, maxOrder: 2, tiedTo: null,
                                    discRadiusOverride: 1135, epsilon: 0.546,
                                    vanes: { anglesDeg: [ 40.8, 130.65 ], width: 0.025, depth: 0.55, flank: 0.3 },
                                    gradient: [ 1.0, -1.0, 0, 0, 0 ] } } ];
   spec.tilt = MLRSyntheticTiltFromOffset( -51.7, 229.5, Kp );
   spec.amplitudes = { filter: { zero: [ 0.03*sky ], edgeWidth: [ 6 ],
                                 lattice: [ [ 0.02*sky, 0.009*sky, 0, 0, 0 ] ], latticeEdgeWidth: 4 } };
   // M9 (design 9.1): two unsaturated field stars 100 and 160 px from the
   // source, as on the contributed frames, for the flux check
   spec.fixedFieldStars = [ { dx: -71, dy: 70, fwhm: 3.5, peak: 0.012 }, { dx: 113, dy: -113, fwhm: 3.5, peak: 0.010 } ];
   return spec;
}

/*
 * M11j (design 9.1, revision 8.17): the options of the tiltedCoreless scene
 * for the vane rule with few reflections (lengths in full-scale px; R36):
 *
 *    fewDiscs   3: the star at (1500, 5131) in a frame of 7000 x 6388, so
 *               that three whole first-order reflections are in view ((1,0),
 *               (0,-1), (1,-1)); 6: the star at (3061, 5131) in the full
 *               frame, as the M42-field masters have it (six in view, three
 *               cut by the frame)
 *    noVanes    the lattice drawn without vane shadows (the star's spikes
 *               stay)
 *    vaneAngles the lattice's vane angles (degrees; [ 40.8 ]: one line only)
 *    noisyBut   { orders: [ [ m, n ] ], factor }: the pixel noise times
 *               factor farther than 1.2 disc radii from those reflections'
 *               middles (a stream of its own)
 *    nebula     R36's patch of bright structure (160 blobs of sigma 120 to
 *               600 px, tapered over 150 px, none within 700 px of the
 *               star): with fewDiscs 3 over x 3400 to 7000, y < 3400 at 3
 *               times the first-order amplitude (the third disc under it),
 *               otherwise over x > 4800, y < 3600 at 8 times
 *    vaneDepth  { "m,n": factor }: those reflections' shadows drawn deeper
 *               (or shallower) by the factor, the depth held to 1 (the
 *               test reflVaneResidual)
 */
function MLRSyntheticTiltedCorelessVariant( spec, options )
{
   const few = MLROption( options, "fewDiscs", 0 );
   if ( few === 3 )
   {
      spec.star.x = 1500;
      spec.star.y = 5131;
      spec.width = 7000;
   }
   else if ( few === 6 )
   {
      spec.star.x = 3061;
      spec.star.y = 5131;
   }
   else if ( few !== 0 )
      throw new Error( "MLRSyntheticSceneSpec(): fewDiscs is 3 or 6" );
   const L = spec.reflectors[0].lattice;
   if ( MLROption( options, "noVanes", false ) === true )
      L.vanes = null;
   const angles = MLROption( options, "vaneAngles", null );
   if ( angles !== null && L.vanes !== null )
      L.vanes = Object.assign( {}, L.vanes, { anglesDeg: angles.slice() } );
   const noisy = MLROption( options, "noisyBut", null );
   if ( noisy !== null )
      spec.noisyBut = { orders: noisy.orders.map( o => [ o[0], o[1] ] ), factor: noisy.factor };
   if ( MLROption( options, "nebula", false ) === true )
   {
      const three = few === 3;
      spec.nebulaPatch = { region: three ? [ 3400, 0, 7000, 3400 ] : [ 4800, 0, 9576, 3600 ], count: 160, sigma: [ 120, 600 ],
                           taper: 150, keepOut: 700,
                           amplitude: [ (three ? 3 : 8)*spec.amplitudes.filter.lattice[0][0] ] };
   }
   const deeper = MLROption( options, "vaneDepth", null );
   if ( deeper !== null )
      spec.vaneDepth = Object.assign( {}, deeper );
   return spec;
}

/*
 * M10f (design 7.24, section 9.1): the tiltedCoreless train with vane shadows
 * drawn as the Fresnel pattern of an opaque strip (u0 0.3, wF 0.92 of the
 * train's own sqrt( s K p/sImg ) over the disc radius, blur 0.01 radii) and,
 * in fresnelVanes, each disc's arms moved off the centre lines by 0.01 to
 * 0.02 radii of either sign (by seed; fresnelCentred: none). Default scale 4
 * (discs of 284 px; at the fit factor 2 the fringe scale is 6.6 cells).
 * brightness: a factor on the lattice amplitudes.
 */
function MLRSyntheticFresnelVanesSpec( name, seed, brightness )
{
   const spec = MLRSyntheticTiltedCorelessSpec();
   spec.name = name;
   spec.description = "tiltedCoreless with Fresnel vane shadows (u0 0.3, wF 0.92 x the train's, blur 0.01 radii)" +
                      ((name === "fresnelVanes") ? ", each arm 0.01 to 0.02 radii off the centre line" : ", on the centre lines");
   spec.defaultScale = 4;
   const L = spec.reflectors[0].lattice;
   const Kp = 2*35.4*1000/3.76;
   const s = 0.65628/3.76;
   // sqrt( s K p/sImg ) px over the disc radius: free of the scale
   const wF = 0.92*Math.sqrt( s*Kp )/L.discRadiusOverride;
   const rng = MLRSyntheticRandom( seed, MLR_SYN_STREAM_JITTER + 20 );
   const offsets = {};
   const placed = {};
   for ( const c of MLROrderClasses( L.maxOrder ) )
      for ( const [ m, n ] of c.orders )
      {
         const key = m + "," + n;
         offsets[key] = [];
         placed[key] = [];
         for ( let arm = 0; arm < 4; ++arm )
         {
            const size = 0.01 + 0.01*rng.uniform();
            const sign = (rng.uniform() < 0.5) ? -1 : 1;
            offsets[key].push( (name === "fresnelVanes") ? sign*size : 0 );
            placed[key].push( true );
         }
      }
   L.vaneLines = { profile: { kind: "fresnel", u0: 0.3, wF, blur: 0.01, wFSeed: wF/0.92 }, offsets, placed, blurUnplaced: 0 };
   const a = spec.amplitudes.filter.lattice[0];
   spec.amplitudes.filter.lattice = [ a.map( v => v*brightness ) ];
   return spec;
}

/*
 * The centre-ghost scenes of design revision 7 (section 9.1, M9).
 *
 * windowGhost: the window scene with the Sirius ghost as R8 and R5 measured
 * it: disc 1 per channel (R 350 px with a 34 px edge; G, B 338 px), steps of
 * 20, 5 and 8 % of the local halo, gradient gR +0.3, centre (+34.3, -5.5)
 * px; disc 2 at 400 px; and two narrow rings at 259 and 470 px about the
 * same centre, 6 % and 3 % of the halo there, 8 px wide, which are not discs
 * and stay. A separate scene, so that window keeps the M6 to M8 references.
 */
function MLRSyntheticWindowGhostSpec()
{
   const spec = MLRSyntheticWindowSpec();
   spec.name = "windowGhost";
   spec.description = "window with the revision 7 ghost: per-channel disc 350/338/338 px, gR +0.3, the 400 px disc, " +
                      "narrow rings at 259 and 470 px that are not discs";
   spec.amplitudes.windowInner.zeroGradient = 0.3;
   // halo level at 259 and 470 px (power law of the window star), colour 1
   const h = spec.star.halo;
   const peak = MLRSyntheticHaloPeak( h.level, h.at, h.radius, h.power );
   const H = r => peak*Math.pow( 1 + (r/h.radius)*(r/h.radius), -h.power );
   spec.star.rings = [ { R: 259, width: 8, dx: 34.3, dy: -5.5, amplitude: 0.06*H( 259 ) },
                       { R: 470, width: 8, dx: 34.3, dy: -5.5, amplitude: 0.03*H( 470 ) } ];
   return spec;
}

/*
 * ghostDonut: contributed-H-alpha-like (the tiltedCoreless train): a
 * zero-order annulus epsilon 0.546 with four vane shadows and flanks,
 * centred on the pattern centre 235 px (0.21 radii) from a star whose core
 * is replaced, amplitude 1.5 % of sky, gR -0.4, with its lattice.
 */
function MLRSyntheticGhostDonutSpec()
{
   const spec = MLRSyntheticTiltedCorelessSpec();
   spec.name = "ghostDonut";
   spec.description = "Contributed-H-alpha-like ghost donut: epsilon 0.546, four vane shadows with flanks, about the " +
                      "pattern centre 235 px from a replaced core, 1.5 % of sky, gR -0.4, with its lattice";
   spec.fixedFieldStars = [];
   const sky = spec.sky.level[0];
   spec.amplitudes.filter.zero = [ 0.015*sky ];
   spec.amplitudes.filter.zeroGradient = -0.4;
   spec.amplitudes.filter.zeroVanes = { anglesDeg: [ 40.8, 130.65 ], width: 0.025, depth: 0.55, flank: 0.3 };
   return spec;
}

/*
 * haloShoulder: no ghost and no lattice. The window star whose halo changes
 * level smoothly by 20 % over a factor 1.3 in radius at 338 px (a knee where
 * a ghost would be), plus the null scene's nebula.
 */
function MLRSyntheticHaloShoulderSpec()
{
   const spec = MLRSyntheticNullSpec();
   spec.name = "haloShoulder";
   spec.description = "No ghost: a halo shoulder (20 % over a factor 1.3 in radius at 338 px) and nebula";
   spec.star.halo = Object.assign( {}, spec.star.halo, { shoulder: { r0: 338, width: 1.3, amount: 0.2 } } );
   return spec;
}

/*
 * ghostNoLattice: the window ghost (the inner disc, filled) and no lattice
 * above threshold; the ghost must be accepted on its own evidence.
 */
function MLRSyntheticGhostNoLatticeSpec()
{
   const spec = MLRSyntheticWindowSpec();
   spec.name = "ghostNoLattice";
   spec.description = "The window ghost discs without a lattice";
   spec.amplitudes.windowLattice.lattice = MLRSyntheticLatticeAmplitudes( MLR_SYN_WINDOW_LATTICE.amplitudes.map( () => 0 ),
                                                                         [ 0, 0, 0 ] );
   return spec;
}

// ----------------------------------------------------------------------------
// M9b refit scenes (design 7.16, section 9.1)
// ----------------------------------------------------------------------------

/*
 * Multiplies every artifact amplitude of a scene spec (the zero orders and
 * the lattice classes of every reflector, the ghost discs) by k, in place.
 */
function MLRSyntheticScaleArtifact( spec, k )
{
   const Scale = v => (typeof v === "number") ? v*k :
                      ((v !== null && typeof v === "object" && typeof v.length === "number") ? Array.from( v, Scale ) : v);
   for ( const id in spec.amplitudes )
   {
      const a = spec.amplitudes[id];
      if ( a.zero !== undefined )
         a.zero = Scale( a.zero );
      if ( a.lattice !== undefined )
         a.lattice = Scale( a.lattice );
   }
   if ( Array.isArray( spec.ghosts ) )
      for ( const g of spec.ghosts )
         if ( g.amplitude !== undefined )
            g.amplitude = Scale( g.amplitude );
}

/*
 * shiftedSub (design 7.16): a standard scene rendered again as another
 * exposure of the same pattern, its source moved by shift and its artifact
 * scaled by patternScale, with new noise; the sky, nebula, field stars and
 * the tilt are the base scene's, so the pattern centre moves with the
 * source. The shift is in full-resolution pixels of the base frame (the
 * design's (7.3, -4.6) and (25, 18) px), so the scene moves by shift/scale
 * of its own pixels.
 * options: base ("window"), shift ([ 7.3, -4.6 ]), patternScale (0.8),
 * noiseSeed (the seed + 1000), patternShift ([ 0, 0 ] px: the pattern moved
 * against the source as well, through the tilt, as a filter that re-seats
 * moves it), and those of MLRSyntheticSceneSpec().
 */
function MLRSyntheticShiftedSubSpec( options )
{
   const base = MLROption( options, "base", "window" );
   if ( base === "shiftedSub" || base === "faintSub" )
      throw new Error( "MLRSyntheticShiftedSubSpec(): the base must be a standard scene" );
   const spec = MLRSyntheticSceneSpec( base, options );
   const shift = MLROption( options, "shift", [ 7.3, -4.6 ] );
   spec.name = "shiftedSub";
   spec.description = "A copy of " + base + ": the source moved by (" + shift[0] + ", " + shift[1] + ") px, the " +
                      "artifact x " + MLROption( options, "patternScale", 0.8 ) + ", new noise";
   spec.star = Object.assign( {}, spec.star, { x: spec.star.x + shift[0], y: spec.star.y + shift[1] } );
   MLRSyntheticScaleArtifact( spec, MLROption( options, "patternScale", 0.8 ) );
   spec.noiseSeed = MLROption( options, "noiseSeed", spec.seed + 1000 );
   const move = MLROption( options, "patternShift", [ 0, 0 ] );
   if ( move[0] !== 0 || move[1] !== 0 )
   {
      // the plate constant of the lattice reflector (R0 = K/(2N) carries K)
      const r = spec.reflectors.find( q => q.lattice !== undefined && q.lattice !== null );
      const K = 2*spec.instrument.focalRatio*r.R0;
      // the scene's tilt as MLRSyntheticScene() derives it (spec.tilt, else
      // spec.offset about its reflector)
      let t = { a0: 0, b0: 0 };
      if ( spec.tilt !== undefined && spec.tilt !== null )
         t = spec.tilt;
      else if ( spec.offset !== undefined && spec.offset !== null )
      {
         const ref = spec.reflectors.find( q => q.id === spec.offset.reflectorId );
         const tt = MLRTiltFromOffset( spec.offset.dx, spec.offset.dy, 2*spec.instrument.focalRatio*ref.R0 );
         t = { a0: tt.a, b0: tt.b };
      }
      const o = MLRPlateMap( t.a0, t.b0, K );
      spec.tilt = MLRSyntheticTiltFromOffset( o.x + move[0], o.y + move[1], K );
   }
   return spec;
}

/*
 * faintSub (design 7.16, faintSubs): one exposure of a set of 16 of the
 * obstructedVanes train with the nebula and the field stars left out, the
 * lattice at MLR_SYN_FAINT_LATTICE of the scene's and the noise
 * MLR_SYN_FAINT_NOISE times its sigma, so that the mean of 16 exposures
 * (noise four times the scene's) is accepted while no exposure is detected
 * alone (fitted at factor 4: the mean at z 10.2 by the second pass, each
 * exposure's first pass at z 3.2 to 5.2, its held class sum at 3 to 6
 * sigma). A sixteenth of the mean's summed amplitude cannot be under 2 sigma
 * while the mean passes the scan's z 6 on this train (it needs about 16
 * sigma there), so "none reaches 2 sigma alone" of design 7.16 is read as
 * "none is detected alone". options.exposure (1 ... 16) draws the noise;
 * the pattern is the same in every exposure.
 */
#define MLR_SYN_FAINT_LATTICE   0.15
#define MLR_SYN_FAINT_NOISE     16

function MLRSyntheticFaintSubSpec( options )
{
   const spec = MLRSyntheticObstructedVanesSpec();
   const exposure = MLROption( options, "exposure", 1 );
   spec.name = "faintSub";
   spec.description = "One of 16 faint exposures of obstructedVanes: no nebula or field stars, the lattice x " +
                      MLR_SYN_FAINT_LATTICE + ", the noise x " + MLR_SYN_FAINT_NOISE + "; exposure " + exposure;
   spec.nebula = Object.assign( {}, spec.nebula, { amplitude: [ 0 ] } );
   spec.fieldStars = Object.assign( {}, spec.fieldStars, { density: 0 } );
   spec.noise = Object.assign( {}, spec.noise, { sigma: spec.noise.sigma.map( v => MLR_SYN_FAINT_NOISE*v ) } );
   MLRSyntheticScaleArtifact( spec, MLR_SYN_FAINT_LATTICE );
   spec.noiseSeed = 7000 + exposure;
   return spec;
}

// ----------------------------------------------------------------------------
// M9b ghost scenes (design revision 8.1, section 9.1)
// ----------------------------------------------------------------------------

/*
 * The OIII-like train of the two-surface scenes (R10): K 19038 px, s
 * 0.5007/3.76, disc 1153.4 px, epsilon 0.541, pattern centre (-102.4, -38.0)
 * px from an intact saturated star (a halo of slope -1.6), vanes at 40.8 and
 * 130.65 degrees.
 */
var MLR_SYN_OIII_TRAIN = {
   K: 19038,
   s: 0.50068/3.76,
   N: 8.27,
   disc: 1153.4,
   epsilon: 0.541,
   offset: { dx: -102.4, dy: -38.0 },
   star: { x: 4868.9, y: 3171.1 },
   sky: 4.3e-3,
   zeroRatio: 0.68,               // the second surface's annulus, of the disc radius (R10: 780 to 799 px)
   annulus: 2.9e-4,               // its level (R10: 6.7 % of sky)
   annulusEpsilon: 0.52
};

/*
 * twoSurfaces (R10): the lattice surface with its lattice and a faint own
 * zero order without an edge of its own (a ramp 0.4 of its radius
 * wide, six times fainter than the annulus), plus the zero-order annulus of
 * a second surface at 0.68 of the disc radius (hole ratio 0.52, two vane
 * shadows of full depth, its centre 14 px from the pattern centre as R10
 * measures it: not where a surface parallel to the lattice's would put it)
 * and no lattice of the second surface.
 */
function MLRSyntheticTwoSurfacesSpec()
{
   const T = MLR_SYN_OIII_TRAIN;
   const spec = MLRSyntheticTiltedCorelessSpec();
   const sky = T.sky;
   spec.name = "twoSurfaces";
   spec.description = "OIII-like (R10): the lattice surface with a faint edgeless zero order, and the zero-order annulus " +
                      "of a second surface at 0.68 of the disc radius (hole 0.52, full vane shadows) with no lattice";
   spec.sky = { level: [ sky ], gradient: [ 0.03, -0.02 ], curvature: 0.01 };
   spec.noise = { sigma: [ 1.5e-4 ] };
   spec.nebula = { amplitude: [ 0.004*sky ], length: 2400, octaves: 4, threshold: 0.3 };
   spec.star = { x: T.star.x, y: T.star.y, halo: { radius: 3, power: 0.8, level: 5.5e-3, at: 410 },
                 streaks: [ { angle: 40.8, amplitude: 0.5, width: 0.6 }, { angle: 130.65, amplitude: 0.5, width: 0.6 } ] };
   spec.fixedFieldStars = [];
   spec.instrument = { focalRatio: T.N, obstruction: T.epsilon };
   const R2 = T.zeroRatio*T.disc;
   spec.reflectors = [
      { id: "filter", kind: "filter", R0: T.K/(2*T.N), zeroOrder: true, source: "profile", hMm: 35.8,
        lattice: { S: MLRFirstOrderSpacing( T.K, T.s ), band: 0.005, maxOrder: 2, tiedTo: null,
                   discRadiusOverride: T.disc, epsilon: T.epsilon,
                   vanes: { anglesDeg: [ 40.8, 130.65 ], width: 0.025, depth: 0.55, flank: 0.3 },
                   gradient: [ 0, -0.95, 0, 0, 0 ] } },
      { id: "surface2", kind: "filter", R0: R2, zeroOrder: true, source: "profile", hMm: 24.2, lattice: null }
   ];
   spec.tilt = MLRSyntheticTiltFromOffset( T.offset.dx, T.offset.dy, T.K );
   spec.amplitudes = {
      filter: { zero: [ T.annulus/6 ], edgeWidth: [ 0.4*T.disc ],
                lattice: [ [ 0.02*sky, 0.012*sky, 0.006*sky, 0, 0 ] ], latticeEdgeWidth: 4 },
      surface2: { zero: [ T.annulus ], edgeWidth: [ 6 ], zeroEpsilon: T.annulusEpsilon,
                  zeroOffset: { dx: T.offset.dx - 0.1, dy: T.offset.dy + 14.2 },
                  zeroVanes: { anglesDeg: [ 40.8, 130.65 ], width: 0.025, depth: 1, flank: 0 } }
   };
   return spec;
}

/*
 * twoSurfacesLattice: twoSurfaces where the second surface also has a
 * lattice (15 % of the first) and its zero order sits at its own pattern
 * centre (a surface parallel to the lattice's).
 */
function MLRSyntheticTwoSurfacesLatticeSpec()
{
   const T = MLR_SYN_OIII_TRAIN;
   const spec = MLRSyntheticTwoSurfacesSpec();
   spec.name = "twoSurfacesLattice";
   spec.description = "twoSurfaces with a lattice of the second surface at 15 % of the first, its zero order at its " +
                      "own pattern centre";
   const R2 = T.zeroRatio*T.disc;
   const K2 = 2*T.N*R2;
   spec.reflectors[1].lattice = { S: MLRFirstOrderSpacing( K2, T.s ), band: 0.005, maxOrder: 2, tiedTo: null,
                                  discRadiusOverride: T.zeroRatio*T.disc, epsilon: T.epsilon,
                                  vanes: { anglesDeg: [ 40.8, 130.65 ], width: 0.025, depth: 0.55, flank: 0.3 },
                                  gradient: [ 0, -0.95, 0, 0, 0 ] };
   const first = spec.amplitudes.filter.lattice[0];
   spec.amplitudes.surface2.lattice = [ first.map( a => 0.15*a ) ];
   spec.amplitudes.surface2.latticeEdgeWidth = 4;
   spec.amplitudes.surface2.zeroOffset = null;
   return spec;
}

/*
 * twoSurfacesTilted (R11 section 4.5): twoSurfaces with the second surface
 * tilted so that its annulus lies 0.15 R from the lattice's pattern centre
 * and 0.11 R from the point a parallel surface would give,
 * p_e = x* + ( R_e/discRadius )( cp - x* ).
 */
function MLRSyntheticTwoSurfacesTiltedSpec()
{
   const T = MLR_SYN_OIII_TRAIN;
   const spec = MLRSyntheticTwoSurfacesSpec();
   spec.name = "twoSurfacesTilted";
   spec.description = "twoSurfaces with the second surface tilted: its annulus 0.15 R from the pattern centre and " +
                      "0.11 R from the point a parallel surface predicts";
   const Re = T.zeroRatio*T.disc;
   const o = { x: T.offset.dx, y: T.offset.dy };
   const on = Math.hypot( o.x, o.y );
   // cp at o from the star, p_e at 0.68 o; the annulus at D1 from cp and D2
   // from p_e, on the side of p_e away from the star
   const d = (1 - T.zeroRatio)*on;
   const D1 = 0.15*Re;
   const D2 = 0.11*Re;
   const a = (D1*D1 - D2*D2 + d*d)/(2*d);
   const b = Math.sqrt( Math.max( 0, D1*D1 - a*a ) );
   const u = { x: -o.x/on, y: -o.y/on };
   const v = { x: -u.y, y: u.x };
   spec.amplitudes.surface2.zeroOffset = { dx: o.x + a*u.x + b*v.x, dy: o.y + a*u.y + b*v.y };
   return spec;
}

/*
 * haloCurved (R8, M9): the windowGhost discs on a halo whose log slope
 * changes from -2.2 to -3.0 across the disc (a bend of 0.73 per unit of
 * ln r beyond 338/2.5 px on a power law of slope -1.93), the level at
 * 338 px as in windowGhost: curvature that a non-increasing spline with
 * knots 0.5 apart does not follow. haloCurvedBlob adds an edgeless disc of
 * smooth light (a Gaussian of half-width 125 px) about the ghost centre at
 * the inner disc's level, which is not a ghost.
 */
function MLRSyntheticHaloCurvedSpec()
{
   const spec = MLRSyntheticWindowGhostSpec();
   spec.name = "haloCurved";
   spec.description = "windowGhost on a halo whose log slope goes from -2.2 to -3.0 across the disc";
   const k = 0.729;
   const inner = 338/2.5;
   const atLevel = 8.1e-3/Math.exp( -0.5*k*Math.log( 338/inner )*Math.log( 338/inner ) );
   spec.star.halo = { radius: 12, power: 0.967, level: atLevel, at: 338, bend: { r0: 338, inner, k } };
   return spec;
}

function MLRSyntheticHaloCurvedBlobSpec()
{
   const spec = MLRSyntheticHaloCurvedSpec();
   spec.name = "haloCurvedBlob";
   spec.description = "haloCurved with an edgeless disc of smooth light about the ghost centre";
   spec.star.blobs = [ { dx: 34.3, dy: -5.5, radius: 250, amplitude: spec.amplitudes.windowInner.zero.slice() } ];
   return spec;
}

// ----------------------------------------------------------------------------
// M9b source scenes (design revision 8.1, section 9.1)
// ----------------------------------------------------------------------------

/*
 * The post-processes of the M9b source scenes, applied by MLRSyntheticScene()
 * to its result when the spec carries them (working pixels; lengths in the
 * spec are full-resolution pixels or fractions of the lattice's disc radius):
 *
 * - starRemoval { core (fraction of the disc radius, 0.25), spikes (1.2),
 *   patchRadius (full px, 96), fill (0.5) }: what a star-removal tool leaves
 *   (R10). Inside core x R of the star the light is replaced by smooth,
 *   noise-free light: fill x the ring median there plus ( 1 - fill ) x the
 *   sky, with a gentle tilt; it need not fall outward. The star's spikes
 *   inside spikes x R are taken out of the halo. Every field star becomes a
 *   noise-free patch of patchRadius (at least 12 working px, so that an 8 px
 *   block of the residue scan fits whatever its alignment; a real patch is
 *   about 10 px, which a scaled scene cannot hold) at its local level. The artifact is kept
 *   outside the core zone; inside it everything is replaced.
 * - warp { rms (full px, 10) }: a smooth displacement field of that rms,
 *   applied to every image of the scene by bilinear resampling; the truth
 *   positions move with it.
 * - singleSub { pedestal, hotFraction (0.004), hotLevel ([ 0.3, 0.9 ] of the
 *   saturation), flatPlateau (0: raw; 0.05: the saturated plateau divided by
 *   a flat that varies by +/- 5 % across it, a calibrated sub) }.
 */
function MLRSyntheticPostProcess( result, spec )
{
   if ( spec.starRemoval !== undefined && spec.starRemoval !== null )
      MLRSyntheticApplyStarRemoval( result, spec.starRemoval );
   if ( spec.singleSub !== undefined && spec.singleSub !== null )
      MLRSyntheticApplySingleSub( result, spec.singleSub );
   if ( spec.warp !== undefined && spec.warp !== null )
      MLRSyntheticApplyWarp( result, spec.warp );
}

/*
 * Sets pixel k of channel c of a scene to clean value v with the artifact a
 * on it, the way MLRSyntheticScene() stores them: the composite is
 * fround( clean + artifact ), the stored artifact is composite - clean
 * exactly, nothing above the saturation, no artifact on a saturated pixel;
 * the lattice and ghost shares follow.
 */
function MLRSyntheticSetPixel( result, c, k, v, a )
{
   const sat = result.truth.saturation;
   const cl = Math.fround( Math.min( v, sat ) );
   let art = (cl >= sat || !(a > 0)) ? 0 : Math.min( a, sat - cl );
   const sum = Math.fround( cl + art );
   result.clean[c][k] = cl;
   result.artifact[c][k] = sum - cl;
   result.composite[c][k] = cl + result.artifact[c][k];
   art = result.artifact[c][k];
   const lat = Math.min( result.latticeArtifact[c][k], art );
   result.latticeArtifact[c][k] = (lat > 0) ? lat : 0;
   result.ghostArtifact[c][k] = art - result.latticeArtifact[c][k];
}

/*
 * The lattice disc radius of a scene in working pixels (the first lattice
 * component), or 0.
 */
function MLRSyntheticDiscRadius( result )
{
   const L = result.truth.components.find( c => c.part === "lattice" );
   return (L !== undefined) ? L.discRadius : 0;
}

function MLRSyntheticApplyStarRemoval( result, removal )
{
   const W = result.width;
   const H = result.height;
   const nc = result.channelCount;
   const scale = result.scale;
   const R = MLRSyntheticDiscRadius( result );
   const sx = result.truth.star.x;
   const sy = result.truth.star.y;
   const rq = ((removal.core > 0) ? removal.core : 0.25)*R;
   const rSpike = ((removal.spikes > 0) ? removal.spikes : 1.2)*R;
   const fill = (removal.fill >= 0) ? removal.fill : 0.5;
   const rp = Math.max( 12, ((removal.patchRadius > 0) ? removal.patchRadius : 96)/scale );
   const working = MLRSyntheticWorkingSpec( result.spec );
   const streaks = working.star.streaks || [];
   const images = [ result.composite, result.clean, result.artifact, result.latticeArtifact, result.ghostArtifact ];
   // spikes: the streak excess of the star's own layer inside rSpike
   if ( result.layers !== null && streaks.length > 0 )
      for ( let y = Math.max( 0, Math.floor( sy - rSpike ) ); y <= Math.min( H - 1, Math.ceil( sy + rSpike ) ); ++y )
         for ( let x = Math.max( 0, Math.floor( sx - rSpike ) ); x <= Math.min( W - 1, Math.ceil( sx + rSpike ) ); ++x )
         {
            const dx = x - sx;
            const dy = y - sy;
            if ( dx*dx + dy*dy > rSpike*rSpike )
               continue;
            const f = MLRSyntheticStreakFactor( streaks, Math.atan2( dy, dx ) );
            if ( !(f > 1) )
               continue;
            const k = y*W + x;
            for ( let c = 0; c < nc; ++c )
            {
               const excess = result.layers.star[c][k]*(1 - 1/f);
               MLRSyntheticSetPixel( result, c, k, result.clean[c][k] - excess, result.artifact[c][k] );
            }
         }
   // the core zone: smooth, noise-free light
   for ( let c = 0; c < nc; ++c )
   {
      const ring = [];
      for ( let y = Math.max( 0, Math.floor( sy - rq - 3 ) ); y <= Math.min( H - 1, Math.ceil( sy + rq + 3 ) ); ++y )
         for ( let x = Math.max( 0, Math.floor( sx - rq - 3 ) ); x <= Math.min( W - 1, Math.ceil( sx + rq + 3 ) ); ++x )
         {
            const d = Math.hypot( x - sx, y - sy );
            if ( d >= rq && d < rq + 3 )
               ring.push( result.clean[c][y*W + x] );
         }
      const level = (ring.length > 0) ? MLRMedian( ring ) : 0;
      const sky = result.truth.skyLevel[c];
      const base = fill*level + (1 - fill)*sky;
      for ( let y = Math.max( 0, Math.floor( sy - rq ) ); y <= Math.min( H - 1, Math.ceil( sy + rq ) ); ++y )
         for ( let x = Math.max( 0, Math.floor( sx - rq ) ); x <= Math.min( W - 1, Math.ceil( sx + rq ) ); ++x )
         {
            const dx = x - sx;
            const dy = y - sy;
            if ( dx*dx + dy*dy > rq*rq )
               continue;
            const k = y*W + x;
            // a gentle tilt of 5 % and 3 % across the zone of a real frame
            // (per working pixel that is scale times steeper)
            for ( const im of images )
               im[c][k] = 0;
            MLRSyntheticSetPixel( result, c, k, base*(1 + (0.05*dx - 0.03*dy)/(rq*scale)), 0 );
         }
   }
   // field stars: noise-free patches at their local level (the artifact kept)
   const patches = [];
   for ( const f of result.truth.fieldStars )
   {
      if ( Math.hypot( f.x - sx, f.y - sy ) <= rq + rp )
         continue;
      patches.push( { x: f.x, y: f.y, r: rp } );
      for ( let c = 0; c < nc; ++c )
      {
         const ring = [];
         for ( let y = Math.max( 0, Math.floor( f.y - rp - 3 ) ); y <= Math.min( H - 1, Math.ceil( f.y + rp + 3 ) ); ++y )
            for ( let x = Math.max( 0, Math.floor( f.x - rp - 3 ) ); x <= Math.min( W - 1, Math.ceil( f.x + rp + 3 ) ); ++x )
            {
               const d = Math.hypot( x - f.x, y - f.y );
               if ( d >= rp && d < rp + 3 )
                  ring.push( result.clean[c][y*W + x] - result.layers.fieldStars[c][y*W + x] );
            }
         const level = (ring.length > 0) ? MLRMedian( ring ) : 0;
         for ( let y = Math.max( 0, Math.floor( f.y - rp ) ); y <= Math.min( H - 1, Math.ceil( f.y + rp ) ); ++y )
            for ( let x = Math.max( 0, Math.floor( f.x - rp ) ); x <= Math.min( W - 1, Math.ceil( f.x + rp ) ); ++x )
            {
               if ( Math.hypot( x - f.x, y - f.y ) > rp )
                  continue;
               const k = y*W + x;
               MLRSyntheticSetPixel( result, c, k, level, result.artifact[c][k] );
            }
      }
   }
   result.truth.star.visible = false;
   result.truth.starRemoval = { coreRadius: rq, spikeRadius: rSpike, patchRadius: rp, patches };
}

function MLRSyntheticApplySingleSub( result, sub )
{
   const W = result.width;
   const H = result.height;
   const n = W*H;
   const nc = result.channelCount;
   const sat = result.truth.saturation;
   const sx = result.truth.star.x;
   const sy = result.truth.star.y;
   // the calibrated variant: the saturated plateau divided by a flat that
   // varies by +/- flatPlateau across it (along x)
   const amount = (sub.flatPlateau > 0) ? sub.flatPlateau : 0;
   if ( amount > 0 )
   {
      const rs = Math.max( 1, result.truth.star.rSaturated );
      for ( let c = 0; c < nc; ++c )
         for ( let y = Math.max( 0, Math.floor( sy - rs - 2 ) ); y <= Math.min( H - 1, Math.ceil( sy + rs + 2 ) ); ++y )
            for ( let x = Math.max( 0, Math.floor( sx - rs - 2 ) ); x <= Math.min( W - 1, Math.ceil( sx + rs + 2 ) ); ++x )
            {
               const k = y*W + x;
               if ( !(result.clean[c][k] >= sat) )
                  continue;
               // the flat is at least 1 (and a hair above it), so the
               // divided plateau stays under the saturation level: from
               // sat/( 1 + 2 amount ) to sat, +/- amount about its middle
               const flat = 1 + 1e-6 + amount*(1 + Math.max( -1, Math.min( 1, (x - sx)/rs ) ));
               MLRSyntheticSetPixel( result, c, k, sat/flat, 0 );
            }
      // the core is clipped, not saturated: no pixel reaches the level
      result.truth.star.core = { clipped: true, radius: rs };
   }
   // the pedestal
   const pedestal = (sub.pedestal > 0) ? sub.pedestal : 0;
   if ( pedestal > 0 )
      for ( let c = 0; c < nc; ++c )
         for ( let k = 0; k < n; ++k )
            if ( result.clean[c][k] < sat )
               MLRSyntheticSetPixel( result, c, k, result.clean[c][k] + pedestal, result.artifact[c][k] );
   // hot pixels (part of the clean image: a defect of the detector)
   const fraction = (sub.hotFraction >= 0) ? sub.hotFraction : 0.004;
   const levels = sub.hotLevel || [ 0.3, 0.9 ];
   const rng = MLRSyntheticRandom( result.seed, MLR_SYN_STREAM_HOT );
   const count = Math.round( fraction*n );
   const hot = [];
   for ( let q = 0; q < count; ++q )
   {
      const k = Math.min( n - 1, Math.floor( rng.uniform()*n ) );
      const v = Math.fround( sat*(levels[0] + (levels[1] - levels[0])*rng.uniform()) );
      hot.push( k );
      for ( let c = 0; c < nc; ++c )
         if ( result.clean[c][k] < v )
            MLRSyntheticSetPixel( result, c, k, v, result.artifact[c][k] );
   }
   result.truth.singleSub = { pedestal, hotPixels: hot.length, flatPlateau: amount };
}

function MLRSyntheticApplyWarp( result, warp )
{
   const W = result.width;
   const H = result.height;
   const nc = result.channelCount;
   const rms = ((warp.rms > 0) ? warp.rms : 10)/result.scale;
   // two smooth waves per axis; amplitude a gives rms a per axis
   const a = rms/Math.sqrt( 2 );
   const kx = 2*Math.PI/(0.7*W);
   const ky = 2*Math.PI/(0.6*H);
   const D = ( x, y ) => ( { x: a*Math.sin( kx*x + 0.3 )*Math.cos( 0.5*ky*y ), y: a*Math.cos( ky*y + 1.1 )*Math.sin( 0.5*kx*x + 0.7 ) } );
   const Sample = ( im, x, y ) =>
   {
      const i = Math.max( 0, Math.min( W - 2, Math.floor( x ) ) );
      const j = Math.max( 0, Math.min( H - 2, Math.floor( y ) ) );
      const fx = Math.max( 0, Math.min( 1, x - i ) );
      const fy = Math.max( 0, Math.min( 1, y - j ) );
      const p = j*W + i;
      return (1 - fy)*((1 - fx)*im[p] + fx*im[p + 1]) + fy*((1 - fx)*im[p + W] + fx*im[p + W + 1]);
   };
   for ( const list of [ result.composite, result.clean, result.artifact, result.latticeArtifact, result.ghostArtifact ] )
      for ( let c = 0; c < nc; ++c )
      {
         const src = list[c];
         const out = new Float32Array( W*H );
         for ( let y = 0; y < H; ++y )
            for ( let x = 0; x < W; ++x )
            {
               const d = D( x, y );
               out[y*W + x] = Sample( src, x - d.x, y - d.y );
            }
         list[c] = out;
      }
   // the stored relation of composite, clean and artifact, again
   for ( let c = 0; c < nc; ++c )
      for ( let k = 0; k < W*H; ++k )
         MLRSyntheticSetPixel( result, c, k, result.clean[c][k], result.composite[c][k] - result.clean[c][k] );
   const ds = D( result.truth.star.x, result.truth.star.y );
   result.truth.star.x += ds.x;
   result.truth.star.y += ds.y;
   result.truth.warp = { rms: rms*result.scale, star: ds };
}

/*
 * starlessMaster (design 9.1, R10): the contributed-like ghostDonut train
 * after star removal (see MLRSyntheticPostProcess()): the core zone a
 * quarter of the disc radius, the spikes inside 1.2 disc radii, every field
 * star a noise-free patch; the zero-order donut about a pattern centre 0.2
 * radii from the true source. With options.warp: the same with a smooth
 * warp of 10 px rms (the variant). starlessMasterStar is the same scene
 * with its star (the reference of the "removal does not need the star"
 * test).
 */
function MLRSyntheticStarlessMasterSpec( withStar )
{
   const spec = MLRSyntheticGhostDonutSpec();
   spec.name = withStar ? "starlessMasterStar" : "starlessMaster";
   spec.description = withStar ? "The starlessMaster scene with its star (core replaced as in ghostDonut)" :
                      "Contributed-like master after star removal: core zone 0.25 R and spikes inside 1.2 R " +
                      "replaced by smooth light, field stars noise-free patches, the donut 0.2 R from the source";
   spec.fieldStars = { density: 60, patternCount: 30, fwhm: 3.5, peakMin: 2e-3, peakMax: 0.012, slope: 0.7 };
   if ( !withStar )
   {
      spec.star.core = null;
      spec.starRemoval = { core: 0.25, spikes: 1.2, patchRadius: 96, fill: 0.5 };
   }
   return spec;
}

/*
 * tiltWide (design 9.1, R11): obstructedVanes with the star at the frame
 * centre and a reflector tilt of 0.025 rad, so that revision 8's
 * association radius (tiltBound 0.015: 0.017 K + 10 px = 120 px) misses the
 * star 162 px from the pattern centre and revision 8.1's (0.03: 220 px)
 * holds it; two unsaturated field stars inside the new radius.
 */
function MLRSyntheticTiltWideSpec()
{
   const spec = MLRSyntheticObstructedVanesSpec();
   const L = MLR_SYN_IC2220_LATTICE;
   spec.name = "tiltWide";
   spec.description = "obstructedVanes with the star at the frame centre and a reflector tilt of 0.025 rad " +
                      "(pattern centre 162 px from it); two field stars inside the 0.03 rad association radius";
   spec.star.x = (spec.width - 1)/2;
   spec.star.y = (spec.height - 1)/2;
   const t = 0.025*L.K;
   spec.tilt = MLRSyntheticTiltFromOffset( 0.8*t, -0.6*t, L.K );
   spec.fixedFieldStars = [ { dx: -60, dy: -150, fwhm: 2.8, peak: 0.02 }, { dx: 170, dy: 40, fwhm: 2.8, peak: 0.015 } ];
   return spec;
}

/*
 * singleSub (design 9.1, R10): one raw exposure of the contributed-like
 * train with the star's core intact and saturated, the lattice at 0.15
 * sigma per pixel (per-pixel noise), a pedestal, 0.4 % hot pixels and an
 * 8.5 % background tilt. singleSubCalibrated: no pedestal (a dark took it)
 * and the saturated plateau divided by a flat of +/- 5 % across it (the
 * 98 % level then marks a few pixels at one edge, the plateau rule of
 * design 7.3 the whole plateau).
 */
function MLRSyntheticSingleSubSpec( calibrated )
{
   const spec = MLRSyntheticTiltedCorelessSpec();
   spec.name = calibrated ? "singleSubCalibrated" : "singleSub";
   spec.description = "One exposure of the contributed-like train: core intact and saturated, lattice at 0.15 sigma " +
                      "per pixel, pedestal, 0.4 % hot pixels, 8.5 % background tilt" +
                      (calibrated ? "; the plateau divided by a flat of +/- 5 %" : "");
   const sky = spec.sky.level[0];
   spec.star.core = null;
   spec.star.halo = { radius: 8, power: 1.2, level: 1.2e-2, at: 400 };
   spec.sky = { level: [ sky ], gradient: [ 0.085, 0.02 ], curvature: 0 };
   const sigma = 2.5e-4;
   spec.noise = { sigma: [ sigma ], perPixel: true };
   spec.fixedFieldStars = [];
   spec.amplitudes.filter.lattice = [ [ 0.15*sigma, 0.07*sigma, 0, 0, 0 ] ];
   spec.amplitudes.filter.zero = [ 0.1*sigma ];
   // the calibrated variant: a dark took the pedestal, the flat divided the
   // plateau (its hot pixels are kept: no cosmetic correction is assumed)
   spec.singleSub = { pedestal: calibrated ? 0 : 0.02, hotFraction: 0.004, hotLevel: [ 0.3, 0.9 ],
                      flatPlateau: calibrated ? 0.05 : 0 };
   return spec;
}

// ----------------------------------------------------------------------------
// M9b kappa scenes (design revision 8.1, section 9.1; R10, R13)
// ----------------------------------------------------------------------------

/*
 * kappaBarrel (R10): an OIII-like lattice (the train of the two-surface
 * scenes: K 19038 px, s 0.5007/3.76, disc 1153.4 px, epsilon 0.541, vanes,
 * the diagonal class brighter on its star-facing half) drawn through the
 * pattern distortion kappa -0.09, with an intact saturated star and no zero
 * order. Classes (1,0), (1,1), (2,0) and (2,1) at 2.0, 1.2, 0.8 and 0.6 % of
 * sky: four ladder radii, of which the second orders are cut by the frame
 * (under half of each (2,0) disc is in it); (2,0) moves 28 px and (1,1) 6 px
 * through kappa. Variants:
 *
 *    kappaBarrelTwoRadii   orders to 1 only: two radii ((1,0) and (1,1))
 *    kappaBarrelZero       kappa 0
 *    kappaBarrelBroadband  (2,1) off: three radii (fitted broadband)
 */
function MLRSyntheticKappaBarrelSpec( name )
{
   const T = MLR_SYN_OIII_TRAIN;
   const spec = MLRSyntheticObstructedVanesSpec();
   const sky = T.sky;
   spec.name = name;
   spec.description = "OIII-like lattice through kappa -0.09 (R10), four radii, second orders cut by the frame" +
                      ((name === "kappaBarrelTwoRadii") ? "; orders to 1 only (two radii)" : "") +
                      ((name === "kappaBarrelZero") ? "; kappa 0" : "") +
                      ((name === "kappaBarrelBroadband") ? "; (2,1) off (three radii)" : "");
   spec.defaultScale = 16;
   spec.width = 9576;
   spec.height = 6388;
   spec.sky = { level: [ sky ], gradient: [ 0.03, -0.02 ], curvature: 0.01 };
   spec.noise = { sigma: [ 1.5e-4 ] };
   spec.nebula = { amplitude: [ 0.004*sky ], length: 2400, octaves: 4, threshold: 0.3 };
   spec.star = { x: T.star.x, y: T.star.y, halo: { radius: 3, power: 0.8, level: 5.5e-3, at: 410 },
                 streaks: [ { angle: 40.8, amplitude: 0.5, width: 0.6 }, { angle: 130.65, amplitude: 0.5, width: 0.6 } ] };
   spec.instrument = { focalRatio: T.N, obstruction: T.epsilon };
   const twoRadii = name === "kappaBarrelTwoRadii";
   spec.reflectors = [
      { id: "filter", kind: "filter", R0: T.K/(2*T.N), zeroOrder: false, source: "profile", hMm: 35.8,
        lattice: { S: MLRFirstOrderSpacing( T.K, T.s ), band: 0.005, maxOrder: twoRadii ? 1 : 2, tiedTo: null,
                   discRadiusOverride: T.disc, epsilon: T.epsilon,
                   vanes: { anglesDeg: [ 40.8, 130.65 ], width: 0.025, depth: 0.55, flank: 0.3 },
                   gradient: twoRadii ? [ 0, -0.95 ] : [ 0, -0.95, 0, 0, 0 ],
                   kappa: (name === "kappaBarrelZero") ? 0 : -0.09 } }
   ];
   spec.tilt = MLRSyntheticTiltFromOffset( T.offset.dx, T.offset.dy, T.K );
   const a = twoRadii ? [ 0.02*sky, 0.012*sky ] :
             [ 0.02*sky, 0.012*sky, 0.008*sky, (name === "kappaBarrelBroadband") ? 0 : 0.006*sky, 0 ];
   spec.amplitudes = { filter: { lattice: [ a ], latticeEdgeWidth: 4 } };
   return spec;
}

/*
 * kappaBarrelFive (R13, section 5 item 1): the Sirius ladder (K 5569 px, s
 * 0.1604, mono) through kappa -0.09, with the classes (1,0), (1,1), (2,0),
 * (2,1) and (3,0): five ladder radii (orders to 2 alone separate K from s by
 * 1 % of the second-order radius, too little for the broadband scan; the
 * third order gives 3 %). The discs are filled and smaller than Sirius's (280 px,
 * f/9.94), so that neighbouring discs do not touch: with 408 px discs, 0.9 of
 * the first-order spacing, a lattice 3 % smaller with larger discs fits
 * nearly as well (R13 item 9, a scene of its own), which is not what this
 * scene tests. Fitted broadband (s free), where kappa cannot be identified:
 * a plane map with s_fit = s sqrt( 1 + 2 kappa ) (0.9055 s) places every
 * disc to a fraction of a pixel. kappaBarrelFiveZero: the same with kappa 0.
 */
function MLRSyntheticKappaBarrelFiveSpec( name )
{
   const spec = MLRSyntheticObstructedVanesSpec();
   const K = 5569;
   const s = 0.1604;
   const N = 9.94;
   const sky = 5.1e-4;
   const a = 0.004*sky;
   spec.name = name;
   spec.description = "Sirius-like mono lattice, five ladder radii, kappa " + ((name === "kappaBarrelFiveZero") ? "0" : "-0.09") +
                      " (R13): fitted broadband";
   spec.defaultScale = 8;
   spec.width = 9544;
   spec.height = 6361;
   spec.star.x = 5405.2;
   spec.star.y = 3007.6;
   spec.star.streaks = [];
   spec.instrument = { focalRatio: N, obstruction: 0 };
   spec.reflectors = [
      { id: "windowLattice", kind: "windowOuter", R0: K/(2*N), zeroOrder: false, source: "profile", hMm: 9.15,
        lattice: { S: MLRFirstOrderSpacing( K, s ), band: 0.005, maxOrder: 2, tiedTo: null, discRadiusOverride: 280,
                   epsilon: 0, vanes: null, gradient: 0, kappa: (name === "kappaBarrelFiveZero") ? 0 : -0.09 } }
   ];
   spec.tilt = MLRSyntheticTiltFromOffset( 36, -12, K );
   spec.amplitudes = { windowLattice: { lattice: [ [ a, 0.9*a, 1.1*a, 0.8*a, 0.7*a ] ], latticeEdgeWidth: 3 } };
   return spec;
}

/*
 * secondLatticeNear (design 9.2, "Second lattice"): obstructedVanes plus a
 * second lattice of a surface 8 % higher (K 1.08 K1, the same pupil, so its
 * disc is 8 % larger and its pattern centre 8 % farther from the star) at
 * 30 % of the first: its discs overlap the first's, and its own evidence is
 * in the crescents outside them. secondLatticeNearStrong: the same at 100 %
 * of the first (M9b finding: at 30 % the first lattice's own fit takes the
 * second's light and no scan finds it, with or without the second-lattice
 * rule; at 60 % the first lattice's K lands between the two).
 */
function MLRSyntheticSecondLatticeNearSpec( name )
{
   const L = MLR_SYN_IC2220_LATTICE;
   const spec = MLRSyntheticObstructedVanesSpec();
   const N = L.focalRatio;
   const K2 = 1.08*L.K;
   const share = (name === "secondLatticeNearStrong") ? 1 : 0.3;
   spec.name = name;
   spec.description = "obstructedVanes with a second lattice at 1.08 K and " + Math.round( 100*share ) + " % of the first";
   const first = spec.reflectors[0];
   spec.reflectors.push( { id: "filter2", kind: "filter", R0: K2/(2*N), zeroOrder: false, source: "profile", hMm: 1.08*24.3,
                           lattice: { S: MLRFirstOrderSpacing( K2, L.s ), band: L.band, maxOrder: 2, tiedTo: null,
                                      discRadiusOverride: 1.08*first.lattice.discRadiusOverride, epsilon: 0.42,
                                      vanes: first.lattice.vanes, gradient: -0.9 } } );
   spec.amplitudes.filter2 = { lattice: [ spec.amplitudes.filter.lattice[0].map( v => share*v ) ], latticeEdgeWidth: 3 };
   return spec;
}

// ----------------------------------------------------------------------------
// M9b copies scenes (design 7.17, 9.1; R14)
// ----------------------------------------------------------------------------

/*
 * The obstructedVanes train drawn as the weighted mean of copies of one
 * lattice (design 7.17). copies: [ { dx, dy, weight, phiDeg } ], each
 * copy's pattern centre as an offset from the star (full-scale px); the
 * reflector's own pattern centre is put at their weighted mean. options:
 * star ({ x, y } or null), starless (false), latticeEdgeWidth (px or null).
 */
function MLRSyntheticCopiesSpec( name, description, copies, options )
{
   const spec = MLRSyntheticObstructedVanesSpec();
   spec.name = name;
   spec.description = description;
   let mx = 0;
   let my = 0;
   for ( const c of copies )
   {
      mx += c.weight*c.dx;
      my += c.weight*c.dy;
   }
   spec.tilt = MLRSyntheticTiltFromOffset( mx, my, MLR_SYN_IC2220_LATTICE.K );
   spec.amplitudes.filter.copies = copies.map( c => ( { dx: c.dx - mx, dy: c.dy - my, weight: c.weight,
                                                        phiDeg: c.phiDeg || 0 } ) );
   const star = MLROption( options, "star", null );
   if ( star !== null )
   {
      spec.star.x = star.x;
      spec.star.y = star.y;
   }
   if ( MLROption( options, "starless", false ) )
   {
      spec.star.halo = Object.assign( {}, spec.star.halo, { level: 0 } );
      spec.star.streaks = [];
   }
   const ew = MLROption( options, "latticeEdgeWidth", null );
   if ( ew !== null )
      spec.amplitudes.filter.latticeEdgeWidth = ew;
   return spec;
}

/*
 * A flip pair (design 4.8, 9.1): copies at x* + k1 q +/- t, the field part
 * k1 q radial from the framing centre (R14: radial to 3 px on IC2220). With
 * k1 0.07, |k1 q| is 112 px, close to the design's (-100, +50).
 */
var MLR_SYN_FLIP_K1 = 0.07;

function MLRSyntheticFlipCopies( star, t, shares )
{
   const fx = MLR_SYN_FLIP_K1*(star.x - (5832 - 1)/2);
   const fy = MLR_SYN_FLIP_K1*(star.y - (4375 - 1)/2);
   return [ { dx: fx + t.x, dy: fy + t.y, weight: shares[0] }, { dx: fx - t.x, dy: fy - t.y, weight: shares[1] } ];
}

function MLRSyntheticFlippedPierSidesSpec( variant )
{
   const s0 = { x: 1571.9, y: 3060.8 };
   switch ( variant )
   {
   case "mirror":
      {
         const c = { x: (5832 - 1)/2, y: (4375 - 1)/2 };
         return MLRSyntheticCopiesSpec( "flippedPierSidesMirror",
            "Flip pair, star at the framing centre: copies at x* +/- (60, -15) px, shares 0.55 : 0.45",
            MLRSyntheticFlipCopies( c, { x: 60, y: -15 }, [ 0.55, 0.45 ] ), { star: c } );
      }
   case "shares":
      return MLRSyntheticCopiesSpec( "flippedPierSidesShares",
         "Flip pair with shares 0.8 : 0.2: copies at x* + k1 q +/- (35, -9) px",
         MLRSyntheticFlipCopies( s0, { x: 35, y: -9 }, [ 0.8, 0.2 ] ), {} );
   case "starless":
      return MLRSyntheticCopiesSpec( "flippedPierSidesStarless",
         "The flip pair of flippedPierSides with the star's halo and streaks removed",
         MLRSyntheticFlipCopies( s0, { x: 35, y: -9 }, [ 0.55, 0.45 ] ), { starless: true } );
   default:
      return MLRSyntheticCopiesSpec( "flippedPierSides",
         "obstructedVanes with sharp edges and vane shadows as a flip pair: copies at x* + k1 q +/- t, t (35, -9) px, " +
         "k1 q radial (-94, +61) px, shares 0.55 : 0.45",
         MLRSyntheticFlipCopies( s0, { x: 35, y: -9 }, [ 0.55, 0.45 ] ), {} );
   }
}

/*
 * Re-seating (design 9.1): the lattice at two positions (33, 22) px apart,
 * shares 0.6 : 0.4, about a pattern centre (-140, +8) px from the star,
 * which puts the pair's midpoint about 70 px off the mirror line (a pair
 * whose midpoint lies on the line x* + k q has a flip pair's geometry).
 * Variants: three positions; 10 px apart.
 */
function MLRSyntheticReseatShiftSpec( variant )
{
   const o = { x: -140, y: 8 };
   switch ( variant )
   {
   case "three":
      return MLRSyntheticCopiesSpec( "reseatShiftThree",
         "Re-seating at three positions about (-140, +8) px: (-13, -9), (+20, +13), (-20, +30) px, shares 0.4 : 0.3 : 0.3",
         [ { dx: o.x - 13, dy: o.y - 9, weight: 0.4 }, { dx: o.x + 20, dy: o.y + 13, weight: 0.3 },
           { dx: o.x - 20, dy: o.y + 30, weight: 0.3 } ], {} );
   case "near":
      return MLRSyntheticCopiesSpec( "reseatShiftNear",
         "Re-seating by 10 px (an edge width, not copies) about (-140, +8) px, shares 0.6 : 0.4",
         [ { dx: o.x - 4, dy: o.y - 2.4, weight: 0.6 }, { dx: o.x + 6, dy: o.y + 3.6, weight: 0.4 } ], {} );
   default:
      return MLRSyntheticCopiesSpec( "reseatShift",
         "Re-seating: the lattice at two positions (33, 22) px apart about (-140, +8) px, shares 0.6 : 0.4, " +
         "off the mirror line",
         [ { dx: o.x - 13.2, dy: o.y - 8.8, weight: 0.6 }, { dx: o.x + 19.8, dy: o.y + 13.2, weight: 0.4 } ], {} );
   }
}

/*
 * A stacked master (R9, design 9.1): obstructedVanes as the mean of 12
 * copies whose pattern centres fill a disc of radius 40 px about its own
 * (a golden-angle spiral, so the scene needs no random draw).
 */
function MLRSyntheticStackedTiltSpec()
{
   const o = MLR_SYN_IC2220_LATTICE.offset;
   const copies = [];
   for ( let k = 0; k < 12; ++k )
   {
      const r = 40*Math.sqrt( (k + 0.5)/12 );
      const t = 2.399963229728653*k;
      copies.push( { dx: o.dx + r*Math.cos( t ), dy: o.dy + r*Math.sin( t ), weight: 1/12 } );
   }
   return MLRSyntheticCopiesSpec( "stackedTilt",
      "obstructedVanes as the mean of 12 copies whose pattern centres fill a disc of radius 40 px", copies, {} );
}

/*
 * The IC2220 master as R14 measured it: one lattice at three positions
 * (-172, +40), (-75, +30), (-90, +83) px from the star (97, 55 and 93 px
 * apart), weights 0.39, 0.29, 0.32, ramps of about 50 px, vane shadows,
 * each copy turned by the registration (0.45 degrees sd).
 */
function MLRSyntheticMasterTripleSpec()
{
   return MLRSyntheticCopiesSpec( "masterTriple",
      "R14's IC2220 master: three copies (-172, +40), (-75, +30), (-90, +83) px, weights 0.39 : 0.29 : 0.32, " +
      "50 px ramps, vane shadows, turned +0.55, -0.55, 0 degrees",
      [ { dx: -172, dy: 40, weight: 0.39, phiDeg: 0.55 }, { dx: -75, dy: 30, weight: 0.29, phiDeg: -0.55 },
        { dx: -90, dy: 83, weight: 0.32, phiDeg: 0 } ], { latticeEdgeWidth: 50 } );
}

/*
 * { a0, b0 } from a zero-order offset (px) and the plate constant K.
 */
// ----------------------------------------------------------------------------
// M9b pupil scenes (design revision 8.1, section 9.1)
// ----------------------------------------------------------------------------

/*
 * edgeTails (R10, R12): a contributed-like annular lattice (K 18830 px, s of
 * H-alpha, disc 1137.8 px, hole 617.2 px: epsilon 0.5425, vanes) whose
 * discs carry the tail of design 4.4 and uneven brightness (class gradients
 * +1 and -1); the star intact, no zero order. The steps are at discRadius
 * and epsilon discRadius. The tail is the one R12 measured on the
 * contributed subs, tau 0.5 and L 0.45 x the Fresnel scale (sqrt( s K ) =
 * 57.3 px here, so L 25.8 px, tau L 12.9 px); revision 8 had proposed tau
 * 0.25 and L 0.035 discRadius (39.8 px) before the measurement.
 */
function MLRSyntheticEdgeTailsSpec()
{
   const spec = MLRSyntheticTiltedCorelessSpec();
   const L = spec.reflectors[0].lattice;
   spec.name = "edgeTails";
   spec.description = "Contributed-like annular lattice whose disc edges carry a tail (tau 0.25, L 0.035 discRadius) " +
                      "and uneven brightness: steps at 1137.8 and 617.2 px (epsilon 0.5425), K 18830 px, star intact";
   spec.defaultScale = 8;
   delete spec.star.core;
   spec.fixedFieldStars = [];
   spec.reflectors[0].zeroOrder = false;
   L.discRadiusOverride = 1137.8;
   L.epsilon = 617.2/1137.8;
   L.edgeTail = 0.5;
   L.edgeTailLength = 0.45*Math.sqrt( 0.65628/3.76*2*35.4*1000/3.76 );
   spec.amplitudes.filter = { lattice: spec.amplitudes.filter.lattice, latticeEdgeWidth: 4 };
   return spec;
}

/*
 * The obliquity variants (R11, design 4.7): a scene whose lattice discs are
 * drawn with the cos^4 factor and no brightness gradient (g = 0).
 */
function MLRSyntheticObliquitySpec( spec, name )
{
   spec.name = name;
   spec.description = spec.description + "; discs drawn with the cos^4 factor and g = 0 (M9b obliquity variant)";
   for ( const r of spec.reflectors )
      if ( r.lattice !== null && r.lattice !== undefined && r.lattice !== false )
      {
         r.lattice.obliquity = true;
         r.lattice.gradient = 0;
      }
   return spec;
}

/*
 * tiltedReflector (R11, design 4.7): a contributed-like OIII lattice (K 18800
 * px, s 0.5007/3.76, disc 1153 px, epsilon 0.541, orders to 2) whose order
 * positions come from an exact ray trace of a reflector tilted 0.7 degrees
 * (MLRSyntheticTiltedLanding()), the chief ray normal to the sensor; the star
 * intact and measured; a 14000 px square frame, so both members of every
 * second-order pair are in it. Variants: "chiefRay", the same offset as an
 * oblique chief ray on an untilted reflector (the plate map, ray traced);
 * "oneSided", a 14000 x 7000 frame with the star 3200 px from its left
 * edge and only the classes (1,0) and (2,0) lit: the frame cuts the (-2,0)
 * member and holds neither (0,2) member, so no +/- pair beyond the first
 * orders is in it (the outermost detected radius is one-sided).
 */
function MLRSyntheticTiltedReflectorSpec( variant )
{
   const spec = MLRSyntheticTiltedCorelessSpec();
   const K = 18800;
   const s = 0.5007/3.76;
   const N = 8.27;
   const sky = spec.sky.level[0];
   const tilt = { tauRad: 0.7*Math.PI/180, azimuthDeg: -77 };
   spec.name = (variant === "chiefRay") ? "tiltedReflectorChiefRay" :
               ((variant === "oneSided") ? "tiltedReflectorOneSided" : "tiltedReflector");
   spec.description = "Contributed-like OIII lattice, K 18800 px, s 0.1332, orders to 2, disc 1153 px, epsilon 0.541, " +
                      ((variant === "chiefRay") ? "the offset of a 0.7 degree tilt as an oblique chief ray" :
                                                  "order positions ray-traced off a reflector tilted 0.7 degrees") +
                      ((variant === "oneSided") ? ", the frame cutting one member of the second-order pairs" : "");
   spec.defaultScale = 16;
   spec.width = 14000;
   spec.height = (variant === "oneSided") ? 7000 : 14000;
   delete spec.star.core;
   spec.fixedFieldStars = [];
   spec.star.x = (variant === "oneSided") ? 3200.4 : 7000.4;
   spec.star.y = (variant === "oneSided") ? 3500.6 : 7000.6;
   spec.instrument = { focalRatio: N, obstruction: 0.541 };
   const lattice = { S: MLRFirstOrderSpacing( K, s ), band: 0.005, maxOrder: 2, tiedTo: null,
                     discRadiusOverride: 1153, epsilon: 0.541,
                     vanes: { anglesDeg: [ 40.8, 130.65 ], width: 0.025, depth: 0.55, flank: 0.3 }, gradient: 0 };
   const offset = MLRSyntheticTiltedLanding( K, tilt, 0, 0 );
   if ( variant === "chiefRay" )
   {
      lattice.rayTilt = { tauRad: 0, azimuthDeg: 0 };
      spec.tilt = MLRSyntheticTiltFromOffset( offset.x, offset.y, K );
   }
   else
   {
      lattice.rayTilt = tilt;
      spec.tilt = { a0: 0, b0: 0 };
   }
   spec.reflectors = [ { id: "filter", kind: "filter", R0: K/(2*N), zeroOrder: false, source: "profile", hMm: 35.8, lattice } ];
   spec.amplitudes = { filter: { lattice: [ (variant === "oneSided") ? [ 0.02*sky, 0, 0.01*sky, 0, 0 ] :
                                                                       [ 0.02*sky, 0.012*sky, 0.01*sky, 0.008*sky, 0.006*sky ] ],
                                 latticeEdgeWidth: 4 } };
   return spec;
}

function MLRSyntheticTiltFromOffset( dx, dy, K )
{
   const t = MLRTiltFromOffset( dx, dy, K );
   return { a0: t.a, b0: t.b };
}

/*
 * The reduced scale a standard scene uses unless options.scale says
 * otherwise (8 for the window-class and IC2220 frames, 1 for the cropped
 * cover-glass frame).
 */
function MLRSyntheticDefaultScale( name )
{
   return MLRSyntheticSceneSpec( name ).scale;
}

/*
 * The spec of a standard scene. options: seed (1), scale (the scene's
 * default), mismatch (see MLRSyntheticMismatchOptions()), keepLayers (true).
 */
function MLRSyntheticSceneSpec( name, options )
{
   let spec;
   switch ( name )
   {
   case "window":
      spec = MLRSyntheticWindowSpec();
      break;
   case "obstructed":
      spec = MLRSyntheticObstructedVariant( MLRSyntheticObstructedSpec(), options );
      break;
   case "coverGlass":
      spec = MLRSyntheticCoverGlassSpec();
      break;
   case "null":
      spec = MLRSyntheticNullVariant( MLRSyntheticNullSpec(), options );
      break;
   case "subThreshold":
      spec = MLRSyntheticSubThresholdSpec();
      break;
   case "obstructedVanes":
      spec = MLRSyntheticObstructedVanesVariant( MLRSyntheticObstructedVanesSpec(), options );
      break;
   case "evenOrders":
      spec = MLRSyntheticEvenOrdersSpec();
      break;
   case "offFrame":
      spec = MLRSyntheticOffFrameSpec();
      break;
   case "starless":
      spec = MLRSyntheticStarlessSpec();
      break;
   case "twoSources":
      spec = MLRSyntheticTwoSourcesSpec();
      break;
   case "tiltedCoreless":
      spec = MLRSyntheticTiltedCorelessVariant( MLRSyntheticTiltedCorelessSpec(), options );
      break;
   case "windowGhost":
      spec = MLRSyntheticWindowGhostSpec();
      break;
   case "ghostDonut":
      spec = MLRSyntheticGhostDonutSpec();
      break;
   case "haloShoulder":
      spec = MLRSyntheticHaloShoulderSpec();
      break;
   case "ghostNoLattice":
      spec = MLRSyntheticGhostNoLatticeSpec();
      break;
   case "twoSurfaces":
      spec = MLRSyntheticTwoSurfacesSpec();
      break;
   case "twoSurfacesLattice":
      spec = MLRSyntheticTwoSurfacesLatticeSpec();
      break;
   case "twoSurfacesTilted":
      spec = MLRSyntheticTwoSurfacesTiltedSpec();
      break;
   case "haloCurved":
      spec = MLRSyntheticHaloCurvedSpec();
      break;
   case "haloCurvedBlob":
      spec = MLRSyntheticHaloCurvedBlobSpec();
      break;
   case "starlessMaster":
      spec = MLRSyntheticStarlessMasterSpec( false );
      if ( MLROption( options, "warp", false ) )
         spec.warp = { rms: 10 };
      break;
   case "starlessMasterStar":
      spec = MLRSyntheticStarlessMasterSpec( true );
      break;
   case "tiltWide":
      spec = MLRSyntheticTiltWideSpec();
      break;
   case "singleSub":
      spec = MLRSyntheticSingleSubSpec( false );
      break;
   case "singleSubCalibrated":
      spec = MLRSyntheticSingleSubSpec( true );
      break;
   case "shiftedSub":
      spec = MLRSyntheticShiftedSubSpec( options );
      break;
   case "faintSub":
      spec = MLRSyntheticFaintSubSpec( options );
      break;
   case "edgeTails":
      spec = MLRSyntheticEdgeTailsSpec();
      break;
   case "windowObliquity":
      spec = MLRSyntheticObliquitySpec( MLRSyntheticWindowSpec(), "windowObliquity" );
      break;
   case "obstructedVanesObliquity":
      spec = MLRSyntheticObliquitySpec( MLRSyntheticObstructedVanesSpec(), "obstructedVanesObliquity" );
      break;
   case "tiltedReflector":
      spec = MLRSyntheticTiltedReflectorSpec( "tilted" );
      break;
   case "tiltedReflectorChiefRay":
      spec = MLRSyntheticTiltedReflectorSpec( "chiefRay" );
      break;
   case "tiltedReflectorOneSided":
      spec = MLRSyntheticTiltedReflectorSpec( "oneSided" );
      break;
   case "kappaBarrel":
   case "kappaBarrelTwoRadii":
   case "kappaBarrelZero":
   case "kappaBarrelBroadband":
      spec = MLRSyntheticKappaBarrelSpec( name );
      break;
   case "kappaBarrelFive":
   case "kappaBarrelFiveZero":
      spec = MLRSyntheticKappaBarrelFiveSpec( name );
      break;
   case "secondLatticeNear":
   case "secondLatticeNearStrong":
      spec = MLRSyntheticSecondLatticeNearSpec( name );
      break;
   case "stackedTilt":
      spec = MLRSyntheticStackedTiltSpec();
      break;
   case "flippedPierSides":
      spec = MLRSyntheticFlippedPierSidesSpec( "" );
      break;
   case "flippedPierSidesMirror":
      spec = MLRSyntheticFlippedPierSidesSpec( "mirror" );
      break;
   case "flippedPierSidesShares":
      spec = MLRSyntheticFlippedPierSidesSpec( "shares" );
      break;
   case "flippedPierSidesStarless":
      spec = MLRSyntheticFlippedPierSidesSpec( "starless" );
      break;
   case "reseatShift":
      spec = MLRSyntheticReseatShiftSpec( "" );
      break;
   case "reseatShiftThree":
      spec = MLRSyntheticReseatShiftSpec( "three" );
      break;
   case "reseatShiftNear":
      spec = MLRSyntheticReseatShiftSpec( "near" );
      break;
   case "masterTriple":
      spec = MLRSyntheticMasterTripleSpec();
      break;
   case "fresnelVanes":
   case "fresnelCentred":
      spec = MLRSyntheticFresnelVanesSpec( name, MLROption( options, "seed", 1 ), MLROption( options, "brightness", 1 ) );
      break;
   default:
      throw new Error( "MLRSyntheticSceneSpec(): unknown scene " + name + "; known: " + MLR_SYNTHETIC_SCENE_NAMES.join( ", " ) );
   }
   spec.seed = MLROption( options, "seed", 1 );
   spec.scale = MLROption( options, "scale", spec.defaultScale );
   spec.mismatch = MLROption( options, "mismatch", null );
   spec.keepLayers = MLROption( options, "keepLayers", true );
   return spec;
}

/*
 * Builds a standard scene: MLRSyntheticScene( MLRSyntheticSceneSpec( name,
 * options ) ).
 */
function MLRStandardScene( name, options )
{
   // M11e: darkRing is drawn by the renderer itself (MLRSyntheticDarkRingScene())
   if ( name === "darkRing" )
      return MLRSyntheticDarkRingScene( options );
   return MLRSyntheticScene( MLRSyntheticSceneSpec( name, options ) );
}

/*
 * M11e (design 9.1, revision 8.13): the scene darkRing, for the background
 * floor of design 7.27. A 1024 x 768 frame of flat sky with seeded noise,
 * correlated as a registered master's (white noise smoothed by [ 1 4 1 ]/6
 * each way, scaled to sigma: neighbour differences 0.75 sigma x sqrt( 2 )),
 * and one lattice of obstructed discs (K 4000 px, first-order spacing 900
 * px, disc radius 320 px, hole 0.4, edge 40 px, orders to 1) whose pattern
 * centre and source lie 900 px left of the frame's middle, so that its
 * (1,0) disc is the one in the frame, centred at (512, 384). The truth is
 * drawn by the renderer with the disc radius times truthScale (0.97: 0.03
 * radii smaller than the model draws), so the correction with the model
 * (truth.lattice, at amount 1) leaves a dark ring 0.3 sigma under the sky
 * and about 40 px wide just inside the model's edge (and a bright one at
 * the hole). The amplitude is 1.25 sigma.
 *
 * options: seed (1), truthScale (0.97; 1: the model is exact), ramp (false;
 * true: a sky gradient of 2 sigma across the pattern, left dark, right
 * bright: a ramp over the middle 320 px of the disc, flat on either side,
 * so the ring's left and right parts lie on flat sky as dark and as bright
 * as the clean sky beside them), colour (false; true: three channels
 * of different sky levels, the lattice in the first only, as an RGGB
 * master's red-only lattice), pair (M11f, design 9.1, revision 8.14:
 * false; true: two discs of different classes, orders (2,0) and (3,0) of a
 * lattice whose first-order sine puts them 500 px apart, centred at (600,
 * 384) and (1100, 384) in a 1536 x 768 frame; the plate map stretches them
 * radially, so they overlap over about 220 px at half height; both truths
 * 0.03 radii smaller; the sky under the second 0.3 sigma brighter, ramped
 * across the overlap; the other orders of the two classes lie outside the
 * frame and the other classes have no amplitude).
 *
 * Returns { name, seed, width, height, channelCount, composite: [
 * Float32Array ], clean, truth: { lattice (the model, an accepted MLRLattice
 * of source S1), layer (the truth's discs at unit height), sigma, sky: [
 * level ], ramp, amplitude, centre: { x, y }, radius, epsilon, edgeWidth,
 * truthScale, pair, centres (pair: the two discs' centres), overlap (pair:
 * [ x0, x1 ] of the overlap at half height on the centres' row) } } and skyAt(
 * c, x ) (the sky of channel c at column x).
 */
function MLRSyntheticDarkRingScene( options )
{
   const seed = MLROption( options, "seed", 1 );
   const truthScale = MLROption( options, "truthScale", 0.97 );
   const ramp = MLROption( options, "ramp", false ) === true;
   const colour = MLROption( options, "colour", false ) === true;
   const pair = MLROption( options, "pair", false ) === true;
   const W = pair ? 1536 : 1024;
   const H = 768;
   const nc = colour ? 3 : 1;
   const sigma = 1e-4;
   const sky = colour ? [ 5e-3, 7e-3, 6e-3 ] : [ 5e-3 ];
   const R = 320;
   const cx = 512;
   const cy = 384;
   const S = 900;
   const K = 4000;
   const edge = 40;
   const amplitude = 1.25*sigma;
   let lattice = {
      id: "L1", K, s: MLRGratingSineFromSpacing( S, K ), discRadius: R, epsilon: 0.4, vanes: null, gradient: 0, band: 0,
      bandShape: "gaussian", phi: 0, maxOrder: 1, edgeWidth: edge,
      patternCentre: { x: cx - S, y: cy }, star: { x: cx - S, y: cy, rCore: 0 },
      accepted: true, enabled: true, sourceId: "S1", z: 20,
      perChannel: [ { channel: 0, amplitudes: Float64Array.from( [ amplitude, amplitude ] ), accepted: true, z: 20 } ]
   };
   // M11f: the pair, orders (2,0) and (3,0) 500 px apart (the plate map is
   // not linear in the order: the sine is found by bisection)
   let centres = null;
   let overlap = null;
   if ( pair )
   {
      const gap = 500;
      let lo = 0.001;
      let hi = 0.3;
      for ( let it = 0; it < 80; ++it )
      {
         const s = 0.5*(lo + hi);
         if ( MLRPlateMap( 3*s, 0, K ).x - MLRPlateMap( 2*s, 0, K ).x > gap )
            hi = s;
         else
            lo = s;
      }
      const s = 0.5*(lo + hi);
      const x0 = 600 - MLRPlateMap( 2*s, 0, K ).x;
      const amplitudes = new Float64Array( MLROrderClasses( 3 ).length );
      amplitudes[MLRClassIndex( 2, 0 )] = amplitude;
      amplitudes[MLRClassIndex( 3, 0 )] = amplitude;
      lattice = Object.assign( {}, lattice, { s, maxOrder: 3, patternCentre: { x: x0, y: cy }, star: { x: x0, y: cy, rCore: 0 },
                                              perChannel: [ { channel: 0, amplitudes, accepted: true, z: 20 } ] } );
      centres = [ { x: 600, y: cy }, { x: 600 + gap, y: cy } ];
      // the overlap along the row through the centres, at half height of the
      // model: from the second disc's left edge to the first's right edge
      // (the plate map stretches the outer orders radially: about 220 px)
      const g = MLRLatticeGeometry( lattice );
      const at = MLRStarForPatternCentre( x0, cy, x0, cy, K );
      const rowTile = MLRNewTile( 0, cy, W, 1, 1 );
      const Edges = m =>
      {
         const row = new Float32Array( W );
         MLRRenderOrder( rowTile, at, g, m, 0, { out: row, edgeWidth: edge, weight: 1 } );
         let a = -1;
         let b = -1;
         for ( let x = 0; x < W; ++x )
            if ( row[x] >= 0.5 )
            {
               if ( a < 0 )
                  a = x;
               b = x;
            }
         return [ a, b ];
      };
      overlap = [ Edges( 3 )[0], Edges( 2 )[1] ];
   }
   // the truth: the same lattice, its discs truthScale times the radius
   const tile = MLRNewTile( 0, 0, W, H, 1 );
   const geometry = MLRLatticeGeometry( Object.assign( {}, lattice, { discRadius: R*truthScale } ) );
   const star = MLRStarForPatternCentre( lattice.star.x, lattice.star.y, lattice.patternCentre.x, lattice.patternCentre.y, K );
   const layer = new Float32Array( W*H );
   const classes = MLROrderClasses( lattice.maxOrder );
   for ( let j = 0; j < classes.length; ++j )
      if ( lattice.perChannel[0].amplitudes[j] > 0 )
         for ( const [ m, n ] of classes[j].orders )
            MLRRenderOrder( tile, star, geometry, m, n, { out: layer, edgeWidth: edge, weight: 1 } );
   const SkyAt = ( c, x ) => sky[c] + (ramp ? 2*sigma*(Math.min( Math.max( (x - (cx - R/2))/R, 0 ), 1 ) - 0.5) : 0) +
                             (pair ? 0.3*sigma*Math.min( Math.max( (x - overlap[0])/(overlap[1] - overlap[0]), 0 ), 1 ) : 0);
   // noise: white, smoothed by [ 1 4 1 ]/6 each way (its sigma is half the
   // white noise's), scaled to sigma
   const k = [ 1/6, 4/6, 1/6 ];
   const clean = [];
   const composite = [];
   for ( let c = 0; c < nc; ++c )
   {
      const rng = MLRSyntheticRandom( seed, 21 + c );
      const WW = W + 2;
      const white = new Float64Array( WW*(H + 2) );
      for ( let q = 0; q < white.length; ++q )
         white[q] = rng.gaussian();
      const across = new Float64Array( W*(H + 2) );
      for ( let y = 0; y < H + 2; ++y )
         for ( let x = 0; x < W; ++x )
         {
            const p = y*WW + x;
            across[y*W + x] = k[0]*white[p] + k[1]*white[p + 1] + k[2]*white[p + 2];
         }
      const cl = new Float32Array( W*H );
      const co = new Float32Array( W*H );
      const scale = sigma/0.5;
      for ( let y = 0; y < H; ++y )
         for ( let x = 0; x < W; ++x )
         {
            const p = y*W + x;
            const n = k[0]*across[p] + k[1]*across[p + W] + k[2]*across[p + 2*W];
            cl[p] = SkyAt( c, x ) + scale*n;
            co[p] = (c === 0) ? cl[p] + amplitude*layer[p] : cl[p];
         }
      clean.push( cl );
      composite.push( co );
   }
   return {
      name: "darkRing", seed, width: W, height: H, channelCount: nc, clean, composite,
      truth: { lattice, layer, sigma, sky, ramp, amplitude, centre: (centres !== null) ? centres[0] : { x: cx, y: cy }, radius: R,
               epsilon: 0.4, edgeWidth: edge, truthScale, pair, centres, overlap },
      skyAt: SkyAt
   };
}

/*
 * M11d (design 9.1, revision 8.12): a scene for the interior stage alone
 * (MLRFitInterior()), drawn on the stage's own grid: one accepted lattice
 * (K 5000, s 0.16, phi 0.1, disc 300 px, hole 0.3, ramp gradient 0.4)
 * about a star at the middle of a 3600 x 2800 frame, at factor 4 (a 900 x
 * 700 grid), on a flat sky with Gaussian noise. The truth of each order is
 * drawn by the renderer from its own template, edge, alignment and
 * brightness by sector; the lattice handed to the stage carries the fitted
 * values (spec.edgeWidth, no template, no alignment).
 *
 * spec (all optional):
 *    seed (1), maxOrder (1: first orders and diagonals), amplitude (1, per
 *    class), sky (0.5), noise (0.02: sigma per grid cell), warped (true:
 *    the stage's flags warped and registered), edgeWidth (4 px: the fitted
 *    edge), epsilon (0.3), truthEdgeWidth (the truth's; default edgeWidth),
 *    truthTail ({ tau, L } of the truth's edge, or null),
 *    template( m, n ) (the truth's template of an order, or null: the ramp),
 *    align( m, n ) (the truth's edge alignment { tx, ty, outer, hole }, or
 *    null), sector( m, n, phi ) (the truth's brightness factor at the image
 *    azimuth phi (radians) about the disc's centre; default 1),
 *    M11d phase B: factor( m, n, dx, dy ) (a further brightness factor at
 *    the offset ( dx, dy ) px from the disc's centre; default 1), copies
 *    ([ { dx, dy, weight } ]: the truth drawn at these star offsets with
 *    these weights, as a master that sums positions; default one copy at
 *    0), skyAt( x, y ) (sky added at the full-resolution point (x, y) of
 *    a cell's centre; default none), gridFactor (4, or 2: a 1800 x 1400
 *    grid, for measurements in bins finer than 4 px cells allow), starAt
 *    ({ x, y }: the star elsewhere than the middle of the frame)
 * Returns { maps, sources, lattices, flags, tile, star, sky, lattice (the
 * fitted lattice, also lattices[0]), truth: { data (the lattice alone, on
 * the grid), sky (what skyAt added, or null) } }.
 */
function MLRSyntheticStageScene( spec )
{
   const s = spec || {};
   const f = (s.gridFactor === 2) ? 2 : 4;
   const W = 3600/f;
   const H = 2800/f;
   const n = W*H;
   const tile = MLRNewTile( 0, 0, W, H, f );
   const star = (s.starAt !== undefined && s.starAt !== null) ? { x: s.starAt.x, y: s.starAt.y, a0: 0, b0: 0 } :
                { x: 1800, y: 1400, a0: 0, b0: 0 };
   const maxOrder = (s.maxOrder > 0) ? s.maxOrder : 1;
   const classes = MLROrderClasses( maxOrder );
   const amplitude = (s.amplitude !== undefined) ? s.amplitude : 1;
   const edgeWidth = (s.edgeWidth !== undefined) ? s.edgeWidth : 4;
   const lattice = { id: "L1", sourceId: "S1", K: 5000, s: 0.16, discRadius: 300,
                     epsilon: (s.epsilon !== undefined) ? s.epsilon : 0.3, phi: 0.1, maxOrder, gradient: 0.4, edgeWidth,
                     star: { x: star.x, y: star.y, rCore: 0 }, patternCentre: { x: star.x, y: star.y }, accepted: true,
                     vanes: null, interior: null,
                     perChannel: [ { channel: 0, amplitudes: Float64Array.from( classes, () => amplitude ), accepted: true } ] };
   // the truth, order by order
   const lat = new Float64Array( n );
   const scratch = new Float32Array( n );
   const truthEdge = (s.truthEdgeWidth !== undefined) ? s.truthEdgeWidth : edgeWidth;
   const tail = (s.truthTail !== undefined && s.truthTail !== null) ? s.truthTail : null;
   const copies = (Array.isArray( s.copies ) && s.copies.length > 0) ? s.copies : [ { dx: 0, dy: 0, weight: 1 } ];
   for ( const cl of classes )
      for ( const [ m, k ] of cl.orders )
         for ( const cp of copies )
         {
            const at = (cp.dx !== 0 || cp.dy !== 0) ? { x: star.x + cp.dx, y: star.y + cp.dy, a0: 0, b0: 0 } : star;
            const cw = (cp.weight !== undefined) ? cp.weight : 1;
            const tpl = (typeof s.template === "function") ? s.template( m, k ) : null;
            const al = (typeof s.align === "function") ? s.align( m, k ) : null;
            const interior = {};
            if ( tpl !== null && tpl !== undefined )
            {
               interior.orders = {};
               interior.orders[m + "," + k] = tpl;
            }
            if ( al !== null && al !== undefined )
            {
               interior.align = {};
               interior.align[m + "," + k] = al;
               if ( interior.orders === undefined )
                  interior.orders = {};
            }
            const L = Object.assign( {}, lattice, { edgeWidth: truthEdge, interior: (interior.orders !== undefined) ? interior : null } );
            if ( tail !== null )
            {
               L.edgeTail = tail.tau;
               L.edgeTailLength = tail.L;
            }
            const g = MLRLatticeGeometry( L );
            const ranges = [];
            MLRRenderOrder( tile, at, g, m, k, { out: scratch, edgeWidth: g.edgeWidth, ranges } );
            const o = MLROrderDirection( m, k, g.s, 0, 0, g.phi );
            const z = Math.sqrt( Math.max( 1e-9, 1 - o.a*o.a - o.b*o.b ) );
            const cx = at.x + g.K*o.a/z + ((al !== null && al !== undefined) ? al.tx : 0);
            const cy = at.y + g.K*o.b/z + ((al !== null && al !== undefined) ? al.ty : 0);
            for ( const r of ranges )
               for ( let j = r.j0; j <= r.j1; ++j )
                  for ( let i = r.i0; i <= r.i1; ++i )
                  {
                     const q = j*W + i;
                     const v = scratch[q];
                     if ( v === 0 )
                        continue;
                     scratch[q] = 0;
                     let factor = 1;
                     if ( typeof s.sector === "function" )
                        factor = s.sector( m, k, Math.atan2( MLRTileCentre( 0, j, f ) - cy, MLRTileCentre( 0, i, f ) - cx ) );
                     if ( typeof s.factor === "function" )
                        factor *= s.factor( m, k, MLRTileCentre( 0, i, f ) - cx, MLRTileCentre( 0, j, f ) - cy );
                     if ( cw !== 1 )
                        factor *= cw;
                     lat[q] += amplitude*v*factor;
                  }
         }
   const sky = (s.sky !== undefined) ? s.sky : 0.5;
   const sigma = (s.noise !== undefined) ? s.noise : 0.02;
   const rng = MLRSyntheticRandom( (s.seed !== undefined) ? s.seed : 1, MLR_SYN_STREAM_NOISE + 31 );
   const data = new Float32Array( n );
   for ( let q = 0; q < n; ++q )
      data[q] = sky + lat[q] + ((sigma > 0) ? rng.gaussian( 0, sigma ) : 0);
   let extra = null;
   if ( typeof s.skyAt === "function" )
   {
      extra = new Float64Array( n );
      for ( let j = 0; j < H; ++j )
         for ( let i = 0; i < W; ++i )
         {
            extra[j*W + i] = s.skyAt( MLRTileCentre( 0, i, f ), MLRTileCentre( 0, j, f ) );
            data[j*W + i] += extra[j*W + i];
         }
   }
   const maps = { factor: f, width: W, height: H, fullWidth: W*f, fullHeight: H*f, channels: 1, mean: [ data ], suppressed: null };
   const sources = [ { id: "S1", x: star.x, y: star.y, rCore: 0, lattices: [ lattice ], ghosts: [], halo: null } ];
   const flags = (s.warped === false) ? null : { warped: true, registered: true };
   return { maps, sources, lattices: [ lattice ], lattice, flags, tile, star, sky, truth: { data: lat, sky: extra } };
}

#endif   // __MLRSynthetic_js

// ----------------------------------------------------------------------------
// EOF MLRSynthetic.js - Released 2026-12-29
