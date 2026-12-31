// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRAdjust.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.37
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The controls of design section 7.14 (milestone M9, revision 7, D17): every
 * control is a plain number in an MLRAdjust object, validated here, with a
 * JSON form for instance parameters (design 6.4). All of them act after the
 * fit, on how the fitted model is rendered and combined; none changes a
 * fitted value in place, so Reset returns to the fit.
 *
 *    adjust   = MLRNewAdjust( fields )             validated, defaults filled
 *    text     = MLRAdjustToJSON( adjust )          stable key order
 *    adjust   = MLRAdjustFromJSON( text )
 *    lattice' = MLRAdjustLattice( lattice, adjust, sourceId )
 *    ghost'   = MLRAdjustGhostChannel( ghost, c, adjust, sourceId )
 *
 *    latticeAmount, ghostAmount   -10 ... 10, 1    the layers' multipliers (owner,
 *                                  2026-11-30: -1 ... 2 was too narrow)
 *    softenEdges, ghostSoftenEdges 0 ... 0.25, 0   a feather, as a fraction of
 *                                  each disc's on-axis outer radius, added in
 *                                  quadrature to the fitted edge width
 *    discScale                     0.80 ... 1.25, 1  lattice disc radius (the
 *                                  hole follows: epsilon is a ratio)
 *    edgeShift                     -0.10 ... 0.10, 0  (owner, 2026-12-01)
 *                                  every lattice disc edge moved by this
 *                                  fraction of the on-axis disc radius,
 *                                  away from the disc's centre (above 0) or
 *                                  towards it: the outer edge and the
 *                                  hole's edge by the same distance; with
 *                                  softenEdges, which sets how gradual an
 *                                  edge is, it sets where the edge is. In
 *                                  the JSON only when not 0
 *    holeScale                     0.80 ... 1.25, 1  epsilon of the lattice
 *                                  and the ghost (clamped to 0 ... 0.95)
 *    ghostScale                    0.80 ... 1.25, 1  every ghost radius
 *    distortion                    -1 ... 1, 0     kappa = kappa_fit + 0.25 x
 *                                  distortion (lattice only)
 *    ghostGradient                 -0.5 ... 0.5, 0  added to every selected
 *                                  ghost edge's gR (clamped to +/- 1)
 *    vaneStrength                  0 ... 2, 1      M10d (design 7.14, D46): the
 *                                  support-vane shadows' depth and flank
 *                                  times this (depth to 1, flank to 0.6);
 *                                  0 models no shadow
 *    vaneWidth                     0.5 ... 2, 1    their width times this
 *                                  (kept within 0.005 ... 0.12)
 *    vaneAngle                     -90 ... 90, 0   degrees added to every vane
 *                                  angle (positive from +x towards +y; D295,
 *                                  design 7.40: to 90, for a camera turned on
 *                                  the telescope since the profile was
 *                                  saved); the three act on the lattice and the ghosts
 *                                  alike, and are in the JSON only when not
 *                                  at their defaults
 *    vaneMoveX, vaneMoveY          -200 ... 200, 0  D292 (design 7.39): the
 *                                  shadows moved against the discs by this
 *                                  many image px (right, down), added to the
 *                                  fitted shift; as the three above
 *    interior                      0 or 1, 1       M10b: 1 draws the interior
 *                                  templates where the fit made them, 0 the
 *                                  M9b ramp ("Interior: fitted pattern /
 *                                  ramp")
 *    ownRings                      0 or 1, 0       M11d (design 7.26, D113): 1
 *                                  draws each reflection's own rings where
 *                                  the fit kept a table for that disc
 *                                  ("Rings: each reflection's own"); with
 *                                  interior 0 nothing of them is drawn. In
 *                                  the JSON only when 1
 *    nudges                        { sourceId: { all: [dx, dy], lattice:
 *                                  [dx, dy], ghost: [dx, dy], source:
 *                                  [dx, dy] } }, image px; "source" (M9b)
 *                                  places the source marker alone: the
 *                                  reported position moves (method user)
 *                                  and no layer is rendered again
 *    forced                        [ [ x, y ] ] R17 (D43, [Enable]): the
 *                                  star positions (image px) of candidate
 *                                  lattices removed although they were not
 *                                  accepted (MLRPipelineApplyForced());
 *                                  in the JSON only when not empty
 *    off                           D357 ([Disable]): the like positions of
 *                                  added stars and drawn or forced patterns
 *                                  that are listed but not removed; a source
 *                                  the tool found by itself is in "deleted"
 *    reflections                   M10c (design 7.20, D36 to D40): per
 *                                  reflection (a lattice order "m,n", a
 *                                  second surface's "2:m,n", a removed
 *                                  ghost "G<R>") of a source, the fields
 *                                  that differ from their defaults: amount
 *                                  (0 ... 3, 1), slope (-1 ... 1; below 0
 *                                  the other way, owner 2026-12-01) and
 *                                  slopeAngle (0 ... <360), bowl (-0.5 ...
 *                                  0.5), saddle (0 ... 0.5) and saddleAngle
 *                                  (0 ... <180), nudge [ dx, dy ] (+/- 100
 *                                  px), floor (-1 ... 1, 0; M11f, design
 *                                  7.27, D128: added to the background
 *                                  floor's level under this reflection),
 *                                  vane (0 ... 2, 1; M11j, design 7.30,
 *                                  D160: a factor on this reflection's
 *                                  vane shadows, on top of vaneStrength),
 *                                  M11n (design 7.31, D187 to D192): rim
 *                                  (-1 ... 1, 0: more or less removed in a
 *                                  band on the outer edge), edge (-0.15 ...
 *                                  0.15, 0: the outer edge moved, in disc
 *                                  radii; D309: 0.05 before), soft (0 ...
 *                                  0.10, 0: the edges' width, in disc radii,
 *                                  in quadrature), holeSize (-0.15 ... 0.15,
 *                                  0; D309, design 7.45: the hole's edge
 *                                  moved in or out, in disc radii),
 *                                  hole [ dx, dy ] (+/- 60 px: the hole
 *                                  moved inside the disc),
 *                                  by { amount, slope, shape, nudge, vane
 *                                  (M11l, D179), edges (M11o, D202):
 *                                  "hand" | "suggested"; floor: "hand" },
 *                                  off (0 or 1, 0; D368, design 7.75:
 *                                  disabled, nothing of it is removed; its
 *                                  other values are kept for when it is
 *                                  enabled again), on (0 or 1, 0; D369: a
 *                                  ghost removed although ghosts is 0).
 *                                  Sparse: defaults are not stored; in the
 *                                  JSON only when not empty
 *    ghostEdges                    { sourceId: [ radii ] } which measured
 *                                  edges are removed (absent: automatic)
 *    centre                        M11m (design 7.31, D185): the box
 *                                  "Centre reflection", { sourceId: 0 or 1 }:
 *                                  1 removes the pattern's own zero order
 *                                  (forced; drawn at the brightest class's
 *                                  amplitude when not measured), 0 leaves
 *                                  it; absent: automatic. Sparse; in the
 *                                  JSON only when not empty; ghostEdges for
 *                                  the source overrides it
 *    floor                         M11e (design 7.27, D125): the background
 *                                  floor, { area: [ x0, y0, x1, y1 ] (image
 *                                  px, x1 > x0, y1 > y0), on (0 or 1, 1),
 *                                  offset (-1 ... 1, -0.10: the level in
 *                                  units of the area's noise), follow (0 or
 *                                  1, 1: Follow the background, the owner's
 *                                  ruling on question 46) }. Absent until an
 *                                  area is drawn, so every earlier JSON
 *                                  keeps its text; written last. A key of
 *                                  its own (D127): a reflection's entry
 *                                  carries its own value beside it (M11f,
 *                                  reflections.floor)
 *    handVanes                     D286 (owner, 2026-12-24): the support
 *                                  vanes drawn by hand, [ a ] or [ a, b ],
 *                                  degrees in 0 ... <180 (positive from +x
 *                                  towards +y), in place of the fitted ones
 *                                  on every lattice and every ghost with a
 *                                  hole; the depth and width are the fitted
 *                                  ones where shadows were fitted, else
 *                                  MLR_ADJUST_HAND_VANES; the three vane
 *                                  controls act on top. Absent: the fitted
 *                                  vanes; in the JSON only when present
 *    ghosts                        D369 (design 7.76; owner, 2026-12-27): 0:
 *                                  Ghost correction is off, every reflection
 *                                  around a star stays in the image (listed
 *                                  and outlined; one can be enabled, its
 *                                  entry's on). Absent: they are removed, as
 *                                  before; the window writes the 0
 *
 * A control at its default leaves the fitted object unchanged (the same
 * object is returned), so untouched controls reproduce revision 6 bit for
 * bit.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRAdjust_js
#define __MLRAdjust_js

#include "MLRNumerics.js"
#include "MLRForwardModel.js"
#include "MLRRenderer.js"

#define MLR_ADJUST_KAPPA_RANGE    0.25     // distortion +/- 1 is kappa +/- 0.25
#define MLR_ADJUST_STALE_PX       2        // a nudge beyond max( 2 px, 0.5 % of R ) marks the amplitudes stale
#define MLR_ADJUST_STALE_FRACTION 0.005

var MLR_ADJUST_RANGES = {
   latticeAmount:    [ -10, 10, 1 ],
   ghostAmount:      [ -10, 10, 1 ],
   softenEdges:      [ 0, 0.25, 0 ],
   ghostSoftenEdges: [ 0, 0.25, 0 ],
   discScale:        [ 0.80, 1.25, 1 ],
   edgeShift:        [ -0.10, 0.10, 0 ],
   holeScale:        [ 0.80, 1.25, 1 ],
   ghostScale:       [ 0.80, 1.25, 1 ],
   distortion:       [ -1, 1, 0 ],
   ghostGradient:    [ -0.5, 0.5, 0 ],
   interior:         [ 0, 1, 1 ],
   vaneStrength:     [ 0, 2, 1 ],
   vaneWidth:        [ 0.5, 2, 1 ],
   vaneAngle:        [ -90, 90, 0 ],
   vaneMoveX:        [ -200, 200, 0 ],
   vaneMoveY:        [ -200, 200, 0 ],
   ownRings:         [ 0, 1, 0 ]
};

// M10d: the vane controls, written to the JSON only when not at their
// defaults, so that every earlier setting keeps its exact text
var MLR_ADJUST_VANE_KEYS = [ "vaneStrength", "vaneWidth", "vaneAngle", "vaneMoveX", "vaneMoveY" ];
// the controls written to the JSON only when not at their defaults: the
// vane controls and the edge shift (owner, 2026-12-01)
var MLR_ADJUST_SPARSE_KEYS = MLR_ADJUST_VANE_KEYS.concat( [ "edgeShift", "ownRings" ] );
#define MLR_ADJUST_VANE_WIDTH_MIN  0.005
#define MLR_ADJUST_VANE_WIDTH_MAX  0.12
#define MLR_ADJUST_VANE_FLANK_MAX  0.6
#define MLR_ADJUST_VANE_STALE_DEG  1      // a trim beyond 1 degree ...
#define MLR_ADJUST_VANE_STALE_WIDTH 1.3   // ... or a width beyond 1.3 times marks the amplitudes stale

// D286: vanes drawn by hand where none were fitted: the fit's own seed
// width, depth and flank (MLRLatticeFit.js, R19)
var MLR_ADJUST_HAND_VANES = { width: 0.025, depth: 0.5, flank: 0.15, blur: 0 };
#define MLR_ADJUST_HAND_VANES_MAX  2      // lines through the middle: two make a cross of four vanes
#define MLR_ADJUST_HAND_VANES_APART 5     // degrees between two of them, at least

var MLR_ADJUST_NUDGE_PARTS = [ "all", "lattice", "ghost", "source" ];

// M10c: the fields of one reflection, [ min, max (inclusive or, for an
// angle, exclusive), default ], in the order of the JSON form, and the
// group of each in "by"
var MLR_REFLECTION_FIELDS = {
   amount:      [ 0, 3, 1 ],
   slope:       [ -1, 1, 0 ],
   slopeAngle:  [ 0, 360, 0 ],
   bowl:        [ -0.5, 0.5, 0 ],
   saddle:      [ 0, 0.5, 0 ],
   saddleAngle: [ 0, 180, 0 ],
   // M11f (design 7.27, D128): added to the background floor's level under
   // this reflection, in units of the area's noise; set by hand only
   floor:       [ -1, 1, 0 ],
   // M11j (design 7.30, D160): a factor on this reflection's vane shadows,
   // on top of Adjust's vaneStrength; M11l (D179): by hand or suggested
   vane:        [ 0, 2, 1 ],
   // M11n (design 7.31, D188 to D190): the edge controls: the rim band's
   // strength, the outer edge moved and the edges' extra width, both in disc
   // radii (with hole, an [ dx, dy ] like nudge); by hand or, from M11o
   // (design 7.32, D202), suggested. D309 (design 7.45): the outer edge
   // reaches three times as far by hand as Analyse suggests
   // (MLR_REFL_EDGE_MOST), and the hole's edge moves too, by hand only
   rim:         [ -1, 1, 0 ],
   edge:        [ -0.15, 0.15, 0 ],
   soft:        [ 0, 0.10, 0 ],
   holeSize:    [ -0.15, 0.15, 0 ],
   // D300 (design 7.42): blur added to (above 0) or taken from (below 0) the
   // donuts of a reflection drawn as stacked ones (MLRStackBlurred()); by
   // hand only
   blur:        [ -1, 1, 0 ],
   // D368 (design 7.75; the owner, 2026-12-27): 1: the reflection is disabled
   off:         [ 0, 1, 0 ],
   // D369 (design 7.76): 1: a ghost removed although Ghost correction is off
   on:          [ 0, 1, 0 ]
};
var MLR_REFLECTION_ANGLES = { slopeAngle: "slope", saddleAngle: "saddle" };
var MLR_REFLECTION_GROUPS = { amount: [ "amount" ], slope: [ "slope", "slopeAngle" ],
                              shape: [ "bowl", "saddle", "saddleAngle" ], nudge: [ "nudge" ], floor: [ "floor" ],
                              vane: [ "vane" ], edges: [ "rim", "edge", "soft", "hole" ], blur: [ "blur" ],
                              holeSize: [ "holeSize" ] };
// M11f: the groups set by hand only ("suggested" is an error); M11l (design
// 7.30, D179): the vane value left it (Analyse may suggest it); M11n (D192):
// the four edge values joined it; M11o (design 7.32, D202): and left it
var MLR_REFLECTION_HAND_ONLY = [ "floor", "blur", "holeSize" ];
#define MLR_REFLECTION_NUDGE_MAX  100
#define MLR_REFLECTION_HOLE_MAX   60       // M11n (D191): Hole moved, each of x and y, px
#define MLR_ADDED_MAX             4        // M11a (D73): stars the user added
#define MLR_DELETED_MAX           8        // M11a (D89): sources the user deleted
#define MLR_OFF_MAX               8        // D357: added stars and hand-drawn patterns that are disabled

// M11e (design 7.27, D119, D125): the background floor's fields, [ min, max,
// default ], in the order of the JSON form after the area
var MLR_ADJUST_FLOOR_FIELDS = {
   on:     [ 0, 1, 1 ],
   offset: [ -1, 1, -0.10 ],
   follow: [ 0, 1, 1 ]
};

var MLR_ADJUST_KEYS = [ "latticeAmount", "ghostAmount", "softenEdges", "ghostSoftenEdges", "discScale", "holeScale",
                        "ghostScale", "distortion", "ghostGradient", "interior", "vaneStrength", "vaneWidth", "vaneAngle",
                        "vaneMoveX", "vaneMoveY", "edgeShift", "ownRings" ];

/*
 * A validated MLRAdjust from fields (any subset; the rest default). A value
 * outside its range is an error (the dialog's sliders cannot produce one;
 * an instance parameter can), as is an unknown key.
 */
function MLRNewAdjust( fields )
{
   const f = fields || {};
   const out = {};
   for ( const key in f )
      if ( MLR_ADJUST_KEYS.indexOf( key ) < 0 && key !== "nudges" && key !== "ghostEdges" && key !== "forced" &&
           key !== "reflections" && key !== "marked" && key !== "ladder" && key !== "amplitudes" && key !== "added" &&
           key !== "deleted" && key !== "off" && key !== "floor" && key !== "centre" && key !== "handVanes" && key !== "stacks" && key !== "places" &&
           key !== "colours" && key !== "ghosts" )
         throw new Error( "MLRNewAdjust(): unknown control " + key );
   for ( const key of MLR_ADJUST_KEYS )
   {
      const r = MLR_ADJUST_RANGES[key];
      const v = (f[key] !== undefined && f[key] !== null) ? Number( f[key] ) : r[2];
      if ( !(v >= r[0] && v <= r[1]) )
         throw new Error( "MLRNewAdjust(): " + key + " = " + f[key] + " is outside " + r[0] + " ... " + r[1] );
      // M11d (D113): the rings switch is 0 or 1
      if ( key === "ownRings" && v !== 0 && v !== 1 )
         throw new Error( "MLRNewAdjust(): ownRings = " + f[key] + " must be 0 or 1" );
      out[key] = v;
   }
   out.nudges = {};
   const nudges = f.nudges || {};
   for ( const id of Object.keys( nudges ).sort() )
   {
      const n = nudges[id] || {};
      const entry = {};
      for ( const part of MLR_ADJUST_NUDGE_PARTS )
      {
         const d = n[part];
         if ( d === undefined || d === null )
         {
            entry[part] = [ 0, 0 ];
            continue;
         }
         if ( d.length !== 2 || !isFinite( d[0] ) || !isFinite( d[1] ) )
            throw new Error( "MLRNewAdjust(): nudge " + id + "." + part + " must be [ dx, dy ]" );
         entry[part] = [ Number( d[0] ), Number( d[1] ) ];
      }
      out.nudges[id] = entry;
   }
   out.ghostEdges = {};
   const edges = f.ghostEdges || {};
   for ( const id of Object.keys( edges ).sort() )
   {
      const list = edges[id];
      if ( !Array.isArray( list ) || list.some( R => !(R > 0) ) )
         throw new Error( "MLRNewAdjust(): ghostEdges." + id + " must be a list of radii" );
      out.ghostEdges[id] = list.map( Number );
   }
   out.forced = [];
   for ( const p of (f.forced || []) )
   {
      if ( !Array.isArray( p ) || p.length !== 2 || !isFinite( p[0] ) || !isFinite( p[1] ) )
         throw new Error( "MLRNewAdjust(): forced must be a list of [ x, y ]" );
      out.forced.push( [ Number( p[0] ), Number( p[1] ) ] );
   }
   out.reflections = MLRNewReflections( f.reflections || {} );
   out.marked = MLRNewMarked( f.marked || [] );
   out.ladder = MLRNewLadder( f.ladder || {} );
   // M11a (D71): "refit" when Refit amplitudes was pressed (an icon repeats
   // it), else "fitted"
   if ( f.amplitudes !== undefined && f.amplitudes !== "fitted" && f.amplitudes !== "refit" )
      throw new Error( "MLRNewAdjust(): amplitudes must be \"fitted\" or \"refit\"" );
   out.amplitudes = (f.amplitudes === "refit") ? "refit" : "fitted";
   // M11a (D73): stars the user added, [ [ x, y ] ], at most 4
   out.added = [];
   for ( const p of (f.added || []) )
   {
      if ( !Array.isArray( p ) || p.length !== 2 || !isFinite( p[0] ) || !isFinite( p[1] ) )
         throw new Error( "MLRNewAdjust(): added must be a list of [ x, y ]" );
      out.added.push( [ Number( p[0] ), Number( p[1] ) ] );
   }
   if ( out.added.length > MLR_ADDED_MAX )
      throw new Error( "MLRNewAdjust(): at most " + MLR_ADDED_MAX + " added stars" );
   // M11a (D89): automatically found sources the user deleted, [ [ x, y ] ]
   out.deleted = [];
   for ( const p of (f.deleted || []) )
   {
      if ( !Array.isArray( p ) || p.length !== 2 || !isFinite( p[0] ) || !isFinite( p[1] ) )
         throw new Error( "MLRNewAdjust(): deleted must be a list of [ x, y ]" );
      out.deleted.push( [ Number( p[0] ), Number( p[1] ) ] );
   }
   if ( out.deleted.length > MLR_DELETED_MAX )
      throw new Error( "MLRNewAdjust(): at most " + MLR_DELETED_MAX + " deleted sources" );
   // D357 (design 7.69): the stars added and the patterns drawn by hand that
   // are disabled, by the source's position [ [ x, y ] ]
   out.off = [];
   for ( const p of (f.off || []) )
   {
      if ( !Array.isArray( p ) || p.length !== 2 || !isFinite( Number( p[0] ) ) || !isFinite( Number( p[1] ) ) )
         throw new Error( "MLRNewAdjust(): off must be a list of [ x, y ]" );
      out.off.push( [ Number( p[0] ), Number( p[1] ) ] );
   }
   if ( out.off.length > MLR_OFF_MAX )
      throw new Error( "MLRNewAdjust(): at most " + MLR_OFF_MAX + " disabled patterns of the user's own" );
   // M11m (D185): the box "Centre reflection" per source, 0 or 1
   out.centre = {};
   const centre = (f.centre !== undefined && f.centre !== null) ? f.centre : {};
   if ( typeof centre !== "object" || Array.isArray( centre ) )
      throw new Error( "MLRNewAdjust(): centre must be { sourceId: 0 or 1 }" );
   for ( const id of Object.keys( centre ).sort() )
   {
      const v = Number( centre[id] );
      if ( v !== 0 && v !== 1 )
         throw new Error( "MLRNewAdjust(): centre." + id + " = " + centre[id] + " must be 0 or 1" );
      out.centre[id] = v;
   }
   // M11e (D125): the background floor, only once an area exists
   if ( f.floor !== undefined && f.floor !== null )
      out.floor = MLRNewFloor( f.floor );
   // D369: Ghost correction, only when it is off
   if ( f.ghosts !== undefined && f.ghosts !== null )
   {
      if ( f.ghosts !== 0 && f.ghosts !== 1 )
         throw new Error( "MLRNewAdjust(): ghosts = " + f.ghosts + " must be 0 or 1" );
      if ( f.ghosts === 0 )
         out.ghosts = 0;
   }
   // D286: the vanes drawn by hand, only when there are any
   if ( f.handVanes !== undefined && f.handVanes !== null )
      out.handVanes = MLRNewHandVanes( f.handVanes );
   // D296: the stacked reflections found, only when there are any
   if ( f.stacks !== undefined && f.stacks !== null )
   {
      const stacks = MLRNewStacks( f.stacks );
      if ( Object.keys( stacks ).length > 0 )
         out.stacks = stacks;
   }
   // D342: the reflections added by hand, only when there are any
   if ( f.places !== undefined && f.places !== null )
   {
      const places = MLRNewPlaces( f.places );
      if ( Object.keys( places ).length > 0 )
         out.places = places;
   }
   // D356: the second colours of the patterns, only when there are any
   if ( f.colours !== undefined && f.colours !== null )
   {
      const colours = MLRNewColours( f.colours );
      if ( Object.keys( colours ).length > 0 )
         out.colours = colours;
   }
   return out;
}

/*
 * D342 (design 7.60): reflections added by hand at places of a pattern's grid
 * where the detection sees none: { key (the pattern's, as the ladder's): {
 * "m,n": { amounts: [ per channel, image units ], slope (the ramp of its
 * light, as a lattice's gradient) } } }, validated and sorted. An error
 * otherwise.
 */
#define MLR_PLACE_SLOPE_MAX   2

function MLRNewPlaces( fields )
{
   if ( typeof fields !== "object" || Array.isArray( fields ) )
      throw new Error( "MLRNewAdjust(): places must be an object" );
   const out = {};
   for ( const key of Object.keys( fields ).sort() )
   {
      const where = "MLRNewAdjust(): places." + key;
      if ( !/^[A-Za-z0-9_]+(#2)?$/.test( key ) )
         throw new Error( where + ": the key is not a source id" );
      const list = fields[key] || {};
      const map = {};
      for ( const order of Object.keys( list ).sort() )
      {
         const e = list[order];
         if ( !/^-?[0-9]+,-?[0-9]+$/.test( order ) || !MLRReflectionKeyValid( order ) )
            throw new Error( where + ": \"" + order + "\" is not \"m,n\"" );
         if ( e === null || typeof e !== "object" || !Array.isArray( e.amounts ) || e.amounts.length < 1 ||
              e.amounts.some( a => typeof a !== "number" || !(a >= 0) || !isFinite( a ) ) || !e.amounts.some( a => a > 0 ) )
            throw new Error( where + "." + order + ".amounts must be numbers of at least 0, one above it" );
         const slope = (e.slope !== undefined && e.slope !== null) ? Number( e.slope ) : 0;
         if ( !(Math.abs( slope ) <= MLR_PLACE_SLOPE_MAX) )
            throw new Error( where + "." + order + ".slope = " + e.slope + " is outside +-" + MLR_PLACE_SLOPE_MAX );
         map[order] = { amounts: e.amounts.slice(), slope };
      }
      if ( Object.keys( map ).length > 0 )
         out[key] = map;
   }
   return out;
}

/*
 * D356 (design 7.68): the second colours of adjust: { source id: { t (how many
 * times as wide its grid is as the first one's), by ("found" or "hand"), off
 * (the orders "m,n" taken off by hand, which a new search leaves out) } },
 * validated and sorted. An error otherwise.
 */
var MLR_COLOUR_T = [ 0.5, 2 ];

function MLRNewColours( fields )
{
   if ( typeof fields !== "object" || Array.isArray( fields ) )
      throw new Error( "MLRNewAdjust(): colours must be an object" );
   const out = {};
   for ( const id of Object.keys( fields ).sort() )
   {
      const where = "MLRNewAdjust(): colours." + id;
      const e = fields[id] || {};
      if ( !/^[A-Za-z0-9_]+$/.test( id ) )
         throw new Error( where + ": the key is not a source id" );
      if ( typeof e.t !== "number" || !(e.t >= MLR_COLOUR_T[0] && e.t <= MLR_COLOUR_T[1]) )
         throw new Error( where + ".t = " + e.t + " is outside " + MLR_COLOUR_T[0] + " ... " + MLR_COLOUR_T[1] );
      const off = (e.off !== undefined && e.off !== null) ? e.off : [];
      if ( !Array.isArray( off ) || off.some( o => !/^-?[0-9]+,-?[0-9]+$/.test( o ) || !MLRReflectionKeyValid( o ) ) )
         throw new Error( where + ".off must be a list of \"m,n\"" );
      out[id] = Object.assign( { t: e.t, by: (e.by === "hand") ? "hand" : "found" }, (off.length > 0) ? { off: Array.from( new Set( off ) ).sort() } : {} );
   }
   return out;
}

/*
 * D356: the lattice of the second colour of lattice L: the same middle, sizes,
 * hole and vanes, the grating sine t times its own, and no brightness: its
 * reflections are places added to it (adjust.places), each with its own.
 */
function MLRColourLattice( L, t )
{
   const None = v => new Float64Array( (v !== undefined && v !== null) ? v.length : 0 );
   const out = Object.assign( {}, L, {
      id: L.id + "c", surface: 2, colour: t, s: t*L.s, copies: null, interior: null, vaneLines: null,
      amplitudes: None( L.amplitudes ), sigma: None( L.sigma ),
      gradients: (L.gradients !== undefined && L.gradients !== null) ? None( L.gradients ) : L.gradients,
      perChannel: (L.perChannel || []).map( pc => Object.assign( {}, pc, { amplitudes: None( pc.amplitudes ), sigma: None( pc.sigma ) } ) ) } );
   for ( const k of [ "interiorClasses", "interiorFeet", "interiorAlignment", "ownRings", "byEdges", "gridLook", "refit", "marked", "markedReport" ] )
      delete out[k];
   return out;
}

const s_MLRColourLattices = new WeakMap;

/*
 * D356: lattices with those of the second colours of adjust after them (the
 * list itself without any). Each is the first pattern's of its source that is
 * removed and drawn at one place; none for a source that has a second surface
 * of its own (design 4.4). The same lattice and t give the same object.
 */
function MLRWithColours( lattices, adjust )
{
   const colours = (adjust !== null && adjust !== undefined) ? adjust.colours : undefined;
   if ( colours === undefined || lattices === null || lattices === undefined )
      return lattices;
   const more = [];
   for ( const id of Object.keys( colours ) )
   {
      const first = lattices.find( L => L.sourceId === id && L.surface !== 2 && L.enabled !== false && (L.accepted || L.forced) &&
                                        !(L.copies !== undefined && L.copies !== null && L.copies.length > 0) );
      if ( first === undefined || lattices.some( L => L.sourceId === id && L.surface === 2 ) )
         continue;
      const t = colours[id].t;
      let own = s_MLRColourLattices.get( first );
      // (a fit that is made again changes its lattice in place)
      const is = JSON.stringify( [ t, first.K, first.s, first.discRadius, first.epsilon, first.patternCentre, first.star, first.accepted, first.forced, first.vanes ] );
      if ( own === undefined || own.is !== is )
      {
         own = { is, lattice: MLRColourLattice( first, t ) };
         s_MLRColourLattices.set( first, own );
      }
      more.push( own.lattice );
   }
   return (more.length > 0) ? lattices.concat( more ) : lattices;
}

/*
 * D356: an adjust with the second colour of source id set to colour ( { t, by,
 * off } ); null: taken off again, with its reflections and all set on them.
 */
function MLRAdjustSetColour( adjust, id, colour )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   f.colours = f.colours || {};
   if ( colour !== null )
      f.colours[id] = colour;
   else
   {
      if ( f.colours[id] === undefined )
         return adjust;
      delete f.colours[id];
      for ( const k of [ "places", "stacks" ] )
         if ( f[k] !== undefined )
            delete f[k][id + "#2"];
      const own = (f.reflections || {})[id] || {};
      for ( const key of Object.keys( own ) )
         if ( key.indexOf( "2:" ) === 0 )
            delete own[key];
   }
   return MLRNewAdjust( f );
}

/*
 * D356: what adjust has of the second colour of source id: { colour, places,
 * stack }, or null without one.
 */
function MLRAdjustColour( adjust, id )
{
   const colour = ((adjust !== null && adjust !== undefined) ? adjust.colours || {} : {})[id];
   return (colour === undefined) ? null : { colour, places: (adjust.places || {})[id + "#2"] || {}, stack: (adjust.stacks || {})[id + "#2"] || null };
}

/*
 * D356: an adjust with the second colour of source id as own has it
 * (MLRAdjustColour()'s; null: without one); what is set on its reflections
 * stays.
 */
function MLRAdjustTakeColour( adjust, id, own )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   for ( const k of [ "colours", "places", "stacks" ] )
      f[k] = f[k] || {};
   delete f.colours[id];
   delete f.places[id + "#2"];
   delete f.stacks[id + "#2"];
   if ( own !== null )
   {
      f.colours[id] = own.colour;
      f.places[id + "#2"] = own.places;
      if ( own.stack !== null )
         f.stacks[id + "#2"] = own.stack;
   }
   return MLRNewAdjust( f );
}

/*
 * D342: the reflections added to a lattice as adjust has them, where the
 * lattice draws none itself: [ { m, n, j (its group's index), amounts, slope
 * } ]. used( pc ): true for a channel (a perChannel entry) that is drawn.
 */
function MLRAdjustPlaces( adjust, lattice, sourceId, used )
{
   if ( adjust === null || adjust === undefined || adjust.places === undefined )
      return [];
   const map = adjust.places[MLRAdjustLadderKey( lattice, sourceId )];
   if ( map === undefined )
      return [];
   const most = (lattice.maxOrder > 0) ? lattice.maxOrder : MLR_MAX_ORDER_DEFAULT;
   const out = [];
   for ( const order of Object.keys( map ) )
   {
      const at = order.split( "," ).map( Number );
      const i = Math.max( Math.abs( at[0] ), Math.abs( at[1] ) );
      const j = MLRClassIndex( i, Math.min( Math.abs( at[0] ), Math.abs( at[1] ) ) );
      if ( i >= 1 && i <= most && !(lattice.perChannel || []).some( pc => used( pc ) && pc.amplitudes[j] > 0 ) )
         out.push( { m: at[0], n: at[1], j, amounts: map[order].amounts, slope: map[order].slope } );
   }
   return out;
}

/*
 * D342: a lattice whose groups have the slopes of the reflections added to
 * them (places: MLRAdjustPlaces()); the lattice itself without any.
 */
function MLRPlacesLattice( lattice, places )
{
   if ( places.length === 0 )
      return lattice;
   const g = MLRGradientList( lattice );
   const count = MLROrderClassCount( (lattice.maxOrder > 0) ? lattice.maxOrder : MLR_MAX_ORDER_DEFAULT );
   const list = Array.from( { length: count }, ( v, j ) => (g !== null) ? ((g[j] === g[j] && g[j] !== undefined) ? g[j] : 0) :
                                                                          ((typeof lattice.gradient === "number") ? lattice.gradient : 0) );
   // (of several in a group, the mean)
   for ( const p of places )
   {
      const same = places.filter( q => q.j === p.j );
      list[p.j] = same.reduce( ( s, q ) => s + q.slope, 0 )/same.length;
   }
   return Object.assign( {}, lattice, { gradients: Float64Array.from( list ) } );
}

/*
 * D342: an adjust with the reflection of an order added to pattern key at
 * place ( { amounts, slope } ), or taken off again (null), with everything
 * set on it.
 */
function MLRAdjustSetPlace( adjust, key, order, place )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   f.places = f.places || {};
   f.places[key] = f.places[key] || {};
   const second = key.slice( -2 ) === "#2";
   // D356: a new search leaves out what a hand took off a second colour
   const colour = second ? (f.colours || {})[key.slice( 0, -2 )] : undefined;
   if ( colour !== undefined )
      colour.off = (colour.off || []).filter( o => o !== order ).concat( (place === null) ? [ order ] : [] );
   if ( place !== null )
      f.places[key][order] = place;
   else
   {
      delete f.places[key][order];
      const own = (f.reflections || {})[second ? key.slice( 0, -2 ) : key];
      if ( own !== undefined )
         delete own[(second ? "2:" : "") + order];
      const stack = (f.stacks || {})[key];
      if ( stack !== undefined )
      {
         stack.orders = stack.orders.filter( o => o !== order );
         if ( stack.edges !== undefined )
         {
            delete stack.edges.orders[order];
            if ( stack.edges.maps !== undefined )
               delete stack.edges.maps.orders[order];
         }
      }
   }
   return MLRNewAdjust( f );
}

/*
 * D286: the validated angles of vanes drawn by hand: one or two finite
 * numbers, turned into 0 ... <180 degrees (a vane line has no direction), at
 * least MLR_ADJUST_HAND_VANES_APART apart. An error otherwise.
 */
function MLRNewHandVanes( angles )
{
   if ( !Array.isArray( angles ) || angles.length < 1 || angles.length > MLR_ADJUST_HAND_VANES_MAX ||
        angles.some( a => typeof a !== "number" || !isFinite( a ) ) )
      throw new Error( "MLRNewAdjust(): handVanes must be one or two angles in degrees" );
   const out = angles.map( a => ((a % 180) + 180) % 180 );
   if ( out.length === 2 )
   {
      const d = Math.abs( out[0] - out[1] );
      if ( Math.min( d, 180 - d ) < MLR_ADJUST_HAND_VANES_APART )
         throw new Error( "MLRNewAdjust(): handVanes: the two angles must be at least " + MLR_ADJUST_HAND_VANES_APART + " degrees apart" );
   }
   return out;
}

/*
 * M11e (design 7.27, D125): the validated floor { area, on, offset, follow }
 * from fields (on, offset and follow default). An error for a rectangle that
 * is not four finite integers with x1 > x0 and y1 > y0, a field out of its
 * range, or an unknown field.
 */
function MLRNewFloor( fields )
{
   if ( typeof fields !== "object" || Array.isArray( fields ) )
      throw new Error( "MLRNewAdjust(): floor must be an object" );
   for ( const k in fields )
      if ( k !== "area" && MLR_ADJUST_FLOOR_FIELDS[k] === undefined )
         throw new Error( "MLRNewAdjust(): floor: unknown field " + k );
   const a = fields.area;
   if ( !Array.isArray( a ) || a.length !== 4 || a.some( v => !(typeof v === "number" && isFinite( v ) && Math.floor( v ) === v) ) ||
        !(a[2] > a[0]) || !(a[3] > a[1]) )
      throw new Error( "MLRNewAdjust(): floor.area must be [ x0, y0, x1, y1 ] (integers, x1 > x0, y1 > y0)" );
   const out = { area: [ a[0], a[1], a[2], a[3] ] };
   for ( const k of [ "on", "offset", "follow" ] )
   {
      const r = MLR_ADJUST_FLOOR_FIELDS[k];
      const v = (fields[k] !== undefined && fields[k] !== null) ? Number( fields[k] ) : r[2];
      if ( !(v >= r[0] && v <= r[1]) )
         throw new Error( "MLRNewAdjust(): floor." + k + " = " + fields[k] + " is outside " + r[0] + " ... " + r[1] );
      if ( k !== "offset" && v !== 0 && v !== 1 )
         throw new Error( "MLRNewAdjust(): floor." + k + " = " + fields[k] + " must be 0 or 1" );
      out[k] = v;
   }
   return out;
}

/*
 * M11e: an adjust with the floor set to fields merged into the present one
 * (a new area keeps the level and Follow), or removed (fields null).
 */
function MLRAdjustSetFloor( adjust, fields )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   if ( fields === null || fields === undefined )
      delete f.floor;
   else
      f.floor = Object.assign( {}, f.floor || {}, fields );
   return MLRNewAdjust( f );
}

/*
 * M11e: true when an adjust's background floor is set and on.
 */
function MLRAdjustFloorOn( adjust )
{
   return adjust !== null && adjust !== undefined && adjust.floor !== undefined && adjust.floor !== null && adjust.floor.on === 1;
}

/*
 * M11f (design 7.27, D130): the adjust without anything of the background
 * floor: no floor key and no reflection's own floor value (an entry that
 * held only that is dropped). What the refit and the analysis were made
 * for, since neither reads the floor; and the floor group's Reset (question
 * 51). An adjust without a floor comes back with the same JSON.
 */
function MLRAdjustWithoutFloor( adjust )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   delete f.floor;
   for ( const id of Object.keys( f.reflections || {} ) )
      for ( const key of Object.keys( f.reflections[id] ) )
      {
         const e = f.reflections[id][key];
         delete e.floor;
         if ( e.by !== undefined )
            delete e.by.floor;
      }
   return MLRNewAdjust( f );
}

/*
 * M11f (D128): true when any reflection of an adjust has its own floor value.
 */
function MLRAdjustHasReflectionFloors( adjust )
{
   if ( adjust === null || adjust === undefined )
      return false;
   for ( const id in (adjust.reflections || {}) )
      for ( const key in adjust.reflections[id] )
         if ( adjust.reflections[id][key].floor !== undefined )
            return true;
   return false;
}

// ----------------------------------------------------------------------------
// M11a: the ladder edit (design 7.23, D68)
// ----------------------------------------------------------------------------

/*
 * Field: [ min, max, default ].
 */
var MLR_LADDER_FIELDS = { k: [ 0.5, 2, 1 ], s: [ 0.5, 2, 1 ], r: [ 0.5, 2, 1 ], kappa: [ -0.5, 0.5, 0 ] };
#define MLR_LADDER_MAX_COPIES    2
#define MLR_LADDER_COPY_MAX_PX   500     // a copy's addition, px (the copies' own bound is tighter)

/*
 * The key of a lattice's entry: its source's id, "#2" for a second-surface
 * lattice.
 */
function MLRAdjustLadderKey( lattice, sourceId )
{
   return sourceId + ((lattice !== null && lattice !== undefined && lattice.surface === 2) ? "#2" : "");
}

/*
 * The ladder entries, validated: { key: { k, s, r, kappa, copies } } with
 * the fields that differ from their defaults; an entry at its defaults is
 * removed. A bad value is an error.
 */
function MLRNewLadder( fields )
{
   if ( fields === null || typeof fields !== "object" || Array.isArray( fields ) )
      throw new Error( "MLRNewAdjust(): ladder must be an object" );
   const out = {};
   for ( const key of Object.keys( fields ).sort() )
   {
      if ( !/^[A-Za-z0-9_]+(#2)?$/.test( key ) )
         throw new Error( "MLRNewAdjust(): ladder key \"" + key + "\" is not a source id" );
      const e = fields[key] || {};
      const r = {};
      for ( const k in e )
         if ( MLR_LADDER_FIELDS[k] === undefined && k !== "copies" )
            throw new Error( "MLRNewAdjust(): ladder." + key + ": unknown field " + k );
      for ( const k in MLR_LADDER_FIELDS )
      {
         if ( e[k] === undefined || e[k] === null )
            continue;
         const v = Number( e[k] );
         const range = MLR_LADDER_FIELDS[k];
         if ( !(v >= range[0] && v <= range[1]) )
            throw new Error( "MLRNewAdjust(): ladder." + key + "." + k + " = " + e[k] + " is outside " + range[0] + " ... " + range[1] );
         if ( v !== range[2] )
            r[k] = v;
      }
      if ( e.copies !== undefined && e.copies !== null )
      {
         const c = e.copies;
         if ( !Array.isArray( c ) || c.length > MLR_LADDER_MAX_COPIES ||
              c.some( d => !Array.isArray( d ) || d.length !== 2 || !isFinite( d[0] ) || !isFinite( d[1] ) ||
                           Math.abs( d[0] ) > MLR_LADDER_COPY_MAX_PX || Math.abs( d[1] ) > MLR_LADDER_COPY_MAX_PX ) )
            throw new Error( "MLRNewAdjust(): ladder." + key + ".copies must be at most " + MLR_LADDER_MAX_COPIES + " of [ dx, dy ]" );
         if ( c.some( d => Number( d[0] ) !== 0 || Number( d[1] ) !== 0 ) )
            r.copies = c.map( d => [ Number( d[0] ), Number( d[1] ) ] );
      }
      if ( Object.keys( r ).length > 0 )
         out[key] = r;
   }
   return out;
}

/*
 * An adjust with the ladder entry key set to fields (merged with what is
 * there; a field at its default removed; null fields: the entry removed).
 */
function MLRAdjustSetLadder( adjust, key, fields )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   const ladder = f.ladder || {};
   if ( fields === null )
      delete ladder[key];
   else
      ladder[key] = Object.assign( {}, ladder[key] || {}, fields );
   f.ladder = ladder;
   return MLRNewAdjust( f );
}

/*
 * The ladder entry of a lattice of a source, or null.
 */
function MLRAdjustLadder( adjust, lattice, sourceId )
{
   if ( adjust === null || adjust === undefined || adjust.ladder === undefined )
      return null;
   // (D356: a second colour is on the first one's)
   const e = adjust.ladder[(lattice !== null && lattice !== undefined && lattice.colour !== undefined) ? sourceId : MLRAdjustLadderKey( lattice, sourceId )];
   return (e !== undefined) ? e : null;
}

/*
 * A lattice with a ladder entry applied (D68): K k; s times s unless the
 * filter fixed it (the product within 0.02 to 0.9); the disc radius times
 * r; kappa plus kappa (the sum within +/- 0.5); each further copy's offset
 * plus its addition (when the lists are as long). A new object; the
 * lattice itself when the entry is null.
 */
function MLRLadderApply( lattice, entry )
{
   if ( entry === null || entry === undefined )
      return lattice;
   const L = Object.assign( {}, lattice );
   if ( entry.k !== undefined )
      L.K = lattice.K*entry.k;
   if ( entry.s !== undefined && lattice.sFixed !== true )
      L.s = Math.min( 0.9, Math.max( 0.02, lattice.s*entry.s ) );
   if ( entry.r !== undefined )
      L.discRadius = lattice.discRadius*entry.r;
   if ( entry.kappa !== undefined )
      L.kappa = Math.min( 0.5, Math.max( -0.5, ((lattice.kappa > 0 || lattice.kappa < 0) ? lattice.kappa : 0) + entry.kappa ) );
   if ( entry.copies !== undefined && Array.isArray( lattice.copies ) && lattice.copies.length === entry.copies.length )
      L.copies = lattice.copies.map( ( c, j ) => Object.assign( {}, c, { dx: c.dx + entry.copies[j][0], dy: c.dy + entry.copies[j][1] } ) );
   return L;
}

// ----------------------------------------------------------------------------
// Stacked reflections (D296; design 7.41)
// ----------------------------------------------------------------------------

#define MLR_STACK_MAX_COPIES     3
#define MLR_STACK_MAX_PX         500     // a copy's place, each of x and y

/*
 * The ranges of a stack's shape, in disc radii of the fitted pattern:
 * hole [ radius, edge width, x, y of its middle ], outer [ radius, edge
 * width ].
 */
var MLR_STACK_HOLE = [ [ 0, 0.9 ], [ 0, 1 ], [ -0.4, 0.4 ], [ -0.4, 0.4 ] ];
var MLR_STACK_OUTER = [ [ 0.8, 1.25 ], [ 0, 1 ] ];

/*
 * D299 (design 7.42): the vane shadows of one exposure's donut, in disc
 * radii of the fitted pattern: x, y (where the vanes cross, from the
 * donut's middle), width (half a shadow's), depth, blur (spread over it on
 * top of the donut's edges). Without a fit of them: across the middle of
 * the donut's hole, where a spider's vanes meet, with the light a usual vane
 * takes away.
 */
var MLR_STACK_VANES = { x: [ -0.4, 0.4 ], y: [ -0.4, 0.4 ], width: [ 0.005, 0.12 ], depth: [ 0, 1 ], blur: [ 0, 0.5 ] };
var MLR_STACK_VANE_PROFILE = [ [ 0.01, 5 ], [ 0.005, 0.5 ], [ 0, 0.2 ] ];   // D347: u0, wF, blur
#define MLR_STACK_VANE_BLUR      0.06    // radii: twice how far the vanes cross from the hole's middle (R48)
#define MLR_STACK_BLUR_MOST      0.25    // D300: the radii a Blur of 1 adds to an edge

/*
 * D306 (design 7.45): the light across a donut whose edges were fitted: on
 * two circles (disc radii of the fitted pattern; linear between them), a
 * mean and MLR_STACK_LIGHT_HARMONICS harmonics round each, about the
 * order's outward direction, relative to the class's amount. D401 (design
 * 7.87): fitted since with five; settings made before have three.
 */
var MLR_STACK_LIGHT_KNOTS = [ 0.5, 1.06 ];
#define MLR_STACK_LIGHT_HARMONICS 3
#define MLR_STACK_LIGHT_MOST      50     // of a number of the light
var MLR_STACK_EDGES_NUMBERS = [ 18, 26 ];    // of a reflection: move, hole place, light (three or five harmonics)
#define MLR_STACK_PLACE_LIGHT    22      // D431: with a light of its own at every place, this many numbers for each
#define MLR_STACK_MAX_PARTS      6       // and a place in so many parts, each turned by its own angle
#define MLR_STACK_PART_TURN      15      // degrees, at most
#define MLR_STACK_ASIDE_MOST     0.05    // radii: how far a place's hole may lie from where it is on the whole (D435)
#define MLR_STACK_FRINGE_MOST     0.2    // D310: the fringes' scale (radii)
#define MLR_STACK_ARM_MOST        0.05   // D404: how far one arm's shadow may lie from its line (radii)
#define MLR_STACK_ARM_ANGLE       2      // degrees: drawn so at angles this near the ones they were measured at
#define MLR_STACK_RADIAL_MOST     64     // D311: the knots of the radial profile (2 to this many)
#define MLR_STACK_MAP_UNIT        0.01   // D433: a map's numbers are kept as whole ones of so much
#define MLR_STACK_MAP_MOST        200    // up to so many

/*
 * The stacked reflections of each pattern, validated (D296): { key (as the
 * ladder's: the source's id, "#2" for a second surface): { copies: [ [ dx,
 * dy, weight ] ] (two or three places of the pattern in the stack, px from
 * the fitted one, the weights summing to 1; with edges, below, also one), hole,
 * outer (one exposure's donut, above), orders: [ "m,n" ] (the reflections
 * drawn so, sorted), when the vane shadows were fitted (D299) vanes: { x, y,
 * width, depth, blur (above), measured (the image shows them), and optional
 * angles (D316: degrees, when Fit edges found them: MLRStackAngles()), given
 * (D344: the telescope profile's angles these were fitted from) and profile
 * (D347: [ u0, wF, blur ] of MLRVaneProfile(), radii of the fitted pattern: the
 * shadows as the whole image shows them, drawn in place of width, depth and
 * blur) and arms (D404, design 7.88: { angles: [ degrees ], orders: { "m,n":
 * two numbers per angle } }: how far each arm's shadow lies from its line in
 * that reflection, radii along ( -sin a, cos a ), the arm along ( cos a,
 * sin a ) first) }, and when the
 * edges were fitted (D306, design 7.45) edges: { centre: [ x, y ] (the point
 * the light is measured from, radii), channel and amounts: { "i,j": the
 * class's amount in it when they were fitted } (optional: the light stays what
 * it was when the amounts are measured again), orders: { "m,n": 18 or 26 numbers: the
 * reflection's move (px), its hole's place (radii), its light
 * (MLR_STACK_LIGHT_KNOTS); D431, design 7.92: or 4 and MLR_STACK_PLACE_LIGHT
 * for each of the copies: its light there) }, and optional centres (D431: the
 * point the light is measured from in each of the copies: [ [ x, y ] ], in place
 * of centre), holes (D435, design 7.96: how far the hole and its vanes lie from
 * where orders has them in each of the copies: [ [ x, y (radii) ] ]), parts (D431: the exposures of each of the copies did not have the
 * camera at quite the same angle: [ [ dx, dy (px, from the copy's place), turn
 * (degrees, of the whole pattern about the star, x towards y), share (their sum
 * 1) ] ] for each of them) and (design 7.46) fringe (D310: the scale
 * of the edges' diffraction fringes, radii; MLRFringeEdge()) and radial (D311:
 * the pattern's profile, numbers at even steps from the hole's edge to the outer
 * edge, 1: as the light alone) and maps (D433, design 7.94: { angles: [ degrees:
 * the vanes' lines ], orders: { "m,n": the values of the reflection's own map,
 * MLRNewMap(), in units of MLR_STACK_MAP_UNIT } }) and ghosts (D312: MLRNewGhostDonut(), by the
 * ghost's key "G<R>"), with around (D319: MLRAdjustGhosts()) } } }. A bad value
 * is an error.
 */
function MLRNewStacks( fields )
{
   if ( fields === null || typeof fields !== "object" || Array.isArray( fields ) )
      throw new Error( "MLRNewAdjust(): stacks must be an object" );
   const out = {};
   for ( const key of Object.keys( fields ).sort() )
   {
      const where = "MLRNewAdjust(): stacks." + key;
      if ( !/^[A-Za-z0-9_]+(#2)?$/.test( key ) )
         throw new Error( "MLRNewAdjust(): stacks key \"" + key + "\" is not a source id" );
      const e = fields[key] || {};
      for ( const k in e )
         if ( k !== "copies" && k !== "hole" && k !== "outer" && k !== "orders" && k !== "vanes" && k !== "edges" )
            throw new Error( where + ": unknown field " + k );
      const Numbers = ( v, n ) => Array.isArray( v ) && v.length === n && v.every( x => x !== null && isFinite( x ) );
      const Ranged = ( name, ranges ) =>
      {
         if ( !Numbers( e[name], ranges.length ) )
            throw new Error( where + "." + name + " must be " + ranges.length + " numbers" );
         return e[name].map( ( x, j ) =>
         {
            const v = Number( x );
            if ( !(v >= ranges[j][0] && v <= ranges[j][1]) )
               throw new Error( where + "." + name + "[" + j + "] = " + x + " is outside " + ranges[j][0] + " ... " + ranges[j][1] );
            return v;
         } );
      };
      const c = e.copies;
      const edges = e.edges !== undefined && e.edges !== null;
      if ( !Array.isArray( c ) || c.length < (edges ? 1 : 2) || c.length > MLR_STACK_MAX_COPIES ||
           c.some( d => !Numbers( d, 3 ) || Math.abs( d[0] ) > MLR_STACK_MAX_PX || Math.abs( d[1] ) > MLR_STACK_MAX_PX || !(d[2] > 0) ) ||
           Math.abs( c.reduce( ( s, d ) => s + Number( d[2] ), 0 ) - 1 ) > 0.01 )
         throw new Error( where + ".copies must be " + (edges ? "1 to " : "2 or ") + MLR_STACK_MAX_COPIES + " of [ dx, dy, weight ], the weights summing to 1" );
      const orders = (e.orders !== undefined && e.orders !== null) ? e.orders : [];
      if ( !Array.isArray( orders ) || orders.some( o => !/^-?[0-9]+,-?[0-9]+$/.test( o ) || !MLRReflectionKeyValid( o ) ) )
         throw new Error( where + ".orders must be a list of \"m,n\"" );
      out[key] = { copies: c.map( d => d.map( Number ) ), hole: Ranged( "hole", MLR_STACK_HOLE ), outer: Ranged( "outer", MLR_STACK_OUTER ),
                   orders: Array.from( new Set( orders ) ).sort() };
      if ( e.vanes !== undefined && e.vanes !== null )
      {
         const v = {};
         for ( const k in e.vanes )
            if ( k !== "measured" && k !== "angles" && k !== "given" && k !== "profile" && k !== "arms" && MLR_STACK_VANES[k] === undefined )
               throw new Error( where + ".vanes: unknown field " + k );
         for ( const k in MLR_STACK_VANES )
         {
            const x = e.vanes[k];
            if ( x === null || typeof x !== "number" || !(x >= MLR_STACK_VANES[k][0] && x <= MLR_STACK_VANES[k][1]) )
               throw new Error( where + ".vanes." + k + " = " + x + " is outside " + MLR_STACK_VANES[k][0] + " ... " + MLR_STACK_VANES[k][1] );
            v[k] = x;
         }
         v.measured = e.vanes.measured === true;
         for ( const k of [ "angles", "given" ] )
            if ( e.vanes[k] !== undefined && e.vanes[k] !== null )
            {
               const a = e.vanes[k];
               if ( !Array.isArray( a ) || a.length < 1 || a.length > 2 || a.some( x => typeof x !== "number" || !isFinite( x ) ) )
                  throw new Error( where + ".vanes." + k + " must be one or two angles in degrees" );
               v[k] = a.slice();
            }
         if ( e.vanes.profile !== undefined && e.vanes.profile !== null )
         {
            const q = e.vanes.profile;
            if ( !Numbers( q, 3 ) || q.some( ( x, j ) => !(x >= MLR_STACK_VANE_PROFILE[j][0] && x <= MLR_STACK_VANE_PROFILE[j][1]) ) )
               throw new Error( where + ".vanes.profile must be [ u0, wF, blur ]" );
            v.profile = q.map( Number );
         }
         if ( e.vanes.arms !== undefined && e.vanes.arms !== null )
         {
            const q = e.vanes.arms;
            if ( typeof q !== "object" || !(Numbers( q.angles, 1 ) || Numbers( q.angles, 2 )) || q.orders === null || typeof q.orders !== "object" )
               throw new Error( where + ".vanes.arms must be { angles, orders }" );
            const arms = {};
            for ( const o of Object.keys( q.orders ).sort() )
            {
               if ( !/^-?[0-9]+,-?[0-9]+$/.test( o ) || !MLRReflectionKeyValid( o ) || !Numbers( q.orders[o], 2*q.angles.length ) ||
                    q.orders[o].some( x => !(Math.abs( x ) <= MLR_STACK_ARM_MOST) ) )
                  throw new Error( where + ".vanes.arms.orders[ \"" + o + "\" ] must be two numbers per angle, up to " + MLR_STACK_ARM_MOST );
               arms[o] = q.orders[o].map( Number );
            }
            v.arms = { angles: q.angles.map( Number ), orders: arms };
         }
         out[key].vanes = v;
      }
      if ( edges )
      {
         const at = e.edges.centre;
         if ( !Numbers( at, 2 ) || at.some( x => !(Math.abs( x ) <= 2) ) || e.edges.orders === null || typeof e.edges.orders !== "object" )
            throw new Error( where + ".edges must be { centre: [ x, y ], orders }" );
         const amounts = {};
         for ( const k of Object.keys( e.edges.amounts || {} ).sort() )
         {
            if ( !/^[0-9]+,[0-9]+$/.test( k ) || !(Number( e.edges.amounts[k] ) > 0) || !isFinite( e.edges.amounts[k] ) )
               throw new Error( where + ".edges.amounts must be above 0, by \"i,j\"" );
            amounts[k] = Number( e.edges.amounts[k] );
         }
         const channel = (e.edges.channel !== undefined) ? Number( e.edges.channel ) : 0;
         if ( !(Number.isInteger( channel ) && channel >= 0 && channel < 16) )
            throw new Error( where + ".edges.channel must be a channel's number" );
         const own = {};
         const lengths = (c.length > 1) ? MLR_STACK_EDGES_NUMBERS.concat( [ 4 + c.length*MLR_STACK_PLACE_LIGHT ] ) : MLR_STACK_EDGES_NUMBERS;
         for ( const o of Object.keys( e.edges.orders ).sort() )
         {
            const v = e.edges.orders[o];
            if ( !/^-?[0-9]+,-?[0-9]+$/.test( o ) || !MLRReflectionKeyValid( o ) || !lengths.some( n => Numbers( v, n ) ) ||
                 v.some( ( x, j ) => !(Math.abs( x ) <= ((j < 2) ? MLR_STACK_MAX_PX : ((j < 4) ? 0.4 : MLR_STACK_LIGHT_MOST))) ) )
               throw new Error( where + ".edges.orders[ \"" + o + "\" ] must be " + lengths.join( " or " ) + " numbers in their ranges" );
            own[o] = v.map( Number );
         }
         const more = {};
         const centres = e.edges.centres;
         if ( centres !== undefined && centres !== null )
         {
            if ( !Array.isArray( centres ) || centres.length !== c.length || centres.some( q => !Numbers( q, 2 ) || q.some( x => !(Math.abs( x ) <= 2) ) ) )
               throw new Error( where + ".edges.centres must be one [ x, y ] for each of the copies" );
            more.centres = centres.map( q => q.map( Number ) );
         }
         // D435: the hole's place at each of them, from where it is on the whole
         const holes = e.edges.holes;
         if ( holes !== undefined && holes !== null )
         {
            if ( !Array.isArray( holes ) || holes.length !== c.length || holes.some( q => !Numbers( q, 2 ) || q.some( x => !(Math.abs( x ) <= MLR_STACK_ASIDE_MOST) ) ) )
               throw new Error( where + ".edges.holes must be one [ x, y ], up to " + MLR_STACK_ASIDE_MOST + ", for each of the copies" );
            more.holes = holes.map( q => q.map( Number ) );
         }
         const parts = e.edges.parts;
         if ( parts !== undefined && parts !== null )
         {
            if ( !Array.isArray( parts ) || parts.length !== c.length || parts.some( list => !Array.isArray( list ) || list.length < 1 || list.length > MLR_STACK_MAX_PARTS ||
                    list.some( q => !Numbers( q, 4 ) || !(Math.abs( q[0] ) <= MLR_STACK_MAX_PX) || !(Math.abs( q[1] ) <= MLR_STACK_MAX_PX) ||
                                    !(Math.abs( q[2] ) <= MLR_STACK_PART_TURN) || !(q[3] > 0) ) ||
                    !(Math.abs( list.reduce( ( s, q ) => s + q[3], 0 ) - 1 ) < 0.01) ) )
               throw new Error( where + ".edges.parts must be, for each of the copies, 1 to " + MLR_STACK_MAX_PARTS + " of [ dx, dy, turn, share ], the shares summing to 1" );
            more.parts = parts.map( list => list.map( q => q.map( Number ) ) );
         }
         // D433: the reflections' own maps
         const maps = e.edges.maps;
         if ( maps !== undefined && maps !== null )
         {
            const angles = maps.angles || [];
            const count = MLRMapCount( MLRStackMapHole( out[key] ), angles.length );
            if ( !Array.isArray( angles ) || angles.length > 2 || !Numbers( angles, angles.length ) || maps.orders === null || typeof maps.orders !== "object" )
               throw new Error( where + ".edges.maps must be { angles, orders }" );
            const list = {};
            for ( const o of Object.keys( maps.orders ).sort() )
            {
               const v = maps.orders[o];
               if ( own[o] === undefined || !Numbers( v, count ) || v.some( x => !(Math.abs( x ) <= MLR_STACK_MAP_MOST) ) )
                  throw new Error( where + ".edges.maps.orders[ \"" + o + "\" ] must be " + count + " numbers up to " + MLR_STACK_MAP_MOST + ", of a reflection with fitted edges" );
               list[o] = v.map( Number );
            }
            if ( Object.keys( list ).length > 0 )
               more.maps = { angles: angles.map( Number ), orders: list };
         }
         const w = e.edges.fringe;
         if ( w !== undefined && w !== null )
         {
            if ( typeof w !== "number" || !(w >= 0 && w <= MLR_STACK_FRINGE_MOST) )
               throw new Error( where + ".edges.fringe = " + w + " is outside 0 ... " + MLR_STACK_FRINGE_MOST );
            if ( w > 0 )
               more.fringe = w;
         }
         const radial = e.edges.radial;
         if ( radial !== undefined && radial !== null )
         {
            if ( !Array.isArray( radial ) || radial.length < 2 || radial.length > MLR_STACK_RADIAL_MOST || !Numbers( radial, radial.length ) ||
                 radial.some( x => !(Number( x ) >= 0 && Number( x ) <= 5) ) )
               throw new Error( where + ".edges.radial must be 2 to " + MLR_STACK_RADIAL_MOST + " numbers from 0 to 5" );
            more.radial = radial.map( Number );
         }
         const ghosts = e.edges.ghosts;
         if ( ghosts !== undefined && ghosts !== null && Object.keys( ghosts ).length > 0 )
         {
            // D319: the sizes (px) that were looked for: all these, and no other
            const around = e.edges.around;
            if ( around !== undefined && around !== null )
            {
               if ( !Numbers( around, 2 ) || !(around[0] > 0 && around[1] > around[0]) )
                  throw new Error( where + ".edges.around must be two sizes in px" );
               more.around = around.map( Number );
            }
            more.ghosts = {};
            for ( const k of Object.keys( ghosts ).sort() )
            {
               if ( !/^G[0-9]+$/.test( k ) )
                  throw new Error( where + ".edges.ghosts: \"" + k + "\" is not a centre reflection" );
               more.ghosts[k] = MLRNewGhostDonut( ghosts[k], where + ".edges.ghosts." + k );
            }
         }
         out[key].edges = Object.assign( { centre: at.map( Number ) }, (Object.keys( amounts ).length > 0) ? { channel, amounts } : {}, more,
                                         { orders: own } );
      }
   }
   return out;
}

/*
 * D312 (design 7.46): a centre reflection fitted as a donut, validated: { at:
 * [ x, y ] (its middle, px), R (its unit of length, px), outer: [ size, edge
 * width ], hole: [ size, edge width, x, y ] (radii R), fringe (radii), light:
 * MLR_EDGES_LIGHT numbers (as a reflection's, about the image's axes),
 * amounts: [ per channel ], and optional radial (as a stack's), vanes (as
 * a stack's, with angles: [ degrees ]), and (D319) sigma (how far off the
 * brightness may be), own (the pattern's own zero order), weak, (D322)
 * channels: [ per channel null, or its own { at, R, outer, fringe, light } ], and
 * (D325) copies: [ [ x, y (radii, from at), share ] ]: in a stack of exposures
 * with the pattern in several places, one donut each. A bad value is an
 * error, named by where.
 */
#define MLR_STACK_LIGHT_NUMBERS   14

function MLRNewGhostDonut( e, where )
{
   const Bad = what => new Error( where + ": " + what );
   if ( e === null || typeof e !== "object" )
      throw Bad( "not a donut" );
   const Numbers = ( name, ranges ) =>
   {
      const v = e[name];
      if ( !Array.isArray( v ) || v.length !== ranges.length || v.some( ( x, j ) => typeof x !== "number" || !(x >= ranges[j][0] && x <= ranges[j][1]) ) )
         throw Bad( name + " must be " + ranges.length + " numbers in their ranges" );
      return v.slice();
   };
   const Number1 = ( name, lo, hi ) =>
   {
      if ( typeof e[name] !== "number" || !(e[name] >= lo && e[name] <= hi) )
         throw Bad( name + " = " + e[name] + " is outside " + lo + " ... " + hi );
      return e[name];
   };
   const out = { at: Numbers( "at", [ [ -1e5, 1e5 ], [ -1e5, 1e5 ] ] ), R: Number1( "R", 1, 1e5 ), outer: Numbers( "outer", MLR_STACK_OUTER ),
                 hole: Numbers( "hole", MLR_STACK_HOLE ), fringe: Number1( "fringe", 0, MLR_STACK_FRINGE_MOST ),
                 light: Numbers( "light", new Array( MLR_STACK_LIGHT_NUMBERS ).fill( [ -MLR_STACK_LIGHT_MOST, MLR_STACK_LIGHT_MOST ] ) ),
                 amounts: null };
   if ( e.channels !== undefined && e.channels !== null )
   {
      if ( !Array.isArray( e.channels ) || !Array.isArray( e.amounts ) || e.channels.length !== e.amounts.length )
         throw Bad( "channels must be one for each amount" );
      out.channels = e.channels.map( ( q, c ) =>
      {
         if ( q === null )
            return null;
         const v = MLRNewGhostDonut( { at: q.at, R: q.R, outer: q.outer, hole: out.hole, fringe: q.fringe, light: q.light, amounts: [ 0 ] }, where + ".channels[" + c + "]" );
         return { at: v.at, R: v.R, outer: v.outer, fringe: v.fringe, light: v.light };
      } );
   }
   if ( !Array.isArray( e.amounts ) || e.amounts.length < 1 || e.amounts.some( x => typeof x !== "number" || !(x >= 0) || !isFinite( x ) ) )
      throw Bad( "amounts must be numbers of at least 0, one per channel" );
   out.amounts = e.amounts.slice();
   if ( e.sigma !== undefined && e.sigma !== null )
      out.sigma = Number1( "sigma", 0, 1 );
   for ( const k of [ "own", "weak" ] )
      if ( e[k] === true )
         out[k] = true;
   if ( e.copies !== undefined && e.copies !== null )
   {
      const c = e.copies;
      if ( !Array.isArray( c ) || c.length < 2 || c.length > MLR_STACK_MAX_COPIES ||
           c.some( q => !Array.isArray( q ) || q.length !== 3 || q.some( x => typeof x !== "number" ) || !(Math.abs( q[0] ) <= 2) || !(Math.abs( q[1] ) <= 2) || !(q[2] > 0) ) ||
           !(Math.abs( c.reduce( ( s, q ) => s + q[2], 0 ) - 1 ) < 0.01) )
         throw Bad( "copies must be 2 to " + MLR_STACK_MAX_COPIES + " of [ x, y, share ], the shares summing to 1" );
      out.copies = c.map( q => q.slice() );
   }
   if ( e.radial !== undefined && e.radial !== null )
   {
      if ( !Array.isArray( e.radial ) || e.radial.length < 2 || e.radial.length > MLR_STACK_RADIAL_MOST ||
           e.radial.some( x => typeof x !== "number" || !(x >= 0 && x <= 5) ) )
         throw Bad( "radial must be 2 ... " + MLR_STACK_RADIAL_MOST + " numbers from 0 to 5" );
      out.radial = e.radial.slice();
   }
   if ( e.vanes !== undefined && e.vanes !== null )
   {
      out.vanes = {};
      for ( const k in MLR_STACK_VANES )
      {
         const x = e.vanes[k];
         if ( typeof x !== "number" || !(x >= MLR_STACK_VANES[k][0] && x <= MLR_STACK_VANES[k][1]) )
            throw Bad( "vanes." + k + " = " + x + " is outside " + MLR_STACK_VANES[k][0] + " ... " + MLR_STACK_VANES[k][1] );
         out.vanes[k] = x;
      }
      out.vanes.measured = e.vanes.measured === true;
      if ( !Array.isArray( e.vanes.angles ) || e.vanes.angles.length < 1 || e.vanes.angles.length > 8 || e.vanes.angles.some( x => typeof x !== "number" || !isFinite( x ) ) )
         throw Bad( "vanes.angles must be 1 to 8 angles in degrees" );
      out.vanes.angles = e.vanes.angles.slice();
   }
   return out;
}

/*
 * D319 (design 7.50): the reflections around the star of a source under
 * adjust: those Fit edges found, each a ghost record of its own (donut: true;
 * MLRAdjustGhostDonut() has how it is drawn), in place of the detection's of
 * the sizes it looked for (edges.around). One drawn by hand stays unless one
 * of its size was found. Without them the source's own.
 */
function MLRAdjustGhosts( source, adjust )
{
   const own = source.ghosts || [];
   if ( adjust === null || adjust === undefined || adjust.stacks === undefined )
      return own;
   const e = adjust.stacks[source.id];
   if ( e === undefined || e.edges === undefined || e.edges.around === undefined )
      return own;
   const [ from, to ] = e.edges.around;
   const found = Object.keys( e.edges.ghosts || {} ).map( key =>
   {
      const d = e.edges.ghosts[key];
      const R = d.R*d.outer[0];
      return { id: source.id + key, sourceId: source.id, R0: Number( key.slice( 1 ) ), centre: { x: d.at[0], y: d.at[1] }, donut: true,
               epsilon: d.hole[0]/d.outer[0], gradient: 0, vanes: null, selected: true, accepted: true, forced: false, enabled: true, ownZero: d.own === true,
               perChannel: d.amounts.map( ( a, channel ) =>
               {
                  const q = MLRGhostDonutIn( d, channel );
                  return { channel, radius: q.R*q.outer[0], edgeWidth: q.outer[1]*q.R, amplitude: a, accepted: a > 0, profile: null };
               } ) };
   } );
   const Near = ( g, h ) => Math.abs( Math.log( g.R0/h.R0 ) ) < 0.1;
   return own.filter( g => (g.drawnGhost === true) ? !found.some( h => Near( g, h ) ) : !(g.R0 > from && g.R0 < to) ).concat( found );
}

/*
 * "575, 406 and 372 px".
 */
function MLRStarGhostSizesText( sizes )
{
   const t = sizes.map( v => v.toFixed( 0 ) );
   return ((t.length > 1) ? t.slice( 0, -1 ).join( ", " ) + " and " : "") + t[t.length - 1] + " px";
}

/*
 * D312: the donut fitted to a ghost under adjust; null without one.
 */
function MLRAdjustGhostDonut( ghost, adjust )
{
   if ( adjust === null || adjust === undefined || adjust.stacks === undefined )
      return null;
   for ( const key of [ ghost.sourceId, ghost.sourceId + "#2" ] )
   {
      const e = adjust.stacks[key];
      const d = (e !== undefined && e.edges !== undefined && e.edges.ghosts !== undefined) ? e.edges.ghosts[MLRAdjustGhostKey( ghost )] : undefined;
      if ( d !== undefined )
         return d;
   }
   return null;
}

/*
 * D322: a donut as channel c has it.
 */
function MLRGhostDonutIn( d, c )
{
   const q = (d.channels !== undefined) ? d.channels[c] : null;
   return (q !== null && q !== undefined) ? Object.assign( {}, d, q ) : d;
}

/*
 * D312: the rendering geometry of a ghost fitted as donut d, for
 * MLRRenderGhostDisc(); flat (Interior: ramp): without its light.
 */
function MLRGhostDonutGeometry( d, flat )
{
   const size = d.outer[0];
   const eps = Math.min( 0.95, d.hole[0]/size );
   const g = { cx: d.at[0], cy: d.at[1], R: d.R*size, edgeWidth: d.outer[1]*d.R, epsilon: eps, holeWidth: d.hole[1]*d.R, fringe: d.fringe*d.R,
               gradient: 0, vanes: null };
   // D325: its places in a stack, px
   if ( d.copies !== undefined )
      g.copies = d.copies.map( c => [ c[0]*d.R, c[1]*d.R, c[2] ] );
   if ( eps > 0 && (d.hole[2] !== 0 || d.hole[3] !== 0) )
      g.align = { tx: 0, ty: 0, outer: [ 0, 0, 0, 0, 0 ], hole: [ 0, d.hole[2]/size, d.hole[3]/size, 0, 0 ] };
   if ( d.vanes !== undefined && eps > 0 )
      g.vanes = MLRStackVanes( { anglesDeg: d.vanes.angles, mode: "model", source: "profile" }, d );
   if ( !flat )
   {
      g.interior = { rho0: MLR_STACK_LIGHT_KNOTS[0]/size, step: (MLR_STACK_LIGHT_KNOTS[1] - MLR_STACK_LIGHT_KNOTS[0])/size, count: 2,
                     harmonics: MLR_STACK_LIGHT_HARMONICS, coef: Float64Array.from( d.light ), mirror: false };
      if ( d.radial !== undefined )
         g.interior.profile = { from: eps, step: (1 - eps)/(d.radial.length - 1), v: Float64Array.from( d.radial ) };
   }
   return g;
}

/*
 * The stack of a lattice of a source under adjust, or null.
 */
function MLRAdjustStack( adjust, lattice, sourceId )
{
   if ( adjust === null || adjust === undefined || adjust.stacks === undefined )
      return null;
   const e = adjust.stacks[MLRAdjustLadderKey( lattice, sourceId )];
   return (e !== undefined) ? e : null;
}

/*
 * D306 (design 7.45): the entry of a stack for one of its reflections alone:
 * where the edges were fitted, with that reflection's hole place, its vanes
 * crossing in its middle, its light and its move ( own: { order, at: [ dx, dy ]
 * px, light: Float64Array, centre, channel, amount (its class's in it when the
 * edges were fitted, or 0), fringe (0: none) and radial (null: none) of design
 * 7.46, map (D433: { angles, values }, or null) } ); the entry itself without them.
 */
function MLRStackOrder( stack, order )
{
   const v = (stack.edges !== undefined) ? stack.edges.orders[order] : undefined;
   if ( v === undefined )
      return stack;
   const at = order.split( "," ).map( q => Math.abs( Number( q ) ) );
   const amount = (stack.edges.amounts || {})[Math.max( at[0], at[1] ) + "," + Math.min( at[0], at[1] )];
   const each = MLRStackLightEach( stack, v );
   const e = Object.assign( {}, stack, {
      hole: [ stack.hole[0], stack.hole[1], v[2], v[3] ],
      own: { order, at: [ v[0], v[1] ], light: Float64Array.from( each ? v.slice( 4, 4 + MLR_STACK_PLACE_LIGHT ) : v.slice( 4 ) ), centre: stack.edges.centre,
             channel: stack.edges.channel || 0, amount: amount || 0, fringe: stack.edges.fringe || 0, radial: stack.edges.radial || null,
             map: (stack.edges.maps !== undefined && stack.edges.maps.orders[order] !== undefined) ? { angles: stack.edges.maps.angles, values: stack.edges.maps.orders[order] } : null } } );
   if ( stack.vanes !== undefined )
      e.vanes = Object.assign( {}, stack.vanes, { x: v[2], y: v[3] } );
   return e;
}

/*
 * D431 (design 7.92): whether the numbers v of a reflection hold a light of
 * its own for each place of the stack.
 */
function MLRStackLightEach( stack, v )
{
   return stack.copies.length > 1 && v.length === 4 + stack.copies.length*MLR_STACK_PLACE_LIGHT;
}

/*
 * D431: a stack's entry with nothing but its place k, all the light there: what
 * the exposures of that place alone would show.
 */
function MLRStackAt( stack, k )
{
   const c = stack.copies[k];
   const out = Object.assign( {}, stack, { copies: [ [ c[0], c[1], 1 ] ] } );
   if ( stack.edges === undefined )
      return out;
   out.edges = Object.assign( {}, stack.edges, { orders: {} } );
   if ( stack.edges.centres !== undefined )
   {
      out.edges.centre = stack.edges.centres[k];
      delete out.edges.centres;
   }
   if ( stack.edges.parts !== undefined )
      out.edges.parts = [ stack.edges.parts[k] ];
   const aside = (stack.edges.holes !== undefined) ? stack.edges.holes[k] : [ 0, 0 ];
   delete out.edges.holes;
   for ( const o of Object.keys( stack.edges.orders ) )
   {
      const was = stack.edges.orders[o];
      const v = [ was[0], was[1], Math.min( 0.4, Math.max( -0.4, was[2] + aside[0] ) ), Math.min( 0.4, Math.max( -0.4, was[3] + aside[1] ) ) ].concat( was.slice( 4 ) );
      const from = 4 + k*MLR_STACK_PLACE_LIGHT;
      out.edges.orders[o] = MLRStackLightEach( stack, v ) ? v.slice( 0, 4 ).concat( v.slice( from, from + MLR_STACK_PLACE_LIGHT ) ) : v;
   }
   return out;
}

/*
 * D431: whether a stack's light, or its hole (D435), differs from place to place.
 */
function MLRStackLightDiffers( stack )
{
   return stack.edges !== undefined && stack.copies.length > 1 &&
          (stack.edges.centres !== undefined || stack.edges.holes !== undefined || Object.keys( stack.edges.orders ).some( o => MLRStackLightEach( stack, stack.edges.orders[o] ) ));
}

/*
 * D433: the hole's edge (radii of the donut) that the maps of a stack's
 * reflections are measured from; 0: a filled disc.
 */
function MLRStackMapHole( stack )
{
   return (stack.hole[0] > 0) ? Math.min( 0.95, stack.hole[0]/stack.outer[0] ) : 0;
}

/*
 * D433: the map of the reflection a stack's entry is for (MLRStackOrder()), or
 * null. The arms' part follows the vanes as they are drawn (vanes, or null), while
 * these are the ones it was measured on.
 */
function MLRStackMap( lattice, stack, vanes )
{
   const own = stack.own;
   if ( own.map === null )
      return null;
   const eps = MLRStackMapHole( stack );
   const rings = MLRMapCount( eps, 0 );
   const at = own.order.split( "," );
   const u = MLROrderDirection( Number( at[0] ), Number( at[1] ), 1, 0, 0, lattice.phi || 0 );
   const angles = own.map.angles;
   const same = angles.length > 0 && vanes !== null && vanes !== undefined && vanes.mode !== "mask" && vanes.anglesDeg.length === angles.length &&
                angles.every( ( a, k ) => Math.abs( a - vanes.anglesDeg[k] ) < MLR_STACK_ARM_ANGLE );
   const offsets = same ? MLRVaneOffsets( vanes ) : null;
   const lines = same ? angles.map( ( a, k ) =>
   {
      const t = vanes.anglesDeg[k]*Math.PI/180 - Math.atan2( u.b, u.a );
      return { c: Math.cos( t ), s: Math.sin( t ), p: offsets[k] };
   } ) : [];
   return MLRNewMap( eps, lines, Float64Array.from( same ? own.map.values : own.map.values.slice( 0, rings ), v => v*MLR_STACK_MAP_UNIT ) );
}

/*
 * An adjust with the stack of pattern key set to fields (merged with what is
 * there; null: the entry removed).
 */
function MLRAdjustSetStack( adjust, key, fields )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   const stacks = f.stacks || {};
   if ( fields === null )
      delete stacks[key];
   else
      stacks[key] = Object.assign( {}, stacks[key] || {}, fields );
   f.stacks = stacks;
   return MLRNewAdjust( f );
}

/*
 * An adjust with one reflection of a found stack ticked or unticked; the
 * same adjust when the pattern has none.
 */
function MLRAdjustTickStack( adjust, key, order, on )
{
   const e = (adjust.stacks !== undefined) ? adjust.stacks[key] : undefined;
   if ( e === undefined )
      return adjust;
   const orders = e.orders.filter( o => o !== order );
   if ( on )
      orders.push( order );
   return MLRAdjustSetStack( adjust, key, { orders } );
}

/*
 * A lattice as one exposure draws it (D296): the pattern of lattice with
 * the stack's outer size and edge, its hole's size, edge and place (the same
 * in every reflection: the renderer's edge alignment), and without what was
 * measured on the smeared reflections of the stack: the interior templates
 * and rings, the edge alignment, the vane lines' tables and how the vane
 * shadows look (MLRStackVanes()). The amounts, the brightness slopes, the
 * edge tail and the vanes' angles stay. D306 (design 7.45): stack for one
 * reflection alone (MLRStackOrder()) carries its light, a template of its
 * own. D343: with fitted edges it is drawn in one wavelength.
 */
function MLRStackLattice( lattice, stack )
{
   const R = lattice.discRadius;
   const scale = stack.outer[0];
   const L = Object.assign( {}, lattice, {
      discRadius: R*scale, edgeWidth: stack.outer[1]*R, interior: null, ownRings: null, align: null, vaneLines: null } );
   const own = (stack.own !== undefined) ? stack.own : null;
   if ( own !== null )
   {
      const light = MLRStackLightNow( lattice, own );
      L.interior = { orders: { [own.order]: {
         rho0: MLR_STACK_LIGHT_KNOTS[0]/scale, step: (MLR_STACK_LIGHT_KNOTS[1] - MLR_STACK_LIGHT_KNOTS[0])/scale, count: 2,
         harmonics: (light.length - 2)/4, coef: light, mirror: false, centre: MLRStackLightCentre( lattice, own, scale ) } } };
   }
   // D343 (design 7.60): Fit edges measures the donut in the light of one
   // wavelength, and so it is drawn: the lattice fit's band, spread along the
   // direction to the star, would wash out the vanes across it
   if ( stack.edges !== undefined )
   {
      L.band = 0;
      L.passbandSamples = 1;
   }
   // D310, D311 (design 7.46): the edges' fringes and the pattern's profile
   if ( own !== null && own.fringe > 0 )
      L.fringe = own.fringe*R;
   if ( own !== null && own.radial !== null )
   {
      const from = (stack.hole[0] > 0) ? Math.min( 0.95, stack.hole[0]/scale ) : 0;
      L.interior.orders[own.order].profile = { from, step: (1 - from)/(own.radial.length - 1), v: Float64Array.from( own.radial ) };
   }
   // (D317: only Fit edges finds a hole that the lattice fit did not)
   const Mapped = () =>
   {
      const map = (own !== null) ? MLRStackMap( lattice, stack, L.vanes ) : null;
      if ( map !== null )
         L.interior.orders[own.order].map = map;
      return L;
   };
   if ( !(lattice.epsilon > 0) && !(stack.hole[0] > 0 && stack.edges !== undefined) )
   {
      L.holeEdgeWidth = -1;
      return Mapped();
   }
   L.vanes = MLRStackVanes( lattice.vanes, stack );
   if ( L.vanes !== null && L.vanes !== undefined && L.vanes.mode !== "mask" )
      L.vaneLines = MLRStackVaneLines( stack, L.vanes );
   L.epsilon = Math.min( 0.95, stack.hole[0]/scale );
   L.holeEdgeWidth = stack.hole[1]*R;
   if ( stack.hole[2] !== 0 || stack.hole[3] !== 0 )
   {
      L.align = {};
      if ( own !== null )
         L.align[own.order] = { tx: 0, ty: 0, outer: [ 0, 0, 0, 0, 0 ], hole: [ 0, stack.hole[2]/scale, stack.hole[3]/scale, 0, 0 ] };
      else for ( const c of MLROrderClasses( (lattice.maxOrder > 0) ? lattice.maxOrder : MLR_MAX_ORDER_DEFAULT ) )
         for ( const [ m, n ] of c.orders )
            L.align[m + "," + n] = { tx: 0, ty: 0, outer: [ 0, 0, 0, 0, 0 ], hole: [ 0, stack.hole[2]/scale, stack.hole[3]/scale, 0, 0 ] };
   }
   return Mapped();
}

/*
 * D306: the amount of an order's class in a channel of a lattice; 0 when it
 * has none.
 */
function MLRStackClassAmount( lattice, channel, order )
{
   const p = (lattice.perChannel || []).find( q => q !== null && q !== undefined && q.channel === channel );
   if ( p === undefined || p.amplitudes === undefined || p.amplitudes === null )
      return 0;
   const at = order.split( "," ).map( Number );
   const j = MLROrderClasses( (lattice.maxOrder > 0) ? lattice.maxOrder : MLR_MAX_ORDER_DEFAULT ).findIndex(
      c => c.orders.some( q => q[0] === at[0] && q[1] === at[1] ) );
   return (j >= 0 && p.amplitudes[j] > 0) ? p.amplitudes[j] : 0;
}

/*
 * D306: a reflection's light against its class's amount as it is now in
 * lattice: Refit amplitudes and another detection measure the amounts again,
 * the fitted light stays.
 */
function MLRStackLightNow( lattice, own )
{
   const now = (own.amount > 0) ? MLRStackClassAmount( lattice, own.channel, own.order ) : 0;
   return (now > 0) ? own.light.map( v => v*own.amount/now ) : own.light;
}

/*
 * D306: the point a reflection's light is measured from (stack.edges.centre,
 * radii along the image's axes) in the frame of its template: along the
 * order's outward direction and across it, in radii of the donut.
 */
function MLRStackLightCentre( lattice, own, scale )
{
   const at = own.order.split( "," );
   const u = MLROrderDirection( Number( at[0] ), Number( at[1] ), 1, 0, 0, lattice.phi || 0 );
   const len = Math.hypot( u.a, u.b )*scale;
   return [ (own.centre[0]*u.a + own.centre[1]*u.b)/len, (own.centre[1]*u.a - own.centre[0]*u.b)/len ];
}

/*
 * D299 (design 7.42): the vane shadows of one exposure's donut: at the angles
 * of vanes (a lattice's: fitted, a profile's or drawn by hand), as the stack
 * has them, else across the middle of its hole. In disc radii of the donut.
 * assumed: as at a lattice, the image does not show them. No vanes, or a
 * mask, are returned as given.
 */
function MLRStackVanes( vanes, stack )
{
   const found = MLRStackAngles( vanes, stack );
   if ( found !== null )
      vanes = { anglesDeg: found, mode: "model", source: (stack.vanes.given !== undefined && vanes !== null && vanes !== undefined) ? vanes.source : "found" };
   if ( vanes === null || vanes === undefined || vanes.mode === "mask" || !(vanes.anglesDeg.length > 0) || !(stack.hole[0] > 0) )
      return vanes;
   const v = (stack.vanes !== undefined) ? stack.vanes :
             { x: stack.hole[2], y: stack.hole[3], width: MLR_VANE_ASSUMED_WIDTH, depth: MLR_VANE_ASSUMED_DEPTH,
               blur: MLR_STACK_VANE_BLUR, measured: false };
   const scale = stack.outer[0];
   const out = MLRCopyVanes( { anglesDeg: vanes.anglesDeg, width: v.width/scale, depth: v.depth, flank: 0, mode: "model",
                               source: vanes.source, blur: v.blur/scale, assumed: v.measured !== true } );
   if ( v.x !== 0 || v.y !== 0 )
      out.shift = { x: v.x/scale, y: v.y/scale };
   return out;
}

/*
 * D347 (design 7.61): the vane lines (MLRVaneLinesOf()) of a stack whose
 * shadows' profile was measured, or null. In radii of the donut. The same
 * profile is the same object: its tables are kept by it. D404 (design 7.88):
 * for one reflection (MLRStackOrder()) with each arm where its shadow lies,
 * while vanes, the shadows as drawn, are the ones that was measured on.
 */
var s_MLRStackProfiles = new Map();

function MLRStackVaneLines( stack, vanes )
{
   const v = stack.vanes;
   if ( v === undefined || v.profile === undefined || v.measured !== true || !(v.depth > 0) || !(stack.hole[0] > 0) )
      return null;
   const scale = stack.outer[0];
   const key = v.profile.concat( [ scale ] ).join( "|" );
   let p = s_MLRStackProfiles.get( key );
   if ( p === undefined )
   {
      if ( s_MLRStackProfiles.size > 32 )
         s_MLRStackProfiles.clear();
      p = { kind: "fresnel", u0: v.profile[0], wF: v.profile[1]/scale, blur: v.profile[2]/scale, wFSeed: NaN };
      s_MLRStackProfiles.set( key, p );
   }
   const arms = (stack.own !== undefined && v.arms !== undefined) ? v.arms.orders[stack.own.order] : undefined;
   if ( arms === undefined || vanes.anglesDeg.length !== v.arms.angles.length ||
        v.arms.angles.some( ( a, k ) => !(Math.abs( a - vanes.anglesDeg[k] ) < MLR_STACK_ARM_ANGLE) ) )
      return { profile: p, offsets: null, placed: null, blurUnplaced: 0 };
   return { profile: p, offsets: { [stack.own.order]: arms.map( u => u/scale ) }, placed: { [stack.own.order]: arms.map( u => u !== 0 ) }, blurUnplaced: 0 };
}

/*
 * D316 (design 7.48): the angles (degrees) of the vanes Fit edges found in the
 * reflections of a stack's entry, where nothing else says them: vanes are
 * the lattice's (null: none); drawn by hand, or a profile's, they win. D344:
 * but for a profile's that Fit edges turned a little (given: as they were).
 * Else null.
 */
function MLRStackAngles( vanes, stack )
{
   if ( stack === null || stack === undefined || stack.vanes === undefined || stack.vanes.angles === undefined || !(stack.hole[0] > 0) )
      return null;
   if ( vanes !== null && vanes !== undefined )
   {
      const given = stack.vanes.given;
      const turned = given !== undefined && vanes.source !== "hand" && given.length === vanes.anglesDeg.length &&
                     given.every( ( a, k ) => Math.abs( a - vanes.anglesDeg[k] ) < 0.05 );
      if ( vanes.mode === "mask" || (vanes.source !== "found" && !turned) )
         return null;
   }
   return stack.vanes.angles;
}

/*
 * D300 (design 7.42): one exposure's donut (lattice: MLRStackLattice() under
 * the controls) with a reflection's own Blur b, -1 to 1: above 0 every edge
 * becomes wider by b MLR_STACK_BLUR_MOST radii, below 0 narrower by the share
 * -b of its width (-1: hard edges). The vane shadows follow the outer edge's
 * width; those the image does not show lose their own spread with it. The
 * lattice itself for b = 0.
 */
function MLRStackBlurred( lattice, b )
{
   if ( !(b > 0 || b < 0) )
      return lattice;
   const add = (b > 0) ? b*MLR_STACK_BLUR_MOST*lattice.discRadius : 0;
   const keep = (b < 0) ? Math.max( 0, 1 + b ) : 1;
   const L = Object.assign( {}, lattice, { edgeWidth: ((lattice.edgeWidth > 0) ? lattice.edgeWidth : 0)*keep + add } );
   if ( lattice.holeEdgeWidth >= 0 )
      L.holeEdgeWidth = lattice.holeEdgeWidth*keep + add;
   if ( keep < 1 && lattice.vanes !== null && lattice.vanes !== undefined && lattice.vanes.blur > 0 )
      L.vanes = Object.assign( {}, lattice.vanes, { blur: lattice.vanes.blur*keep } );
   // D347: a measured profile, the wider edge as Soften edges widens it
   const lines = lattice.vaneLines;
   if ( lines !== undefined && lines !== null && lines.profile !== undefined && lines.profile !== null )
   {
      const soften = (lines.soften > 0) ? lines.soften : 0;
      const more = add/lattice.discRadius;
      L.vaneLines = Object.assign( {}, lines, (keep < 1) ? { profile: Object.assign( {}, lines.profile, { blur: lines.profile.blur*keep } ) } :
                                                           { soften: Math.sqrt( soften*soften + more*more ) } );
   }
   return L;
}

/*
 * D300: true when the reflection of an entry key (MLRAdjustReflectionKey())
 * of a source is drawn as stacked donuts under adjust.
 */
function MLRAdjustIsStacked( adjust, sourceId, key )
{
   if ( adjust === null || adjust === undefined || adjust.stacks === undefined )
      return false;
   const second = key.indexOf( "2:" ) === 0;
   const e = adjust.stacks[sourceId + (second ? "#2" : "")];
   return e !== undefined && e.orders.indexOf( second ? key.slice( 2 ) : key ) >= 0;
}

/*
 * D296: the report's lines of the stacked reflections under adjust, and
 * (D342) of those added by hand.
 */
function MLRAdjustStackLines( adjust )
{
   const lines = [];
   const Signed = x => ((x < 0) ? "-" : "+") + Math.abs( x ).toFixed( 0 );
   for ( const key of Object.keys( (adjust !== null && adjust !== undefined && adjust.stacks) || {} ) )
   {
      const e = adjust.stacks[key];
      const at = e.copies.map( c => "(" + Signed( c[0] ) + ", " + Signed( c[1] ) + ") px at " + (100*c[2]).toFixed( 0 ) + " %" ).join( ", " );
      // D299: the vane shadows fitted in the donuts
      const v = e.vanes;
      const P = x => (100*x).toFixed( 1 ) + " %";
      lines.push( key + ((e.copies.length > 1) ? " stacked reflections: " + e.copies.length + " places, " + at + "; " : " reflections: ") +
                  // D306: the edges fitted
                  ((e.edges !== undefined) ? "edges fitted, the outer edge at " + P( e.outer[0] ) +
                                             ((e.hole[0] > 0) ? ", the hole's at " + P( e.hole[0] ) : "") + " of the radius; " : "") +
                  ((v !== undefined) ? "vanes " + (v.measured ? "measured" : "not measured") + ", crossing at (" + v.x.toFixed( 3 ) + ", " +
                                       v.y.toFixed( 3 ) + ") radii, depth " + v.depth.toFixed( 2 ) +
                                       ((v.profile !== undefined) ? ", their profile measured" : "") +
                                       ((v.arms !== undefined) ? ", each arm in its place in " + Object.keys( v.arms.orders ).length + " of the reflections" : "") + "; " : "") +
                  // D312: the reflection in the middle
                  ((e.edges !== undefined && e.edges.ghosts !== undefined) ? Object.keys( e.edges.ghosts ).map( k =>
                     "around the star " + ((e.edges.ghosts[k].copies !== undefined) ? e.edges.ghosts[k].copies.length + " donuts" : "a donut") + " of " +
                     (e.edges.ghosts[k].R*e.edges.ghosts[k].outer[0]).toFixed( 1 ) + " px, its hole at " +
                     P( e.edges.ghosts[k].hole[0]/e.edges.ghosts[k].outer[0] ) + " of that; " ).join( "" ) : "") +
                  ((e.orders.length === 0) ? "no reflection drawn so" :
                                             "drawn so: " + e.orders.map( o => "(" + o + ")" ).join( " " )) );
   }
   const colours = (adjust !== null && adjust !== undefined && adjust.colours) || {};
   for ( const id of Object.keys( colours ) )
      lines.push( id + " second colour of the filter: a grid " + colours[id].t.toFixed( 3 ) + " times as wide, " + ((colours[id].by === "hand") ? "set by hand" : "found") );
   for ( const key of Object.keys( (adjust !== null && adjust !== undefined && adjust.places) || {} ) )
      lines.push( key + ((key.slice( -2 ) === "#2" && colours[key.slice( 0, -2 )] !== undefined) ? " reflections of the second colour: " : " reflections added by hand: ") + Object.keys( adjust.places[key] ).map( o => "(" + o + ")" ).join( " " ) );
   return lines;
}

#define MLR_MARKED_MAX_ENTRIES   4      // maxSources: marked patterns
#define MLR_MARKED_MAX_MARKS     6      // markMax
#define MLR_MARKED_MAX_MANUAL    4      // M11r (D231): manualMax, the reflections of a manual lattice

/*
 * M10e (design 7.21, D57): the patterns marked by hand, validated: at most
 * 4 entries of { marks: [ [ x, y, ring ] ] (1 to 6; ring 0 to 6), star:
 * [ x, y ] | null, starBy: "auto" | "click", fit: null | { K, s, c: [ x, y
 * ], R, sumZ, ratio, kept: "fit" | "marks" } } (fit: the fingerprint of the
 * image the marks were fitted on). A bad value is an error.
 *
 * M11h (design 7.29, D143): two optional fields, kept only when set, so
 * that an entry made before M11h keeps its exact text: rules (1: M10e's
 * rules, as an entry without the field; 2: those of design 7.29; an entry
 * with 1 is read as one without it) and middle ([ x, y ]: the user's mark
 * for the pattern's middle, image px; rules 2 only).
 */
function MLRNewMarked( list )
{
   if ( !Array.isArray( list ) )
      throw new Error( "MLRNewAdjust(): marked must be a list" );
   if ( list.length > MLR_MARKED_MAX_ENTRIES )
      throw new Error( "MLRNewAdjust(): at most " + MLR_MARKED_MAX_ENTRIES + " marked patterns" );
   const Finite = v => typeof v === "number" && isFinite( v );
   return list.map( ( e, k ) =>
   {
      const where = "MLRNewAdjust(): marked[" + k + "]";
      if ( e === null || typeof e !== "object" )
         throw new Error( where + " must be an object" );
      for ( const key in e )
         if ( [ "marks", "star", "starBy", "fit", "rules", "middle", "sizes", "ringBy", "optic", "vanes", "ghost" ].indexOf( key ) < 0 )
            throw new Error( where + ": unknown field " + key );
      const marks = e.marks;
      if ( !Array.isArray( marks ) || marks.length < 1 || marks.length > MLR_MARKED_MAX_MARKS ||
           marks.some( m => !Array.isArray( m ) || m.length !== 3 || !Finite( m[0] ) || !Finite( m[1] ) ||
                            !(Number.isInteger( m[2] ) && m[2] >= 0 && m[2] <= 6) ) )
         throw new Error( where + ".marks must be 1 to " + MLR_MARKED_MAX_MARKS + " of [ x, y, ring ] (ring 0 to 6)" );
      const star = (e.star === undefined) ? null : e.star;
      if ( star !== null && (!Array.isArray( star ) || star.length !== 2 || !Finite( star[0] ) || !Finite( star[1] )) )
         throw new Error( where + ".star must be [ x, y ] or null" );
      const starBy = (e.starBy === undefined) ? "auto" : e.starBy;
      // M11r (D229, D230): a manual lattice's star may be placed where no
      // star could be measured
      if ( starBy !== "auto" && starBy !== "click" && !(starBy === "placed" && e.rules === 3) )
         throw new Error( where + ".starBy must be \"auto\" or \"click\" (\"placed\" with rules 3)" );
      let fit = (e.fit === undefined) ? null : e.fit;
      if ( fit !== null )
      {
         const ok = typeof fit === "object" && [ "K", "s", "R", "sumZ", "ratio" ].every( key => Finite( fit[key] ) ) &&
                    Array.isArray( fit.c ) && fit.c.length === 2 && Finite( fit.c[0] ) && Finite( fit.c[1] ) &&
                    (fit.kept === "fit" || fit.kept === "marks") &&
                    Object.keys( fit ).every( key => [ "K", "s", "c", "R", "sumZ", "ratio", "kept" ].indexOf( key ) >= 0 );
         if ( !ok )
            throw new Error( where + ".fit must be null or { K, s, c: [ x, y ], R, sumZ, ratio, kept }" );
         fit = { K: fit.K, s: fit.s, c: [ fit.c[0], fit.c[1] ], R: fit.R, sumZ: fit.sumZ, ratio: fit.ratio, kept: fit.kept };
      }
      const out = { marks: marks.map( m => [ m[0], m[1], m[2] ] ), star: (star !== null) ? [ star[0], star[1] ] : null, starBy, fit };
      // M11h (D143): rules and middle, only when set
      const rules = (e.rules === undefined || e.rules === null) ? 1 : e.rules;
      if ( rules !== 1 && rules !== 2 && rules !== 3 )
         throw new Error( where + ".rules must be 1, 2 or 3" );
      const middle = (e.middle === undefined) ? null : e.middle;
      if ( middle !== null && (!Array.isArray( middle ) || middle.length !== 2 || !Finite( middle[0] ) || !Finite( middle[1] )) )
         throw new Error( where + ".middle must be [ x, y ] or null" );
      if ( middle !== null && rules === 1 )
         throw new Error( where + ".middle needs rules 2 or 3" );
      if ( rules !== 3 )
         for ( const key of [ "sizes", "ringBy", "optic", "vanes", "ghost" ] )
            if ( e[key] !== undefined )
               throw new Error( where + "." + key + " needs rules 3" );
      if ( rules === 2 )
         out.rules = 2;
      if ( rules === 3 )
      {
         // M11r (design 7.35, D229): the manual lattice's fields, in order
         out.rules = 3;
         if ( marks.length > MLR_MARKED_MAX_MANUAL )
            throw new Error( where + ".marks: at most " + MLR_MARKED_MAX_MANUAL + " reflections" );
         const sizes = e.sizes;
         if ( !Array.isArray( sizes ) || sizes.length !== marks.length ||
              sizes.some( q => !Array.isArray( q ) || q.length !== 2 || !Finite( q[0] ) || !(q[0] > 0) || !Finite( q[1] ) ||
                               q[1] < 0 || q[1] >= q[0] ) )
            throw new Error( where + ".sizes must be one [ R, hole ] per mark (R > 0, 0 <= hole < R)" );
         const ringBy = e.ringBy;
         if ( !Array.isArray( ringBy ) || ringBy.length !== marks.length || ringBy.some( v => v !== "auto" && v !== "user" ) )
            throw new Error( where + ".ringBy must be one \"auto\" or \"user\" per mark" );
         if ( e.optic !== "refractor" && e.optic !== "reflector" )
            throw new Error( where + ".optic must be \"refractor\" or \"reflector\"" );
         if ( typeof e.vanes !== "boolean" )
            throw new Error( where + ".vanes must be true or false" );
         out.sizes = sizes.map( q => [ q[0], q[1] ] );
         out.ringBy = ringBy.slice();
         out.optic = e.optic;
         out.vanes = e.vanes;
         const ghost = (e.ghost === undefined) ? null : e.ghost;
         if ( ghost !== null )
         {
            if ( !Array.isArray( ghost ) || ghost.length !== 4 || !ghost.every( Finite ) || !(ghost[2] > 0) || ghost[3] < 0 ||
                 ghost[3] >= ghost[2] )
               throw new Error( where + ".ghost must be [ x, y, R, hole ] (R > 0, 0 <= hole < R) or absent" );
            out.ghost = ghost.slice();
         }
      }
      if ( middle !== null )
         out.middle = [ middle[0], middle[1] ];
      return out;
   } );
}

/*
 * M11h (design 7.29, D143): the rules of a marked entry: 2 for those of
 * design 7.29, else 1 (M10e's, every entry made before M11h).
 */
function MLRMarkedRules( entry )
{
   // M11r (design 7.35, D229): 3 for a manual lattice
   if ( entry !== null && entry !== undefined && entry.rules === 3 )
      return 3;
   return (entry !== null && entry !== undefined && entry.rules === 2) ? 2 : 1;
}

/*
 * M10e: an adjust with marked entry index replaced by entry (index -1, or
 * past the end: appended).
 */
function MLRAdjustSetMarked( adjust, index, entry )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   const list = f.marked || [];
   if ( index >= 0 && index < list.length )
      list[index] = entry;
   else
      list.push( entry );
   f.marked = list;
   return MLRNewAdjust( f );
}

/*
 * M11a (D73): an adjust with a star added at (x, y), or without added star
 * index.
 */
function MLRAdjustAddStar( adjust, x, y )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   f.added = (f.added || []).concat( [ [ x, y ] ] );
   return MLRNewAdjust( f );
}

function MLRAdjustRemoveStar( adjust, index )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   const list = f.added || [];
   if ( index >= 0 && index < list.length )
      list.splice( index, 1 );
   if ( list.length > 0 )
      f.added = list;
   else
      delete f.added;
   return MLRNewAdjust( f );
}

/*
 * M11m (design 7.31, D185): the box "Centre reflection" of a source: 0, 1,
 * or undefined (automatic).
 */
function MLRAdjustCentre( adjust, sourceId )
{
   if ( adjust === null || adjust === undefined || adjust.centre === undefined )
      return undefined;
   return adjust.centre[sourceId];
}

/*
 * M11m (D185): an adjust with the box of a source set to value (0 or 1), or
 * back to automatic (undefined or null).
 */
function MLRAdjustSetCentre( adjust, sourceId, value )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   const map = f.centre || {};
   if ( value === undefined || value === null )
      delete map[sourceId];
   else
      map[sourceId] = value ? 1 : 0;
   if ( Object.keys( map ).length > 0 )
      f.centre = map;
   else
      delete f.centre;
   return MLRNewAdjust( f );
}

/*
 * M11a (D89): an adjust with the source at (x, y) deleted, or with deleted
 * entry index restored.
 */
function MLRAdjustDeleteSource( adjust, x, y )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   f.deleted = (f.deleted || []).concat( [ [ x, y ] ] );
   return MLRNewAdjust( f );
}

function MLRAdjustRestoreSource( adjust, index )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   const list = f.deleted || [];
   if ( index >= 0 && index < list.length )
      list.splice( index, 1 );
   if ( list.length > 0 )
      f.deleted = list;
   else
      delete f.deleted;
   return MLRNewAdjust( f );
}

/*
 * D357: an adjust with the added star or the hand-drawn pattern at (x, y)
 * disabled, or without disabled entry index.
 */
function MLRAdjustDisableOwn( adjust, x, y )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   f.off = (f.off || []).concat( [ [ x, y ] ] );
   return MLRNewAdjust( f );
}

function MLRAdjustEnableOwn( adjust, index )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   f.off = (f.off || []).filter( ( p, k ) => k !== index );
   return MLRNewAdjust( f );
}

/*
 * M10e: an adjust without marked entry index.
 */
function MLRAdjustRemoveMarked( adjust, index )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   const list = f.marked || [];
   if ( index >= 0 && index < list.length )
      list.splice( index, 1 );
   if ( list.length > 0 )
      f.marked = list;
   else
      delete f.marked;
   return MLRNewAdjust( f );
}

/*
 * M10c: true for a reflection key: "m,n" or "2:m,n" (whole numbers, not
 * 0,0) or "G" and a whole number.
 */
function MLRReflectionKeyValid( key )
{
   if ( /^G[0-9]+$/.test( key ) )
      return true;
   const m = /^(2:)?(-?[0-9]+),(-?[0-9]+)$/.exec( key );
   return m !== null && !(Number( m[2] ) === 0 && Number( m[3] ) === 0);
}

/*
 * The validated, sparse reflections map (design 7.20, "Data model"):
 * fields at their default are not stored, an entry with none left is
 * dropped and so is a source without entries; an angle goes with its
 * strength; a "by" group is kept only for a group that is not at its
 * default. Sources, keys and fields in a fixed order (the JSON form
 * round-trips bit for bit). A bad value is an error, as for every control.
 */
function MLRNewReflections( map )
{
   const out = {};
   for ( const id of Object.keys( map ).sort() )
   {
      const entries = map[id] || {};
      const keep = {};
      for ( const key of Object.keys( entries ).sort() )
      {
         if ( !MLRReflectionKeyValid( key ) )
            throw new Error( "MLRNewAdjust(): reflections." + id + ": \"" + key + "\" is not a reflection key" );
         const e = entries[key] || {};
         for ( const k in e )
            if ( MLR_REFLECTION_FIELDS[k] === undefined && k !== "nudge" && k !== "hole" && k !== "by" )
               throw new Error( "MLRNewAdjust(): reflections." + id + "." + key + ": unknown field " + k );
         const ghost = key.charAt( 0 ) === "G";
         if ( ghost && ((e.bowl !== undefined && Number( e.bowl ) !== 0) || (e.saddle !== undefined && Number( e.saddle ) !== 0)) )
            throw new Error( "MLRNewAdjust(): reflections." + id + "." + key + ": a ghost takes no smooth shape" );
         const r = {};
         for ( const k in MLR_REFLECTION_FIELDS )
         {
            if ( e[k] === undefined || e[k] === null )
               continue;
            const v = Number( e[k] );
            const range = MLR_REFLECTION_FIELDS[k];
            const ok = (MLR_REFLECTION_ANGLES[k] !== undefined) ? (v >= range[0] && v < range[1]) :
                       (v >= range[0] && v <= range[1] && ((k !== "off" && k !== "on") || v === 0 || v === 1));
            if ( !ok )
               throw new Error( "MLRNewAdjust(): reflections." + id + "." + key + "." + k + " = " + e[k] + " is outside " +
                                range[0] + " ... " + range[1] );
            if ( v !== range[2] )
               r[k] = v;
         }
         for ( const a in MLR_REFLECTION_ANGLES )
            if ( r[MLR_REFLECTION_ANGLES[a]] === undefined )
               delete r[a];
         if ( e.nudge !== undefined && e.nudge !== null )
         {
            const d = e.nudge;
            if ( !Array.isArray( d ) || d.length !== 2 || !isFinite( d[0] ) || !isFinite( d[1] ) ||
                 Math.abs( d[0] ) > MLR_REFLECTION_NUDGE_MAX || Math.abs( d[1] ) > MLR_REFLECTION_NUDGE_MAX )
               throw new Error( "MLRNewAdjust(): reflections." + id + "." + key + ".nudge must be [ dx, dy ] within +/- " +
                                MLR_REFLECTION_NUDGE_MAX + " px" );
            if ( Number( d[0] ) !== 0 || Number( d[1] ) !== 0 )
               r.nudge = [ Number( d[0] ), Number( d[1] ) ];
         }
         // M11n (design 7.31, D191): Hole moved, [ dx, dy ] image px
         if ( e.hole !== undefined && e.hole !== null )
         {
            const d = e.hole;
            if ( !Array.isArray( d ) || d.length !== 2 || !isFinite( d[0] ) || !isFinite( d[1] ) ||
                 Math.abs( d[0] ) > MLR_REFLECTION_HOLE_MAX || Math.abs( d[1] ) > MLR_REFLECTION_HOLE_MAX )
               throw new Error( "MLRNewAdjust(): reflections." + id + "." + key + ".hole must be [ dx, dy ] within +/- " +
                                MLR_REFLECTION_HOLE_MAX + " px" );
            if ( Number( d[0] ) !== 0 || Number( d[1] ) !== 0 )
               r.hole = [ Number( d[0] ), Number( d[1] ) ];
         }
         const by = e.by || {};
         for ( const g in by )
            if ( MLR_REFLECTION_GROUPS[g] === undefined || (by[g] !== "hand" && by[g] !== "suggested") )
               throw new Error( "MLRNewAdjust(): reflections." + id + "." + key + ".by." + g + " must be \"hand\" or \"suggested\"" );
            else if ( MLR_REFLECTION_HAND_ONLY.indexOf( g ) >= 0 && by[g] !== "hand" )
               // M11f (D128): the floor per reflection is set by hand only
               // (M11n's edge values were too, until M11o, D202)
               throw new Error( "MLRNewAdjust(): reflections." + id + "." + key + ".by." + g + " must be \"hand\"" );
         const keptBy = {};
         for ( const g of Object.keys( MLR_REFLECTION_GROUPS ) )
            if ( by[g] !== undefined && MLR_REFLECTION_GROUPS[g].some( k => r[k] !== undefined ) )
               keptBy[g] = by[g];
         if ( Object.keys( r ).length === 0 )
            continue;
         if ( Object.keys( keptBy ).length > 0 )
            r.by = keptBy;
         keep[key] = r;
      }
      if ( Object.keys( keep ).length > 0 )
         out[id] = keep;
   }
   return out;
}

/*
 * M10c: the key of order (m,n) of a lattice ("2:m,n" for a second surface)
 * and of a removed ghost ("G" and its radius rounded to a pixel).
 */
function MLRAdjustReflectionKey( lattice, m, n )
{
   return ((lattice !== null && lattice !== undefined && lattice.surface === 2) ? "2:" : "") + m + "," + n;
}

function MLRAdjustGhostKey( ghost )
{
   return "G" + Math.round( ghost.R0 );
}

/*
 * D327: the name of a reflection around source sourceId's star, by its key:
 * order (0,0), like the others' names, and its radius: there can be several.
 */
function MLRAdjustGhostName( sourceId, key )
{
   return sourceId + " (0,0) " + key.slice( 1 ) + " px";
}

/*
 * M11j (design 7.30, D162): whether vane shadows are drawn for reflection
 * key of source sourceId under adjust (result: the pipeline's): its lattice
 * (a "2:" key: the second surface's), or the removed ghost of that key, has
 * vane shadows in the model (not in mask mode), and vaneStrength is above 0.
 * D286: with vanes drawn by hand, every lattice, and a ghost with a hole.
 */
function MLRAdjustVanesDrawn( result, adjust, sourceId, key )
{
   if ( result === null || result === undefined || adjust === null || adjust === undefined || !(adjust.vaneStrength > 0) )
      return false;
   const src = (result.sources || []).find( s => s.id === sourceId );
   if ( src === undefined )
      return false;
   const hand = MLRAdjustHandVanes( adjust );
   let v = null;
   if ( key.charAt( 0 ) === "G" )
   {
      const R = Number( key.slice( 1 ) );
      const g = MLRAdjustGhosts( src, adjust ).find( q => Math.abs( Math.round( q.R0 ) - R ) <= Math.max( 2, 0.02*R ) );
      v = (g !== undefined && g.vanes !== undefined) ? g.vanes : null;
      const donut = (g !== undefined) ? MLRAdjustGhostDonut( g, adjust ) : null;
      if ( donut !== null && donut.vanes !== undefined )
         return true;
      if ( hand !== null && g !== undefined && g.epsilon > 0 )
         return true;
   }
   else
   {
      const second = key.indexOf( "2:" ) === 0;
      const L = MLRWithColours( src.lattices || [], adjust ).find( q => (q.surface === 2) === second );
      v = (L !== undefined && L.vanes !== undefined) ? L.vanes : null;
      if ( hand !== null && L !== undefined )
         return true;
      // D316: found by Fit edges, in the reflections drawn so
      if ( L !== undefined && MLRAdjustIsStacked( adjust, sourceId, key ) && MLRStackAngles( v, MLRAdjustStack( adjust, L, sourceId ) ) !== null )
         return true;
   }
   return v !== null && v.mode !== "mask";
}

/*
 * M10c: the entry of a reflection with every field filled (defaults where
 * not stored), or null when it has none. A ghost key matches a stored key
 * within max( 2 px, 2 % ) of its radius, as ghostEdges does.
 */
function MLRAdjustReflection( adjust, sourceId, key )
{
   if ( adjust === null || adjust === undefined || adjust.reflections === undefined )
      return null;
   const map = adjust.reflections[sourceId];
   if ( map === undefined )
      return null;
   let e = map[key];
   if ( e === undefined && key.charAt( 0 ) === "G" )
   {
      const R = Number( key.slice( 1 ) );
      for ( const k in map )
         if ( k.charAt( 0 ) === "G" && Math.abs( Number( k.slice( 1 ) ) - R ) <= Math.max( 2, 0.02*R ) )
         {
            e = map[k];
            break;
         }
   }
   if ( e === undefined )
      return null;
   const out = {};
   for ( const k in MLR_REFLECTION_FIELDS )
      out[k] = (e[k] !== undefined) ? e[k] : MLR_REFLECTION_FIELDS[k][2];
   out.nudge = (e.nudge !== undefined) ? e.nudge.slice() : [ 0, 0 ];
   // M11n (D191)
   out.hole = (e.hole !== undefined) ? e.hole.slice() : [ 0, 0 ];
   out.by = Object.assign( {}, e.by || {} );
   return out;
}

/*
 * D369 (design 7.76): whether Ghost correction is off: the reflections around
 * the stars stay in the image, but for those enabled one by one.
 */
function MLRAdjustGhostsLeft( adjust )
{
   return adjust !== null && adjust !== undefined && adjust.ghosts === 0;
}

/*
 * D369: an adjust with Ghost correction on or off, for all of them: what was
 * enabled or disabled one by one is forgotten.
 */
function MLRAdjustSetGhosts( adjust, on )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   for ( const id in (f.reflections || {}) )
      for ( const key in f.reflections[id] )
         if ( key.charAt( 0 ) === "G" )
         {
            delete f.reflections[id][key].on;
            delete f.reflections[id][key].off;
         }
   if ( on )
   {
      delete f.ghosts;
      for ( const id in (f.centre || {}) )
         if ( f.centre[id] === 0 )
            delete f.centre[id];
   }
   else
      f.ghosts = 0;
   return MLRNewAdjust( f );
}

/*
 * D368 (design 7.75): whether a reflection is disabled: listed, and left in
 * the image as it is. D369: a ghost also while Ghost correction is off, unless
 * it was enabled by itself.
 */
function MLRAdjustReflectionOff( adjust, sourceId, key )
{
   const e = MLRAdjustReflection( adjust, sourceId, key );
   if ( key.charAt( 0 ) === "G" && MLRAdjustGhostsLeft( adjust ) )
      return e === null || e.on !== 1;
   return e !== null && e.off === 1;
}

/*
 * D368: an adjust with a reflection disabled or enabled again, its other values
 * kept.
 */
function MLRAdjustSetReflectionUsed( adjust, sourceId, key, used )
{
   if ( key.charAt( 0 ) === "G" && MLRAdjustGhostsLeft( adjust ) )
      return MLRAdjustSetReflection( adjust, sourceId, key, { on: used ? 1 : 0, off: 0 }, "hand" );
   return MLRAdjustSetReflection( adjust, sourceId, key, { off: used ? 0 : 1 }, "hand" );
}

/*
 * D368: how many reflections of adjust are disabled one by one ({ off }) and how
 * many have values of their own that are drawn ({ own }).
 */
function MLRAdjustReflectionCounts( adjust )
{
   const out = { off: 0, own: 0 };
   const map = (adjust !== null && adjust !== undefined && adjust.reflections) || {};
   for ( const id in map )
      for ( const key in map[id] )
      {
         const e = map[id][key];
         if ( MLRAdjustReflectionOff( adjust, id, key ) )
            out.off += (e.off === 1) ? 1 : 0;
         else if ( Object.keys( e ).some( k => k !== "on" && k !== "off" && k !== "by" ) )
            ++out.own;
      }
   return out;
}

/*
 * M10c: the render form of an entry (design 7.20, "The four controls"):
 * { amount, sx, sy, bowl, axx, axy, dx, dy, shaped } with
 *    P = 1 + sx u + sy v + bowl ( 2 rho^2 - 1 - eps^2 )/( 1 - eps^2 )
 *          + axx ( u^2 - v^2 ) + axy 2 u v
 * (sx, sy) = slope ( cos, sin )( slopeAngle ), ( axx, axy ) = saddle ( cos,
 * sin )( 2 saddleAngle ); shaped: false when P is 1 everywhere; floor
 * (M11f, D128: the value added to the background floor's level under it;
 * it draws nothing); vane (M11j, D161: the factor on its vane shadows, 1
 * when the entry holds none); M11n (design 7.31, D188 to D191): rim, edge,
 * soft, hx, hy (Hole moved, px), hs (D309: Hole size) and edges (true when one of them is set;
 * MLRReflectionEdgeOptions() draws them); blur (D300: MLRStackBlurred(), of
 * a reflection drawn as stacked donuts alone); off (D368: disabled; an amount
 * of 0 and nothing else). null for no entry.
 */
function MLRAdjustReflectionTerms( entry )
{
   if ( entry === null || entry === undefined )
      return null;
   if ( entry.off === 1 )
      return { amount: 0, sx: 0, sy: 0, bowl: 0, axx: 0, axy: 0, dx: 0, dy: 0, floor: 0, vane: 1, rim: 0, edge: 0, soft: 0, hx: 0, hy: 0, hs: 0,
               blur: 0, shaped: false, edges: false, off: true };
   const ts = entry.slopeAngle*Math.PI/180;
   const ta = 2*entry.saddleAngle*Math.PI/180;
   const t = {
      amount: entry.amount,
      sx: entry.slope*Math.cos( ts ), sy: entry.slope*Math.sin( ts ),
      bowl: entry.bowl,
      axx: entry.saddle*Math.cos( ta ), axy: entry.saddle*Math.sin( ta ),
      dx: entry.nudge[0], dy: entry.nudge[1],
      floor: (entry.floor !== undefined) ? entry.floor : 0,
      vane: (entry.vane !== undefined) ? entry.vane : 1,
      rim: (entry.rim !== undefined) ? entry.rim : 0,
      edge: (entry.edge !== undefined) ? entry.edge : 0,
      soft: (entry.soft !== undefined) ? entry.soft : 0,
      hx: (entry.hole !== undefined) ? entry.hole[0] : 0,
      hy: (entry.hole !== undefined) ? entry.hole[1] : 0,
      hs: (entry.holeSize !== undefined) ? entry.holeSize : 0,
      blur: (entry.blur !== undefined) ? entry.blur : 0
   };
   t.shaped = t.sx !== 0 || t.sy !== 0 || t.bowl !== 0 || t.axx !== 0 || t.axy !== 0;
   t.edges = t.rim !== 0 || t.edge !== 0 || t.soft !== 0 || t.hx !== 0 || t.hy !== 0 || t.hs !== 0;
   return t;
}

/*
 * M10c: the report lines of the per-reflection values (design 7.20, "Report,
 * properties and the icon"): one per reflection, with how each group was
 * set; a count; the smooth-shape warning when a shape is set. [] when none.
 * M11j (D162): vaned( sourceId, key ), when given, says whether vane
 * shadows are drawn for that reflection; a vane value where none are reads
 * "not used". M11l (D179): a vane value reads how it was set. M11n
 * (D192): the edge values set, on one line with how they were set (M11o,
 * D202: by hand or suggested).
 */
function MLRAdjustReflectionLines( adjust, vaned )
{
   const lines = [];
   if ( adjust === null || adjust === undefined )
      return lines;
   let count = 0;
   let suggested = 0;
   let hand = 0;
   let shaped = 0;
   let vanes = 0;
   let off = 0;
   const By = ( e, g ) => (e.by !== undefined && e.by[g] === "suggested") ? "suggested" : "by hand";
   for ( const id of Object.keys( adjust.reflections || {} ) )
      for ( const key of Object.keys( adjust.reflections[id] ) )
      {
         const e = adjust.reflections[id][key];
         const name = (key.charAt( 0 ) === "G") ? MLRAdjustGhostName( id, key ) : id + " (" + key + ")";
         // D368, D369
         if ( MLRAdjustReflectionOff( adjust, id, key ) )
         {
            if ( e.off === 1 )
            {
               lines.push( name + ": disabled, left in the image" );
               ++off;
            }
            continue;
         }
         const parts = [];
         if ( e.on === 1 && MLRAdjustGhostsLeft( adjust ) )
            lines.push( name + ": enabled, Ghost correction is off for the others" );
         if ( Object.keys( e ).every( k => k === "on" || k === "off" ) )
            continue;
         const Count = g => (By( e, g ) === "suggested") ? ++suggested : ++hand;
         if ( e.amount !== undefined )
         {
            parts.push( "amount " + e.amount.toFixed( 2 ) + " (" + By( e, "amount" ) + ")" );
            Count( "amount" );
         }
         if ( e.slope !== undefined )
         {
            parts.push( "slope " + e.slope.toFixed( 2 ) + " at " + Math.round( e.slopeAngle || 0 ) + " deg (" + By( e, "slope" ) + ")" );
            Count( "slope" );
         }
         if ( e.bowl !== undefined || e.saddle !== undefined )
         {
            const s = [];
            if ( e.bowl !== undefined )
               s.push( "centre <> edge " + e.bowl.toFixed( 2 ) );
            if ( e.saddle !== undefined )
               s.push( "saddle " + e.saddle.toFixed( 2 ) + " at " + Math.round( e.saddleAngle || 0 ) + " deg" );
            parts.push( "shape: " + s.join( ", " ) + " (" + By( e, "shape" ) + ")" );
            Count( "shape" );
            ++shaped;
         }
         if ( e.nudge !== undefined )
         {
            parts.push( "moved (" + (e.nudge[0] >= 0 ? "+" : "") + e.nudge[0].toFixed( 2 ) + ", " + (e.nudge[1] >= 0 ? "+" : "") +
                        e.nudge[1].toFixed( 2 ) + ") px (" + By( e, "nudge" ) + ")" );
            Count( "nudge" );
         }
         // M11f (D131): the floor per reflection, and whether it is used
         if ( e.floor !== undefined )
         {
            parts.push( "floor " + ((e.floor >= 0) ? "+" : "") + e.floor.toFixed( 2 ) + " (by hand" +
                        (MLRAdjustFloorOn( adjust ) ? "" : "; not used: the floor is off") + ")" );
            ++hand;
         }
         // M11j (D162): the vane value, and whether it is used; M11l (D179):
         // how it was set
         if ( e.vane !== undefined )
         {
            const used = typeof vaned !== "function" || vaned( id, key ) === true;
            parts.push( "vane shadows " + e.vane.toFixed( 2 ) + (used ? " (" + By( e, "vane" ) + ")" :
                                                                        " (not used: no vane shadows are drawn)") );
            Count( "vane" );
            ++vanes;
         }
         // M11n (design 7.31, D192): the edge values; M11o (design 7.32,
         // D202): by hand or suggested
         const edges = MLRAdjustEdgesText( e );
         if ( edges.length > 0 )
         {
            parts.push( edges + " (" + By( e, "edges" ) + ")" );
            Count( "edges" );
         }
         // D309: the hole's size
         if ( e.holeSize !== undefined )
         {
            parts.push( "hole size " + ((e.holeSize >= 0) ? "+" : "-") + (100*Math.abs( e.holeSize )).toFixed( 1 ) + " % (by hand)" );
            ++hand;
         }
         // D300: the stacked donuts' blur, and whether it is used
         if ( e.blur !== undefined )
         {
            parts.push( "blur " + ((e.blur >= 0) ? "+" : "") + e.blur.toFixed( 2 ) + " (by hand" +
                        (MLRAdjustIsStacked( adjust, id, key ) ? "" : "; not used: not drawn as stacked donuts or with fitted edges") + ")" );
            ++hand;
         }
         lines.push( name + ": " + parts.join( ", " ) );
         ++count;
      }
   if ( count > 0 )
      lines.push( count + " reflection" + ((count === 1) ? "" : "s") + " adjusted: " + suggested + " value" +
                  ((suggested === 1) ? "" : "s") + " from suggestions, " + hand + " by hand" +
                  ((vanes > 0) ? "; " + vanes + " reflection" + ((vanes === 1) ? "" : "s") + " with their own vane amount" : "") );
   if ( off > 0 )
      lines.push( off + " reflection" + ((off === 1) ? "" : "s") + " disabled" );
   if ( shaped > 0 )
      lines.push( "warning: a smooth shape on " + shaped + " reflection" + ((shaped === 1) ? "" : "s") +
                  " can remove real sky under it" );
   return lines;
}

/*
 * M10c, M11n (design 7.31, D192, question 91): the fields that Copy to class
 * gives another disc of the same turn class from entry e (filled, as
 * MLRAdjustReflection() returns it), turned by turnDeg (degrees, the image's
 * sense: from e's disc to the other): the amount, the slope and the shape
 * with their directions turned, and the edge values (D309: Hole size too), Hole
 * moved turned with the disc (exactly, for a quarter turn). The position, the floor and
 * the vane amount are not copied (design question 14, D131, question 69).
 */
function MLRAdjustClassFields( e, turnDeg )
{
   const Wrap = ( a, p ) => ((a % p) + p) % p;
   const out = {
      amount: e.amount, slope: e.slope, slopeAngle: (e.slope !== 0) ? Wrap( e.slopeAngle + turnDeg, 360 ) : 0,
      bowl: e.bowl, saddle: e.saddle, saddleAngle: (e.saddle > 0) ? Wrap( e.saddleAngle + turnDeg, 180 ) : 0,
      rim: (e.rim !== undefined) ? e.rim : 0, edge: (e.edge !== undefined) ? e.edge : 0, soft: (e.soft !== undefined) ? e.soft : 0,
      holeSize: (e.holeSize !== undefined) ? e.holeSize : 0
   };
   const h = (e.hole !== undefined) ? e.hole : [ 0, 0 ];
   const q = turnDeg/90;
   let hx;
   let hy;
   if ( Math.abs( q - Math.round( q ) ) < 1e-6 )
   {
      // a quarter turn: (x, y) -> (-y, x) in the image's sense, k times
      hx = h[0];
      hy = h[1];
      for ( let k = Wrap( Math.round( q ), 4 ); k > 0; --k )
      {
         const x = hx;
         hx = -hy;
         hy = x;
      }
   }
   else
   {
      const t = turnDeg*Math.PI/180;
      hx = h[0]*Math.cos( t ) - h[1]*Math.sin( t );
      hy = h[0]*Math.sin( t ) + h[1]*Math.cos( t );
   }
   const Held = v => Math.max( -MLR_REFLECTION_HOLE_MAX, Math.min( MLR_REFLECTION_HOLE_MAX, v ) ) + 0;
   out.hole = [ Held( hx ), Held( hy ) ];
   return out;
}

/*
 * M11n (design 7.31, D192): the edge values of a stored entry e (sparse) in
 * words, "rim +0.35, outer edge +1.2 %, soft 0.020, hole moved (-1.0, -7.0)
 * px"; "" when it holds none.
 */
function MLRAdjustEdgesText( e )
{
   const Signed = ( x, d ) => ((x >= 0) ? "+" : "-") + Math.abs( x ).toFixed( d );
   const parts = [];
   if ( e.rim !== undefined && e.rim !== 0 )
      parts.push( "rim " + Signed( e.rim, 2 ) );
   if ( e.edge !== undefined && e.edge !== 0 )
      parts.push( "outer edge " + Signed( 100*e.edge, 1 ) + " %" );
   if ( e.soft !== undefined && e.soft !== 0 )
      parts.push( "soft " + e.soft.toFixed( 3 ) );
   if ( e.hole !== undefined && (e.hole[0] !== 0 || e.hole[1] !== 0) )
      parts.push( "hole moved (" + Signed( e.hole[0], 1 ) + ", " + Signed( e.hole[1], 1 ) + ") px" );
   return parts.join( ", " );
}

/*
 * M10c: a new adjust with the fields of one reflection set (fields: any of
 * the entry's; a field given as its default clears it). by: "hand" or
 * "suggested", set for every group a field of which is given. (D368: a ghost
 * whose radius was measured anew takes the entry it had along.)
 */
function MLRAdjustSetReflection( adjust, sourceId, key, fields, by )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   f.reflections = f.reflections || {};
   const map = f.reflections[sourceId] = f.reflections[sourceId] || {};
   if ( map[key] === undefined && key.charAt( 0 ) === "G" )
   {
      const R = Number( key.slice( 1 ) );
      const old = Object.keys( map ).find( k => k.charAt( 0 ) === "G" && Math.abs( Number( k.slice( 1 ) ) - R ) <= Math.max( 2, 0.02*R ) );
      if ( old !== undefined )
      {
         map[key] = map[old];
         delete map[old];
      }
   }
   const e = map[key] = Object.assign( {}, map[key] || {} );
   e.by = Object.assign( {}, e.by || {} );
   for ( const k in fields )
   {
      e[k] = fields[k];
      for ( const g in MLR_REFLECTION_GROUPS )
         if ( MLR_REFLECTION_GROUPS[g].indexOf( k ) >= 0 )
            // M11f (D128): the floor per reflection is always "hand"
            e.by[g] = (by === "suggested" && MLR_REFLECTION_HAND_ONLY.indexOf( g ) < 0) ? "suggested" : "hand";
   }
   return MLRNewAdjust( f );
}

/*
 * The JSON form (design 6.4: the instance parameter "adjust"), with a stable
 * key order, so that a round trip reproduces the object bit for bit.
 */
function MLRAdjustToJSON( adjust )
{
   const a = MLRNewAdjust( adjust );
   const o = {};
   for ( const key of MLR_ADJUST_KEYS )
      if ( MLR_ADJUST_SPARSE_KEYS.indexOf( key ) < 0 || a[key] !== MLR_ADJUST_RANGES[key][2] )
         o[key] = a[key];
   o.nudges = a.nudges;
   o.ghostEdges = a.ghostEdges;
   // only when used, so that every earlier setting keeps its exact text
   if ( a.forced.length > 0 )
      o.forced = a.forced;
   if ( Object.keys( a.reflections ).length > 0 )
      o.reflections = a.reflections;
   // M10e (D57): only when not empty, so every earlier setting keeps its text
   if ( a.marked.length > 0 )
      o.marked = a.marked;
   // M11a (D68): only when not empty
   if ( Object.keys( a.ladder ).length > 0 )
      o.ladder = a.ladder;
   if ( a.amplitudes === "refit" )
      o.amplitudes = "refit";
   if ( a.added.length > 0 )
      o.added = a.added;
   if ( a.deleted.length > 0 )
      o.deleted = a.deleted;
   if ( a.off.length > 0 )
      o.off = a.off;
   // M11m (D185): only when not empty
   if ( Object.keys( a.centre ).length > 0 )
      o.centre = a.centre;
   // M11e (D125): last, and only once an area exists
   if ( a.floor !== undefined )
      o.floor = a.floor;
   // D286: after it, and only when drawn
   if ( a.handVanes !== undefined )
      o.handVanes = a.handVanes;
   // D296: after it, and only when found
   if ( a.stacks !== undefined )
      o.stacks = a.stacks;
   // D342: after it, and only when any was added
   if ( a.places !== undefined )
      o.places = a.places;
   if ( a.colours !== undefined )
      o.colours = a.colours;
   // D369: last, and only when it is off
   if ( a.ghosts === 0 )
      o.ghosts = 0;
   return JSON.stringify( o );
}

function MLRAdjustFromJSON( text )
{
   return MLRNewAdjust( JSON.parse( text ) );
}

/*
 * True when every control of adjust (or only the named keys) is at its
 * default. (Ghost correction, D369, is no control of the fit: either way.)
 */
function MLRAdjustIsDefault( adjust, keys )
{
   if ( adjust === null || adjust === undefined )
      return true;
   // (D390: keys names the controls without a range too)
   for ( const key of MLR_ADJUST_KEYS )
      if ( (keys === undefined || keys.indexOf( key ) >= 0) && adjust[key] !== undefined && adjust[key] !== MLR_ADJUST_RANGES[key][2] )
         return false;
   if ( keys === undefined || keys.indexOf( "nudges" ) >= 0 )
      for ( const id in (adjust.nudges || {}) )
         for ( const part of MLR_ADJUST_NUDGE_PARTS )
         {
            const d = adjust.nudges[id][part];
            if ( d !== undefined && (d[0] !== 0 || d[1] !== 0) )
               return false;
         }
   if ( keys === undefined || keys.indexOf( "ghostEdges" ) >= 0 )
      if ( Object.keys( adjust.ghostEdges || {} ).length > 0 )
         return false;
   if ( keys === undefined || keys.indexOf( "forced" ) >= 0 )
      if ( (adjust.forced || []).length > 0 )
         return false;
   if ( keys === undefined || keys.indexOf( "reflections" ) >= 0 )
      if ( Object.keys( adjust.reflections || {} ).length > 0 )
         return false;
   if ( keys === undefined || keys.indexOf( "marked" ) >= 0 )
      if ( (adjust.marked || []).length > 0 )
         return false;
   if ( keys === undefined || keys.indexOf( "ladder" ) >= 0 )
      if ( Object.keys( adjust.ladder || {} ).length > 0 )
         return false;
   if ( keys === undefined || keys.indexOf( "amplitudes" ) >= 0 )
      if ( adjust.amplitudes === "refit" )
         return false;
   if ( keys === undefined || keys.indexOf( "handVanes" ) >= 0 )
      if ( MLRAdjustHandVanes( adjust ) !== null )
         return false;
   // D296: a stack without a ticked reflection draws nothing
   if ( keys === undefined || keys.indexOf( "stacks" ) >= 0 )
      for ( const key in (adjust.stacks || {}) )
         if ( adjust.stacks[key].orders.length > 0 )
            return false;
   if ( keys === undefined || keys.indexOf( "places" ) >= 0 )
      if ( Object.keys( adjust.places || {} ).length > 0 )
         return false;
   if ( keys === undefined || keys.indexOf( "added" ) >= 0 )
      if ( (adjust.added || []).length > 0 )
         return false;
   if ( keys === undefined || keys.indexOf( "deleted" ) >= 0 )
      if ( (adjust.deleted || []).length > 0 || (adjust.off || []).length > 0 )
         return false;
   if ( keys === undefined || keys.indexOf( "centre" ) >= 0 )
      if ( Object.keys( adjust.centre || {} ).length > 0 )
         return false;
   // M11e: a floor that is on changes the output; an area kept with the
   // floor off does not
   if ( keys === undefined || keys.indexOf( "floor" ) >= 0 )
      if ( MLRAdjustFloorOn( adjust ) )
         return false;
   return true;
}

/*
 * The nudge of one part ("all", "lattice", "ghost") of a source: [ dx, dy ].
 */
function MLRAdjustNudge( adjust, sourceId, part )
{
   if ( adjust === null || adjust === undefined || adjust.nudges === undefined )
      return [ 0, 0 ];
   const n = adjust.nudges[sourceId];
   if ( n === undefined || n[part] === undefined )
      return [ 0, 0 ];
   return n[part];
}

/*
 * The interior templates of a lattice ({ orders: { "m,n": template } },
 * MLRInteriorValue()) blurred along the radius by a Gaussian of sigma
 * disc radii (Soften edges, M10b): each harmonic's coefficients over the
 * radial knots are convolved, the kernel renormalised at the ends. A new
 * object; the input is not changed. sigma <= 0 returns the input.
 */
function MLRInteriorBlurred( interior, sigma )
{
   if ( !(sigma > 0) || interior === null || interior === undefined || interior.orders === undefined )
      return interior;
   const orders = {};
   const done = new Map();
   for ( const key in interior.orders )
   {
      const tpl = interior.orders[key];
      if ( done.has( tpl ) )
      {
         orders[key] = done.get( tpl );
         continue;
      }
      const s = sigma/tpl.step;
      const reach = Math.ceil( 3*s );
      const stride = 2*tpl.harmonics + 1;
      const coef = new Float64Array( tpl.coef.length );
      for ( let k = 0; k < tpl.count; ++k )
      {
         let wsum = 0;
         for ( let d = -reach; d <= reach; ++d )
         {
            const kk = k + d;
            if ( kk < 0 || kk >= tpl.count )
               continue;
            const w = Math.exp( -0.5*d*d/(s*s) );
            wsum += w;
            for ( let t = 0; t < stride; ++t )
               coef[k*stride + t] += w*tpl.coef[kk*stride + t];
         }
         for ( let t = 0; t < stride; ++t )
            coef[k*stride + t] /= wsum;
      }
      const blurred = Object.assign( {}, tpl, { coef } );
      done.set( tpl, blurred );
      orders[key] = blurred;
   }
   // M11d (D113): the rings tables, per sector along the radius alike
   if ( interior.rings === undefined || interior.rings === null )
      return Object.assign( {}, interior, { orders } );
   const rings = {};
   for ( const key in interior.rings )
   {
      const t = interior.rings[key];
      const s = sigma/t.step;
      const reach = Math.ceil( 3*s );
      const values = new Float32Array( t.values.length );
      for ( let j = 0; j < t.sectors; ++j )
         for ( let k = 0; k < t.count; ++k )
         {
            let wsum = 0;
            let v = 0;
            for ( let d = -reach; d <= reach; ++d )
            {
               const kk = k + d;
               if ( kk < 0 || kk >= t.count )
                  continue;
               const w = Math.exp( -0.5*d*d/(s*s) );
               wsum += w;
               v += w*t.values[j*t.count + kk];
            }
            values[j*t.count + k] = v/wsum;
         }
      rings[key] = Object.assign( {}, t, { values } );
   }
   return Object.assign( {}, interior, { orders, rings } );
}

/*
 * The lattice as the controls render it (design 7.14): a new object when a
 * control moves it, else the same object. lattice.star and patternCentre
 * move with the nudges ("all" moves both; "lattice" moves the pattern centre
 * against the source); discRadius, epsilon, edgeWidth and kappa follow
 * discScale, holeScale, softenEdges, edgeShift and distortion; interior 0
 * (the dialog's "Interior: ramp", M10b) drops the interior templates.
 * ownRings 1 (M11d, D113) puts the fit's rings tables (lattice.ownRings)
 * into the interior, blurred along the radius by Soften edges as the
 * templates are; with 0, no tables or interior 0 they are not drawn.
 * Vanes drawn by hand (D286) take the fitted ones' place before all of it.
 * stack (D296; optional): the pattern as one exposure draws it
 * (MLRStackLattice()), under the same controls.
 */
function MLRAdjustLattice( lattice, adjust, sourceId, stack )
{
   if ( adjust === null || adjust === undefined )
      return lattice;
   const hand = MLRAdjustHandVanes( adjust );
   if ( hand !== null )
      // the fitted vane lines are measured along the fitted angles: with the
      // angles drawn by hand they are left out
      lattice = Object.assign( {}, lattice, { vanes: MLRAdjustVanesByHand( lattice.vanes, hand ), vaneLines: null } );
   const all = MLRAdjustNudge( adjust, sourceId, "all" );
   const own = MLRAdjustNudge( adjust, sourceId, "lattice" );
   const moved = all[0] !== 0 || all[1] !== 0 || own[0] !== 0 || own[1] !== 0;
   const ramp = adjust.interior === 0 && ((lattice.interior !== undefined && lattice.interior !== null) ||
                                          (stack !== undefined && stack !== null && stack.own !== undefined));
   const vanes = MLRAdjustVanesSet( adjust ) &&
                 ((lattice.vanes !== null && lattice.vanes !== undefined && lattice.vanes.mode !== "mask") ||
                  MLRStackAngles( lattice.vanes, stack ) !== null);
   // M11a (D68): the ladder entry, on the fitted values, under every other
   // control
   const ladder = MLRAdjustLadder( adjust, lattice, sourceId );
   const shift = (adjust.edgeShift > 0 || adjust.edgeShift < 0) ? adjust.edgeShift : 0;
   // M11d (D113): the rings, with the switch on, a table kept and the
   // interior drawn
   const rings = adjust.ownRings === 1 && !ramp && (stack === undefined || stack === null) &&
                 lattice.interior !== undefined && lattice.interior !== null &&
                 lattice.ownRings !== undefined && lattice.ownRings !== null && lattice.ownRings.tables !== undefined &&
                 Object.keys( lattice.ownRings.tables ).length > 0;
   if ( !moved && !ramp && adjust.discScale === 1 && adjust.holeScale === 1 && adjust.softenEdges === 0 &&
        adjust.distortion === 0 && !vanes && ladder === null && shift === 0 && !rings )
      return (stack !== undefined && stack !== null) ? MLRStackLattice( lattice, stack ) : lattice;
   if ( ladder !== null )
      lattice = MLRLadderApply( lattice, ladder );
   if ( stack !== undefined && stack !== null )
      lattice = MLRStackLattice( lattice, stack );
   const L = Object.assign( {}, lattice );
   // M10b: "Interior: ramp" draws the M9b ramp in place of the templates
   if ( ramp )
      L.interior = null;
   // M11d (D113): the rings into the interior (before Soften edges, which
   // blurs them with the templates)
   if ( rings && L.interior !== null && L.interior !== undefined )
      L.interior = Object.assign( {}, L.interior, { rings: lattice.ownRings.tables } );
   if ( moved )
   {
      L.star = Object.assign( {}, lattice.star, { x: lattice.star.x + all[0], y: lattice.star.y + all[1] } );
      L.patternCentre = { x: lattice.patternCentre.x + all[0] + own[0], y: lattice.patternCentre.y + all[1] + own[1] };
   }
   if ( adjust.discScale !== 1 )
      L.discRadius = lattice.discRadius*adjust.discScale;
   if ( adjust.holeScale !== 1 && lattice.epsilon > 0 )
      L.epsilon = Math.min( 0.95, Math.max( 0, lattice.epsilon*adjust.holeScale ) );
   if ( adjust.softenEdges !== 0 )
   {
      const w = (lattice.edgeWidth > 0) ? lattice.edgeWidth : 0;
      const s = adjust.softenEdges*L.discRadius;
      L.edgeWidth = Math.sqrt( w*w + s*s );
      // a fitted hole-edge width (M9b, design 4.4) is softened alike
      if ( lattice.holeEdgeWidth >= 0 )
         L.holeEdgeWidth = Math.sqrt( lattice.holeEdgeWidth*lattice.holeEdgeWidth + s*s );
      // M10b (design 8.3): the interior templates are blurred along the radius
      // by the same amount (softenEdges is a fraction of the disc radius, the
      // templates' radius unit)
      if ( L.interior !== undefined && L.interior !== null )
         L.interior = MLRInteriorBlurred( L.interior, adjust.softenEdges );
   }
   // the edge shift (owner, 2026-12-01): every edge by the same distance d, a
   // fraction of the radius before discScale (so that the geometry panel's
   // radius is R*r*(discScale + edgeShift)); after the softening, whose width
   // it leaves alone. The hole's edge moves the same way: its radius
   // epsilon*R + d over the new R
   if ( shift !== 0 )
   {
      const d = shift*lattice.discRadius;
      const R = L.discRadius;
      L.discRadius = R + d;
      if ( L.epsilon > 0 )
         L.epsilon = Math.min( 0.95, Math.max( 0, (L.epsilon*R + d)/L.discRadius ) );
   }
   if ( adjust.distortion !== 0 )
   {
      L.kappa = ((lattice.kappa > 0 || lattice.kappa < 0) ? lattice.kappa : 0) + MLR_ADJUST_KAPPA_RANGE*adjust.distortion;
      if ( ladder !== null )
         L.kappa = Math.min( 0.5, Math.max( -0.5, L.kappa ) );
   }
   // M10d: the vane shadows as the three vane controls set them
   if ( vanes )
      L.vanes = MLRAdjustVanes( lattice.vanes, adjust, lattice.discRadius );
   // M10f (design 7.24, D86): a tabulated shadow reads the strength, the
   // width and the softening on its own copy of the vane lines (it does not
   // read depth, flank or width); the angle turns with vanes
   if ( lattice.vaneLines !== undefined && lattice.vaneLines !== null && (vanes || adjust.softenEdges !== 0) )
      L.vaneLines = Object.assign( {}, lattice.vaneLines, {
         strength: (adjust.vaneStrength !== undefined) ? adjust.vaneStrength : 1,
         stretch: (adjust.vaneWidth !== undefined) ? adjust.vaneWidth : 1,
         soften: adjust.softenEdges } );
   return L;
}

/*
 * D286: the angles of the vanes drawn by hand under adjust, or null.
 */
function MLRAdjustHandVanes( adjust )
{
   return (adjust !== null && adjust !== undefined && Array.isArray( adjust.handVanes ) && adjust.handVanes.length > 0) ?
          adjust.handVanes : null;
}

/*
 * D286: the vane shadows drawn by hand at angles in place of fitted (a vane
 * description, or null): the fitted depth, width and flank where shadows
 * were fitted, else MLR_ADJUST_HAND_VANES; D292: with the fitted shift;
 * D294: with a blur that keeps their light (the fitted ones' own way of
 * drawing it). D293: a profile's vanes that the image does not show are not
 * fitted: drawn by hand, they are as sharp as the pattern.
 */
function MLRAdjustVanesByHand( fitted, angles )
{
   const from = (fitted !== null && fitted !== undefined && fitted.mode !== "mask" && fitted.assumed !== true && fitted.width > 0 &&
                 fitted.depth > 0) ? fitted : MLR_ADJUST_HAND_VANES;
   const out = { anglesDeg: angles.slice(), width: from.width, depth: from.depth, flank: (from.flank > 0) ? from.flank : 0,
                 mode: "model", source: "hand" };
   const shift = MLRVaneShift( from );
   if ( shift !== null )
      out.shift = { x: shift.x, y: shift.y };
   if ( MLRVaneBlurKept( from ) )
      out.blur = from.blur;
   return out;
}

/*
 * D286: vane angles as typed: one or two numbers in degrees apart by
 * commas, blanks or "and" ("40, 129.5"). Returns { anglesDeg ([] for a blank
 * text; null when it cannot be read), problem ("" or what is wrong) }.
 */
function MLRVaneAnglesFromText( text )
{
   const parts = String( text ).replace( /\u00B0|degrees|deg|and/gi, " " ).split( /[\s,;]+/ ).filter( t => t.length > 0 );
   if ( parts.length === 0 )
      return { anglesDeg: [], problem: "" };
   const list = parts.map( Number );
   if ( list.length > MLR_ADJUST_HAND_VANES_MAX || list.some( a => !isFinite( a ) ) )
      return { anglesDeg: null, problem: "Type one or two vane angles in degrees, such as 40, 129.5." };
   try
   {
      return { anglesDeg: MLRNewHandVanes( list ), problem: "" };
   }
   catch ( x )
   {
      return { anglesDeg: null, problem: "The two vane angles must be at least " + MLR_ADJUST_HAND_VANES_APART + " degrees apart." };
   }
}

function MLRVaneAnglesText( angles )
{
   return Array.from( angles || [] ).map( a => a.toFixed( 1 ) ).join( ", " );
}

/*
 * D286: the angles that Draw vanes by hand starts from: the fitted shadows'
 * of a removed lattice, else the telescope profile's (train, or null), else
 * those the fit tried and refused, else a cross at 45 and 135 degrees.
 * Returns { anglesDeg, from: "fit" | "profile" | "tried" | "none" }.
 */
function MLRHandVanesStart( lattices, train )
{
   const Of = ( list, from ) => ( { anglesDeg: Array.from( list ).slice( 0, MLR_ADJUST_HAND_VANES_MAX ), from } );
   const Some = v => v !== null && v !== undefined && v.length > 0;
   for ( const L of lattices )
      if ( L.vanes !== null && L.vanes !== undefined && L.vanes.mode !== "mask" && Some( L.vanes.anglesDeg ) )
         return Of( L.vanes.anglesDeg, (L.vanes.assumed === true) ? "profile" : "fit" );
   if ( train !== null && train !== undefined && Some( train.spiderAnglesDeg ) )
      return Of( train.spiderAnglesDeg, "profile" );
   for ( const L of lattices )
   {
      const r = L.vaneRule;
      if ( r === null || r === undefined )
         continue;
      if ( Some( r.tried ) )
         return Of( r.tried, "tried" );
      if ( r.few !== null && r.few !== undefined && Some( r.few.cross ) )
         return Of( r.few.cross, "tried" );
   }
   return Of( [ 45, 135 ], "none" );
}

/*
 * D336 (design 7.58): vanes drawn by hand (angles, one or two) turned by byDeg
 * degrees with the pointer: all of them as one, or (alone) the one of index
 * line; to 0.1 degrees. null when the two would lie too near each other.
 */
function MLRAdjustTurnVanes( angles, line, byDeg, alone )
{
   try
   {
      return MLRNewHandVanes( angles.map( ( a, k ) => (alone === true && k !== line) ? a : Math.round( 10*(a + byDeg) )/10 ) );
   }
   catch ( x )
   {
      return null;
   }
}

/*
 * D336: the turn, -90 to 90 degrees, that brings a line at angleDeg under the
 * direction ( dx, dy ) from the middle.
 */
function MLRAdjustTurnTo( angleDeg, dx, dy )
{
   const d = (Math.atan2( dy, dx )*180/Math.PI - angleDeg) % 180;
   return (d >= 90) ? d - 180 : ((d < -90) ? d + 180 : d);
}

/*
 * D286: the text report's line on vanes drawn by hand (the angles as drawn,
 * the vane angle control added), or [].
 */
function MLRAdjustHandVanesLines( adjust )
{
   const hand = MLRAdjustHandVanes( adjust );
   if ( hand === null )
      return [];
   const trim = (adjust.vaneAngle !== undefined) ? adjust.vaneAngle : 0;
   const x = adjust.vaneMoveX || 0;
   const y = adjust.vaneMoveY || 0;
   return [ "vane shadows drawn by hand at " + hand.map( a => ((((a + trim) % 180) + 180) % 180).toFixed( 1 ) ).join( " and " ) +
            " deg, strength " + ((adjust.vaneStrength !== undefined) ? adjust.vaneStrength : 1).toFixed( 2 ) +
            ((x !== 0 || y !== 0) ? ", moved by " + x.toFixed( 1 ) + ", " + y.toFixed( 1 ) + " px" : "") ];
}

/*
 * True when a vane control is away from its default (M10d).
 */
function MLRAdjustVanesSet( adjust )
{
   return adjust !== null && adjust !== undefined &&
          ((adjust.vaneStrength !== undefined && adjust.vaneStrength !== 1) ||
           (adjust.vaneWidth !== undefined && adjust.vaneWidth !== 1) ||
           (adjust.vaneAngle !== undefined && adjust.vaneAngle !== 0) || MLRAdjustVanesMoved( adjust ));
}

/*
 * D292: true when the shadows are moved against the discs by hand.
 */
function MLRAdjustVanesMoved( adjust )
{
   return adjust !== null && adjust !== undefined &&
          ((adjust.vaneMoveX !== undefined && adjust.vaneMoveX !== 0) || (adjust.vaneMoveY !== undefined && adjust.vaneMoveY !== 0));
}

/*
 * Fitted vanes as the vane controls draw them (design 7.14, D46): depth and
 * flank times the strength (to 1 and 0.6), the width times its factor
 * (within 0.005 ... 0.12), every angle plus the trim; D292: the shift plus
 * vaneMoveX and vaneMoveY px on a disc of radius R px; null at strength 0
 * (no shadow modelled). Vanes in mask mode, or none, are returned as given.
 */
function MLRAdjustVanes( vanes, adjust, R )
{
   if ( vanes === null || vanes === undefined || vanes.mode === "mask" || !MLRAdjustVanesSet( adjust ) )
      return vanes;
   if ( adjust.vaneStrength === 0 )
      return null;
   const v = MLRCopyVanes( vanes );
   v.depth = Math.min( 1, v.depth*adjust.vaneStrength );
   v.flank = Math.min( MLR_ADJUST_VANE_FLANK_MAX, v.flank*adjust.vaneStrength );
   v.width = Math.min( MLR_ADJUST_VANE_WIDTH_MAX, Math.max( MLR_ADJUST_VANE_WIDTH_MIN, v.width*adjust.vaneWidth ) );
   v.anglesDeg = v.anglesDeg.map( a => a + adjust.vaneAngle );
   if ( MLRAdjustVanesMoved( adjust ) && R > 0 )
   {
      const s = MLRVaneShift( v ) || { x: 0, y: 0 };
      v.shift = { x: s.x + adjust.vaneMoveX/R, y: s.y + adjust.vaneMoveY/R };
   }
   return v;
}

/*
 * The rendering geometry of one ghost edge in channel c as the controls set
 * it: { cx, cy, R, edgeWidth, epsilon, vanes, gradient, profile } for
 * MLRRenderGhostDisc(). ghost: an MLRGhost (MLRFitGhost()). The radial
 * profile of stage D (M10b, design 7.13), where the fit kept one, is drawn
 * unless interior is 0 (design question 8: "Interior: ramp" returns both
 * layers to M9b); the profile is in pupil radius, so it follows the size
 * and hole controls. M11n (design 7.31, D188 to D191): the ghost's own
 * edge values add own.rim (with own.rimSigma) and align ({ tx, ty, outer,
 * hole }, MLRAlignWithOwn()); absent, nothing of them is set.
 */
function MLRAdjustGhostChannel( ghost, c, adjust, sourceId )
{
   const pc = ghost.perChannel[c];
   // D312 (design 7.46): fitted as a donut, that in place of the fitted disc
   const donut = MLRAdjustGhostDonut( ghost, adjust );
   const g = (donut !== null) ? MLRGhostDonutGeometry( MLRGhostDonutIn( donut, c ), adjust.interior === 0 ) :
             { cx: ghost.centre.x, cy: ghost.centre.y, R: pc.radius, edgeWidth: pc.edgeWidth,
               epsilon: ghost.epsilon || 0, vanes: (ghost.vanes !== undefined) ? ghost.vanes : null,
               gradient: ghost.gradient || 0 };
   const p = (donut !== null) ? null : pc.profile;
   if ( p !== undefined && p !== null && pc.amplitude > 0 &&
        (adjust === null || adjust === undefined || adjust.interior !== 0) )
   {
      const v = new Float64Array( p.q.length );
      for ( let k = 0; k < v.length; ++k )
         v[k] = p.q[k]/pc.amplitude;
      g.profile = MLRGhostProfileTable( p.u, v, MLR_GHOST_PROFILE_SAMPLES );
   }
   if ( adjust === null || adjust === undefined )
      return g;
   const all = MLRAdjustNudge( adjust, sourceId, "all" );
   const own = MLRAdjustNudge( adjust, sourceId, "ghost" );
   g.cx += all[0] + own[0];
   g.cy += all[1] + own[1];
   // M10c: this ghost's own nudge and slope (its amount is the plan's)
   const t = MLRAdjustReflectionTerms( MLRAdjustReflection( adjust, sourceId, MLRAdjustGhostKey( ghost ) ) );
   if ( t !== null )
   {
      g.cx += t.dx;
      g.cy += t.dy;
      if ( t.sx !== 0 || t.sy !== 0 )
         g.own = { sx: t.sx, sy: t.sy, bowl: 0, axx: 0, axy: 0, epsilon: g.epsilon };
   }
   if ( adjust.ghostScale !== 1 )
      g.R *= adjust.ghostScale;
   if ( adjust.holeScale !== 1 && g.epsilon > 0 )
      g.epsilon = Math.min( 0.95, Math.max( 0, g.epsilon*adjust.holeScale ) );
   if ( adjust.ghostSoftenEdges !== 0 )
   {
      const s = adjust.ghostSoftenEdges*g.R;
      g.edgeWidth = Math.sqrt( g.edgeWidth*g.edgeWidth + s*s );
   }
   if ( adjust.ghostGradient !== 0 )
      g.gradient = Math.max( -1, Math.min( 1, g.gradient + adjust.ghostGradient ) );
   // D286: vanes drawn by hand, on a ghost with a hole
   const hand = MLRAdjustHandVanes( adjust );
   if ( hand !== null && g.epsilon > 0 )
      g.vanes = MLRAdjustVanesByHand( g.vanes, hand );
   // M10d (design question 15): the ghost is an image of the same pupil, so
   // the vane controls act on its shadows too
   if ( g.vanes !== null && MLRAdjustVanesSet( adjust ) )
      g.vanes = MLRAdjustVanes( g.vanes, adjust, g.R );
   // M11j (design 7.30, D161): this ghost's own vane value, after them
   if ( t !== null && t.vane !== 1 && g.vanes !== null )
      g.vanes = MLRVanesScaled( g.vanes, t.vane );
   // M11n (design 7.31, D188 to D191): its own edge values, after every
   // control (MLRAdjustGhostEdges())
   if ( t !== null && t.edges && g.R > 0 )
      MLRAdjustGhostEdges( g, t );
   return g;
}

/*
 * M11n (design 7.31, D188 to D191): a ghost's own edge values t (terms,
 * MLRAdjustReflectionTerms(), or { rim, edge, soft, hx, hy, hs }) put into its
 * rendering geometry g, after every control: Soft edge on the edge width,
 * the rim on its own factor, Outer edge and Hole moved as its alignment
 * (MLRRenderGhostDisc()'s align). M11o (design 7.32, D201): Analyse draws a
 * ghost with values of its own through it. Changes and returns g.
 */
function MLRAdjustGhostEdges( g, t )
{
   if ( t.soft > 0 )
   {
      const w = (g.edgeWidth > 0) ? g.edgeWidth : 0;
      const s = t.soft*g.R;
      g.edgeWidth = Math.sqrt( w*w + s*s );
   }
   if ( t.rim !== 0 )
      g.own = Object.assign( (g.own !== undefined && g.own !== null) ? Object.assign( {}, g.own ) :
                             { sx: 0, sy: 0, bowl: 0, axx: 0, axy: 0, epsilon: g.epsilon },
                             { rim: t.rim,
                               rimSigma: Math.max( MLR_REFLECTION_RIM_SIGMA*((g.edgeWidth > 0) ? g.edgeWidth : 0),
                                                   MLR_REFLECTION_RIM_MIN_PX )/g.R } );
   if ( t.edge !== 0 || t.hx !== 0 || t.hy !== 0 || (t.hs !== undefined && t.hs !== 0) )
      g.align = MLRAlignWithOwn( (g.align !== undefined) ? g.align : null, t.edge, t.hx, t.hy, g.R, Math.min( g.epsilon, 0.95 ), t.hs );
   return g;
}

/*
 * M11o (design 7.32, D195): adjust with every reflection's four edge values
 * (and their mark) removed, the rest as it is: a new MLRAdjust.
 */
function MLRAdjustWithoutEdges( adjust )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   for ( const id of Object.keys( f.reflections || {} ) )
      for ( const key of Object.keys( f.reflections[id] ) )
      {
         const e = f.reflections[id][key];
         for ( const k of MLR_REFLECTION_GROUPS.edges )
            delete e[k];
         if ( e.by !== undefined )
            delete e.by.edges;
      }
   return MLRNewAdjust( f );
}

/*
 * True when the ghost edge is removed under adjust (design 7.14 "ghost
 * edges"): the user's list of radii for its source when there is one (an
 * edge within max( 2 px, 2 % ) of a listed radius), else the automatic
 * selection of MLRFitGhost() (selected and accepted, or forced).
 */
function MLRAdjustGhostSelected( ghost, adjust )
{
   if ( ghost.enabled === false )
      return false;
   // D319: one Fit edges found: with the others of its star, by the box
   if ( ghost.donut === true )
      return MLRAdjustCentre( adjust, ghost.sourceId ) !== 0;
   const list = (adjust !== null && adjust !== undefined && adjust.ghostEdges !== undefined) ?
                adjust.ghostEdges[ghost.sourceId] : undefined;
   if ( list !== undefined )
      return list.some( R => Math.abs( R - ghost.R0 ) <= Math.max( 2, 0.02*ghost.R0 ) );
   // M11m (design 7.31, D185): the box of the pattern's own zero order: 0
   // leaves it; 1 takes one that was not measured (drawn at the brightest
   // class's amplitude, MLRAdjustCentreNominal())
   // D312: fitted as a donut, it is removed (unless its box is unticked)
   const donut = MLRAdjustGhostDonut( ghost, adjust ) !== null;
   if ( donut && !(ghost.ownZero === true || ghost.drawnGhost === true) )
      return true;
   if ( ghost.ownZero === true || ghost.drawnGhost === true )
   {
      const box = MLRAdjustCentre( adjust, ghost.sourceId );
      if ( box === 0 )
         return false;
      if ( donut )
         return true;
      if ( MLRAdjustCentreNominal( ghost, adjust ) )
         return true;
   }
   return ghost.selected === true && (ghost.accepted === true || ghost.forced === true);
}

/*
 * M11m (D185, question 87): true when ghost is a centre reflection that was
 * not measured and its box is ticked: it is drawn at its centreNominal
 * amplitudes (the lattice's brightest class per channel), flat.
 */
function MLRAdjustCentreNominal( ghost, adjust )
{
   // M11r (design 7.35, D244, question 124): a ghost drawn by hand that was
   // not measured is drawn so unless its box is unticked
   const box = MLRAdjustCentre( adjust, ghost.sourceId );
   const asked = (ghost.drawnGhost === true) ? box !== 0 : (ghost.ownZero === true && box === 1);
   return asked && ghost.centreReflection === "faint" && Array.isArray( ghost.centreNominal ) &&
          !(adjust !== null && adjust !== undefined && adjust.ghostEdges !== undefined && adjust.ghostEdges[ghost.sourceId] !== undefined);
}

/*
 * True when a nudge has moved a source's model far enough that its
 * amplitudes are "from the previous position" (design 7.14): beyond
 * max( 2 px, 0.5 % of the disc radius ).
 */
function MLRAdjustAmplitudesStale( adjust, sourceId, discRadius, lattices )
{
   const limit = Math.max( MLR_ADJUST_STALE_PX, MLR_ADJUST_STALE_FRACTION*(discRadius > 0 ? discRadius : 0) );
   // M11a (D68): a ladder edit, by the largest move of an order centre up to
   // maxOrder on an axis (the radius of order m scales with K, s and kappa)
   if ( adjust !== null && adjust !== undefined && Array.isArray( lattices ) )
      for ( const L of lattices )
      {
         const e = MLRAdjustLadder( adjust, L, sourceId );
         if ( e === null )
            continue;
         if ( e.r !== undefined && Math.abs( e.r - 1 ) > MLR_ADJUST_STALE_FRACTION )
            return true;
         const L2 = MLRLadderApply( L, e );
         const m = Math.min( (L.maxOrder > 0) ? L.maxOrder : 2, Math.floor( 0.95/L.s ) );
         for ( let o = 1; o <= m; ++o )
         {
            const R = ( Lx ) =>
            {
               const t1 = Lx.s/Math.sqrt( 1 - Lx.s*Lx.s );
               const a = Math.min( 0.95, o*Lx.s );
               const t = a/Math.sqrt( 1 - a*a );
               const k = (Lx.kappa > 0 || Lx.kappa < 0) ? Lx.kappa : 0;
               return Lx.K*t*(1 + k*(t*t - t1*t1));
            };
            if ( Math.abs( R( L2 ) - R( L ) ) > limit )
               return true;
         }
         if ( e.copies !== undefined && e.copies.some( d => Math.hypot( d[0], d[1] ) > limit ) )
            return true;
      }
   for ( const part of [ "all", "lattice", "ghost" ] )
   {
      const d = MLRAdjustNudge( adjust, sourceId, part );
      if ( Math.hypot( d[0], d[1] ) > limit )
         return true;
   }
   // D286: vanes drawn by hand: the amplitudes were fitted without them
   if ( MLRAdjustHandVanes( adjust ) !== null )
      return true;
   // M10d (design 7.14): the amplitudes were fitted with the shadows as
   // fitted; a trim beyond 1 degree, a width beyond 1.3 times or (D292) a
   // move beyond the nudge's limit makes them "from the fitted vanes"
   if ( MLRAdjustVanesMoved( adjust ) &&
        Math.hypot( adjust.vaneMoveX, adjust.vaneMoveY ) > limit )
      return true;
   if ( adjust !== null && adjust !== undefined &&
        (Math.abs( adjust.vaneAngle || 0 ) > MLR_ADJUST_VANE_STALE_DEG ||
         (adjust.vaneWidth > 0 && (adjust.vaneWidth > MLR_ADJUST_VANE_STALE_WIDTH ||
                                   adjust.vaneWidth < 1/MLR_ADJUST_VANE_STALE_WIDTH))) )
      return true;
   return false;
}

/*
 * The movement of the outermost lattice order on an axis that the
 * distortion control causes (design 7.14: the panel shows it in px):
 * K t ( kappa' ( t^2 - t1^2 ) ) with t that of order maxOrder.
 */
function MLRAdjustDistortionShift( lattice, adjust )
{
   const s = lattice.s;
   const m = (lattice.maxOrder > 0) ? lattice.maxOrder : 2;
   const t1 = s/Math.sqrt( 1 - s*s );
   const a = Math.min( 0.95, m*s );
   const t = a/Math.sqrt( 1 - a*a );
   return lattice.K*t*MLR_ADJUST_KAPPA_RANGE*adjust.distortion*(t*t - t1*t1);
}

#endif   // __MLRAdjust_js

// ----------------------------------------------------------------------------
// EOF MLRAdjust.js - Released 2026-12-31
