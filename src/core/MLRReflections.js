// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRReflections.js - Released 2027-01-01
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
 * The per-reflection analysis and its suggestions (milestone M10c, design
 * 7.20 "The analysis (D39)"). Pure core code on cached products: it
 * measures, proposes and changes nothing; only MLRApplySuggestions(),
 * behind the dialog's button or a script's explicit call, turns a
 * suggestion into a value, and a headless run never does.
 *
 * An analysis is
 *
 *    { adjustKey (the MLRAdjustToJSON() it was computed for), rows: [ row ],
 *      summary: [ lines ], vane (M11l: { discs, measured, suggested,
 *      lattices }, only where a disc has vane shadows drawn) }
 *    row = { sourceId, key, kind ("disc" | "ghost"), label, verdict,
 *            sentence, scores: { body, edge, vane, left, level, levelSigma,
 *            structure, contrast }, suggestion: { amount, slope,
 *            slopeAngle, bowl, saddle, saddleAngle, nudge, vane, rim,
 *            edge, soft, hole } (the groups suggested, as new values),
 *            marks: { group: "class" | "own edges" | "fine structure" |
 *            "fine structure (pair)" | "vane strips" | "edge lines" },
 *            stale (false), vaneMeasured (M11l, where the vane measure
 *            ran: { value, error, why, suggested, current, pieces, arms,
 *            sigma, nullRms, judged }), edgesMeasured (M11o, where the edge
 *            step ran: MLRReflEdgeRecord()) }
 *
 * The measurement itself (MLRAnalyseReflections()) follows R18, the
 * private measurement that sets its band, thresholds and bounds; the fine
 * structure of design 7.22 and, for a class of exactly two measured discs,
 * the pair rule of design 7.26 (D112; option pairRule). M11l (design 7.30,
 * "Analyse and the vane amount"; D175 to D181; option vaneAmount): each
 * lattice disc's vane shadows measured last, and the rule that may
 * suggest its vane amount. M11o (design 7.32, "Analyse and the edge
 * values"; D194 to D204; option edgeSuggestions): each lattice disc's and
 * removed ghost's four edge values (Rim, Outer edge, Soft edge, Hole moved)
 * measured at its two edges after its place, amount, slope and shape and
 * before its vane amount, the rule, and the check as drawn. M11p (design
 * 7.33, "The finer measurement"; D205 to D212; options image, fineEdges,
 * fineSecondsPerMpx, clock): that step on the full-resolution image, in the
 * grid step's place, with the amount and the place of a reflection above
 * the background-contrast limit; the analysis then carries fine ({ ran,
 * estimate, mpx, reflections, rate, seconds, measured, suggested }).
 */

#ifndef __MLRReflections_js
#define __MLRReflections_js

#include "MLRAdjust.js"
#include "MLRInterior.js"

/*
 * The groups of a suggestion and the fields of each.
 */
var MLR_SUGGESTION_GROUPS = { amount: [ "amount" ], slope: [ "slope", "slopeAngle" ],
                              shape: [ "bowl", "saddle", "saddleAngle" ], nudge: [ "nudge" ],
                              // M11l (design 7.30, D179): the vane amount
                              vane: [ "vane" ],
                              // M11o (design 7.32, D202): the four edge values,
                              // one group (question 94)
                              edges: [ "rim", "edge", "soft", "hole" ] };

/*
 * True when group g of a filled entry (MLRAdjustReflection(), or null) is
 * set by hand: a value away from its default whose mark is "hand" (a value
 * without a mark reads "hand", design 7.20 "Data model"). Moved and Hole
 * moved are pairs (M11o, D202).
 */
function MLRReflByHand( entry, g )
{
   return entry !== null && entry !== undefined && (entry.by[g] || "hand") === "hand" &&
          MLR_SUGGESTION_GROUPS[g].some( k => (k === "nudge" || k === "hole") ? (entry[k][0] !== 0 || entry[k][1] !== 0) :
                                                                                entry[k] !== MLR_REFLECTION_FIELDS[k][2] );
}

/*
 * True when an analysis was computed for this adjust (a row's own staleness
 * aside): any change of a control that renders a layer makes it stale. The
 * background floor (its key and each reflection's value) does not: the
 * analysis reads the model, not the floored image (M11f, D130).
 */
function MLRAnalysisCurrent( analysis, adjust )
{
   return analysis !== null && analysis !== undefined && analysis.adjustKey === MLRAdjustToJSON( MLRAdjustWithoutFloor( adjust ) );
}

/*
 * Marks stale the rows that a change from adjust a to adjust b affects
 * (design 7.20 "Stale"): every row when a control outside the reflections
 * changed; else the rows whose own entry changed (D297: or that are drawn
 * as another stack, or no longer so). Returns the number marked.
 */
function MLRAnalysisMarkStale( analysis, a, b )
{
   if ( analysis === null || analysis === undefined )
      return 0;
   // M11f (D130): nothing of the background floor makes a row stale
   const fa = JSON.parse( MLRAdjustToJSON( MLRAdjustWithoutFloor( a ) ) );
   const fb = JSON.parse( MLRAdjustToJSON( MLRAdjustWithoutFloor( b ) ) );
   const ra = fa.reflections || {};
   const rb = fb.reflections || {};
   delete fa.reflections;
   delete fb.reflections;
   const sa = fa.stacks || {};
   const sb = fb.stacks || {};
   delete fa.stacks;
   delete fb.stacks;
   // D342: a reflection added by hand has no row yet
   delete fa.places;
   delete fb.places;
   delete fa.colours;
   delete fb.colours;
   // D369: nor does Ghost correction change what was measured
   delete fa.ghosts;
   delete fb.ghosts;
   // a row's stack, as text: "" for one donut
   const Stack = ( stacks, row ) =>
   {
      const second = row.key.indexOf( "2:" ) === 0;
      const e = stacks[row.sourceId + (second ? "#2" : "")];
      return (e !== undefined && e.orders.indexOf( second ? row.key.slice( 2 ) : row.key ) >= 0) ?
             JSON.stringify( [ e.copies, e.hole, e.outer, e.vanes || null,
                               // D306: its own light and place, where the edges were fitted
                               (e.edges !== undefined) ? [ e.edges.centres || e.edges.centre, e.edges.parts || null, e.edges.holes || null, e.edges.orders[second ? row.key.slice( 2 ) : row.key] || null,
                                                          (e.edges.maps !== undefined) ? e.edges.maps.orders[second ? row.key.slice( 2 ) : row.key] || null : null ] : null ] ) : "";
   };
   let marked = 0;
   const everything = JSON.stringify( fa ) !== JSON.stringify( fb );
   for ( const row of analysis.rows )
   {
      const ea = JSON.stringify( (ra[row.sourceId] || {})[row.key] || null );
      const eb = JSON.stringify( (rb[row.sourceId] || {})[row.key] || null );
      if ( (everything || ea !== eb || Stack( sa, row ) !== Stack( sb, row )) && !row.stale )
      {
         row.stale = true;
         ++marked;
      }
   }
   return marked;
}

/*
 * The suggestions of an analysis set as values (design 7.20 "Applying"):
 * every suggested group of every current row, marked "suggested"; a group
 * that is set by hand is kept as it is (question 12); a stale row is
 * skipped. Returns { adjust, set (values set), kept (hand values kept),
 * reflections (rows that changed) }. M11o (D202): the edge group's four are
 * set together, replacing the group, and kept together when any of them is
 * set by hand (question 94).
 */
function MLRApplySuggestions( adjust, analysis )
{
   let out = MLRNewAdjust( JSON.parse( MLRAdjustToJSON( adjust ) ) );
   let set = 0;
   let kept = 0;
   let reflections = 0;
   for ( const row of (analysis !== null && analysis !== undefined) ? analysis.rows : [] )
   {
      if ( row.stale || row.suggestion === null || row.suggestion === undefined )
         continue;
      const entry = MLRAdjustReflection( out, row.sourceId, row.key );
      const fields = {};
      let any = false;
      for ( const g in MLR_SUGGESTION_GROUPS )
      {
         const names = MLR_SUGGESTION_GROUPS[g];
         if ( !names.some( k => row.suggestion[k] !== undefined ) )
            continue;
         // a value without a mark reads "hand" (design 7.20, "Data model")
         if ( MLRReflByHand( entry, g ) )
         {
            ++kept;
            continue;
         }
         for ( const k of names )
            if ( row.suggestion[k] !== undefined )
               fields[k] = row.suggestion[k];
         ++set;
         any = true;
      }
      if ( any )
      {
         out = MLRAdjustSetReflection( out, row.sourceId, row.key, fields, "suggested" );
         ++reflections;
      }
   }
   return { adjust: out, set, kept, reflections };
}

/*
 * Every group marked "suggested" removed, nothing set by hand touched
 * (design 7.20, Clear suggestions). Returns { adjust, cleared }.
 */
function MLRClearSuggestions( adjust )
{
   const f = JSON.parse( MLRAdjustToJSON( adjust ) );
   let cleared = 0;
   for ( const id of Object.keys( f.reflections || {} ) )
      for ( const key of Object.keys( f.reflections[id] ) )
      {
         const e = f.reflections[id][key];
         for ( const g of Object.keys( e.by || {} ) )
            if ( e.by[g] === "suggested" )
            {
               for ( const k of MLR_SUGGESTION_GROUPS[g] )
                  delete e[k];
               delete e.by[g];
               ++cleared;
            }
      }
   return { adjust: MLRNewAdjust( f ), cleared };
}

/*
 * A row of the analysis's table (t) with its vane measure added, where it ran
 * (design 7.30, D179): vaneMeasured { value, error, why, suggested } and the
 * self-check's vane scores. Round( v, f ) rounds as the table does.
 */
function MLRAnalysisTableVane( r, Round, t )
{
   const vm = r.vaneMeasured;
   if ( vm !== undefined && vm !== null )
      t.vaneMeasured = { value: Round( vm.value, 100 ), error: Round( vm.error, 100 ), why: vm.why, suggested: vm.suggested };
   const c = (r.measure !== undefined) ? r.measure.check : undefined;
   if ( c !== undefined && c.vane !== undefined && t.check !== undefined )
      t.check.vane = { before: Round( c.vane.before.vane, 10 ), after: Round( c.vane.after.vane, 10 ), kept: c.vane.kept };
   return t;
}

/*
 * M11o (design 7.32, D202): a row of the analysis's table (t) with its edge
 * measure added, where the step ran: edgesMeasured, its numbers rounded.
 */
function MLRAnalysisTableEdges( r, Round, t )
{
   const em = r.edgesMeasured;
   if ( em === undefined || em === null )
      return t;
   const R6 = v => Round( v, 1e6 );
   const Values = v => (v !== null && v !== undefined) ? Array.from( v, R6 ) : null;
   const Set = v => (v !== null && v !== undefined) ?
                    { rim: R6( v.rim ), edge: R6( v.edge ), soft: R6( v.soft ), hole: [ R6( v.hole[0] ), R6( v.hole[1] ) ] } : null;
   const Lines = L => (L !== null && L !== undefined) ?
                      { outer: (L.outer !== undefined) ? { ring: Round( L.outer.ring, 100 ), oneSided: Round( L.outer.oneSided, 100 ) } : null,
                        hole: (L.hole !== undefined) ? { ring: Round( L.hole.ring, 100 ), oneSided: Round( L.hole.oneSided, 100 ) } : null,
                        power: Round( L.power, 100 ) } : null;
   t.edgesMeasured = { state: em.state, can: (em.can || []).slice(), values: Values( em.values ), errors: Values( em.errors ),
                       nulls: Values( em.nulls ), floors: Values( em.floors ), why: JSON.parse( JSON.stringify( em.why || {} ) ),
                       sectors: JSON.parse( JSON.stringify( em.sectors || null ) ), screened: (em.screened !== undefined) ? em.screened : null,
                       rounds: (em.rounds !== undefined) ? em.rounds : null, current: Set( em.current ), asked: Set( em.asked ),
                       suggested: Set( em.suggested ), place: (em.place !== null && em.place !== undefined) ? em.place.map( R6 ) : null,
                       refused: em.refused === true, same: em.same === true,
                       lines: { before: Lines( em.lines.before ), now: Lines( em.lines.now ), after: Lines( em.lines.after ) },
                       gain: Round( em.gain, 1000 ), tried: (em.tried || []).map( q => ( { keep: q.keep.slice(), gain: Round( q.gain, 1000 ),
                                                                                         lineRise: Round( q.lineRise, 100 ),
                                                                                         scoreRise: Round( q.scoreRise, 100 ), pass: q.pass } ) ),
                       renders: em.renders };
   // M11p (design 7.33, D211): the measure on the full image
   if ( em.fine === true )
   {
      const Pair = v => (v !== null && v !== undefined) ? v.map( R6 ) : null;
      const A = em.amount;
      const P = em.placeMeasured;
      Object.assign( t.edgesMeasured, {
         fine: true, box: (em.box !== null && em.box !== undefined) ? em.box.slice() : null, onNebula: em.onNebula === true,
         amount: { value: R6( A.value ), error: R6( A.error ), null: R6( A.null ), floor: R6( A.floor ), reason: A.reason,
                   now: R6( A.now ), suggested: (A.suggested !== null) ? R6( A.suggested ) : null,
                   edges: (A.edges !== null && A.edges !== undefined) ? A.edges.map( e => (e !== null) ? e.map( R6 ) : null ) : null },
         placeMeasured: { value: Pair( P.value ), error: Pair( P.error ), null: Pair( P.null ), floor: Pair( P.floor ), reason: P.reason,
                          suggested: Pair( P.suggested ) } } );
   }
   return t;
}

/*
 * The analysis as a table, for MLR:Reflections and the report (design 7.20
 * "Report and persistence"): null unless the analysis was computed for this
 * adjust, so an output never carries a table that does not describe it.
 * Numbers are rounded; a value that is not finite is null. No path, site
 * or equipment string is in it.
 */
function MLRAnalysisTable( analysis, adjust )
{
   if ( !MLRAnalysisCurrent( analysis, adjust ) )
      return null;
   const Round = ( v, f ) => (typeof v === "number" && isFinite( v )) ? Math.round( v*f )/f : null;
   return {
      summary: analysis.summary.slice(),
      rows: analysis.rows.map( r => MLRAnalysisTableEdges( r, Round, MLRAnalysisTableVane( r, Round, {
         source: r.sourceId, key: r.key, label: r.label, verdict: r.verdict, stale: r.stale === true,
         left: Round( r.scores.left, 10 ), level: Round( r.scores.level, 10 ), body: Round( r.scores.body, 10 ),
         edge: Round( r.scores.edge, 10 ), vane: Round( r.scores.vane, 10 ), contrast: Round( r.scores.contrast, 100 ),
         suggestion: (r.suggestion !== null && r.suggestion !== undefined) ? JSON.parse( JSON.stringify( r.suggestion ) ) : null,
         marks: JSON.parse( JSON.stringify( r.marks || {} ) ),
         // design 7.22 (D63): the self-check's record, where it ran
         check: (r.measure !== undefined && r.measure.check !== undefined) ? {
            before: { body: Round( r.measure.check.before.body, 10 ), edge: Round( r.measure.check.before.edge, 10 ) },
            after: (r.measure.check.after !== null) ? { body: Round( r.measure.check.after.body, 10 ),
                                                        edge: Round( r.measure.check.after.edge, 10 ) } : null,
            kept: r.measure.check.kept.slice() } : undefined
      } ) ) ),
      classes: (analysis.classes || []).map( c => ( { key: c.key, discs: c.discs, measured: c.measured, r: Round( c.r, 100 ),
                                                       slope: Round( c.slope, 100 ), pairs: c.pairs, passed: c.passed } ) )
   };
}

/*
 * The report's lines for an analysis table (MLRAnalysisTable()): the
 * summary, then one line per reflection. None for a null table.
 */
function MLRAnalysisReportLines( table )
{
   if ( table === null || table === undefined )
      return [];
   const Pc = v => (v === null) ? "-" : Math.round( v ) + " %";
   const lines = [ "reflections analysed at Apply: " + table.summary.join( " " ) ];
   for ( const r of table.rows )
   {
      let s = "  " + r.label + ": " + r.verdict + (r.stale ? " (stale)" : "");
      if ( r.verdict !== "clipped" )
         s += ", left " + Pc( r.left ) + ", level " + ((r.level !== null && r.level > 0) ? "+" : "") + Pc( r.level ) +
              ", contrast " + ((r.contrast !== null) ? r.contrast.toFixed( 2 ) : "-");
      const g = r.suggestion;
      if ( g !== null )
      {
         const parts = [];
         if ( g.amount !== undefined )
            parts.push( "amount " + g.amount.toFixed( 2 ) );
         if ( g.slope !== undefined )
            parts.push( "slope " + g.slope.toFixed( 2 ) + " at " + Math.round( g.slopeAngle ) + " deg" );
         if ( g.bowl !== undefined || g.saddle !== undefined )
            parts.push( "shape" );
         if ( g.nudge !== undefined )
            parts.push( "moved (" + g.nudge[0].toFixed( 1 ) + ", " + g.nudge[1].toFixed( 1 ) + ") px" );
         // M11l (design 7.30, D179)
         if ( g.vane !== undefined )
            parts.push( "vane shadows " + g.vane.toFixed( 2 ) );
         // M11o (design 7.32, D202)
         if ( g.hole !== undefined && MLRAdjustEdgesText( g ).length > 0 )
            parts.push( MLRAdjustEdgesText( g ) );
         s += "; suggested " + parts.join( ", " );
      }
      const c = r.check;
      if ( c !== undefined && c !== null && c.after !== null )
         s += "; check body " + Pc( c.before.body ) + " -> " + Pc( c.after.body ) + ", edge " + Pc( c.before.edge ) + " -> " +
              Pc( c.after.edge ) + ((c.kept.length === 0) ? " (not set)" : "");
      // M11l (design 7.30, D179): what its vane shadows measure
      const vm = r.vaneMeasured;
      if ( vm !== undefined && vm !== null && vm.value !== null )
         s += "; vanes measured " + vm.value.toFixed( 2 ) + ((vm.error !== null) ? " ± " + vm.error.toFixed( 2 ) : "");
      // M11o (design 7.32, D202): what its edges measure, with the floors
      const em = r.edgesMeasured;
      if ( em !== undefined && em !== null && em.state === "measured" )
         s += "; edges measured" + ((em.fine === true) ? " on the full image" : "") + ": " + MLRReflEdgeMeasuredText( em );
      lines.push( s );
   }
   return lines;
}

// ----------------------------------------------------------------------------
// The analysis (design 7.20 point 1 to 5, with R18's changes; owner ruling
// 2026-11-30: positions, and brightness only where a disc departs from its
// class and its body confirms it)
// ----------------------------------------------------------------------------

#define MLR_REFL_SECTORS          24      // reflectionSectors
#define MLR_REFL_BAND_WIDTHS      2.5     // reflectionBand: max( 2.5 edge widths, ...
#define MLR_REFL_BAND_RADII       0.06    // ... 0.06 R )
#define MLR_REFL_SECTOR_CELLS     12      // a sector and band with fewer cells is left out (R18)
#define MLR_REFL_SECTOR_SIGMA     1.5     // ... and one whose a_k is known to worse than 1.5
#define MLR_REFL_MIN_CELLS        150     // reflectionMinCells
#define MLR_REFL_MIN_SECTORS      6       // reflectionMinSectors
#define MLR_REFL_EDGE_ZONE_MAX    0.25    // the edge zone of the scores: at most a quarter of the annulus (IC2220)
// the fine-structure estimator (design 7.22, D61, D62; R21)
#define MLR_REFL_FINE_BOX_PX      150     // reflectionFineBox: the high-pass box, +/- px
#define MLR_REFL_FINE_RIDGE       1.02    // the slope diagonals of the normal matrix
#define MLR_REFL_FINE_SECTORS     24      // 15 degree sectors of the turned azimuth
#define MLR_REFL_FINE_LO          0.12    // fit cells from eps - 0.12 ...
#define MLR_REFL_FINE_HI          1.12    // ... to 1.12 radii
#define MLR_REFL_FINE_SECTOR_DEN  0.05    // a fine sector amount needs 5 % of the largest sector's power
#define MLR_REFL_FINE_BODY_AREA   4800    // px^2: a body sector amount's cells
#define MLR_REFL_FINE_BODY_POWER  0.04    // and its sum of M0^2 over count meanM^2
#define MLR_REFL_FINE_AGREE       0.6     // reflectionFineAgree: Pearson r, fine against body
#define MLR_REFL_FINE_PAIRS       12      // at least 12 sector pairs in the class
#define MLR_REFL_SLOPE_MAX        0.5     // a larger slope is suggested at 0.5
#define MLR_REFL_SIGMA            3       // reflectionSigma
#define MLR_REFL_PAIR_CHI2        14.2    // reflectionPairChi2: a class of two, amount and slope together at 3 sigma (D112)
#define MLR_REFL_PAIR_BODY        0.25    // reflectionPairBody: ... and each body's sum of squares a quarter lower with both set
#define MLR_REFL_NUDGE_F          9       // reflectionNudgeF: max( 9, 3 x the class's largest null F ) (R18)
#define MLR_REFL_NUDGE_ROUNDS     8       // Gauss-Newton rounds of the position (R18: 4; 8 since the steps are capped) ...
#define MLR_REFL_NUDGE_CONVERGED  0.1     // ... converged below 0.1 px
#define MLR_REFL_MIN_AMOUNT       0.10    // smallest suggestions (R18)
#define MLR_REFL_MIN_SLOPE        0.15
#define MLR_REFL_MIN_SHAPE        0.10
#define MLR_REFL_MIN_NUDGE        0.5
#define MLR_REFL_MAX_NUDGE        0.05    // largest nudge, of the disc radius
#define MLR_REFL_CONTRAST_MAX     1       // reflectionContrastFlag = reflectionContrastMax (R18)
#define MLR_REFL_VETO             0.05    // reflectionVeto, for every brightness term (R18)
#define MLR_REFL_IRREGULAR        15      // reflectionIrregular, per cent (also the least edge leftover called "edges")

var MLR_REFL_NULL_RINGS = [ 1.20, 1.35, 1.50 ];   // reflectionNullRings: the model scaled (outer band only, R18)

/*
 * Weighted least squares of y on the columns X (arrays of rows): returns
 * { x, cov (unscaled inverse), rss, n } or null.
 */
function MLRReflLSQ( rows, y, w )
{
   const n = y.length;
   if ( n === 0 )
      return null;
   const p = rows[0].length;
   const N = new Float64Array( p*p );
   const b = new Float64Array( p );
   for ( let k = 0; k < n; ++k )
   {
      const wk = (w !== null && w !== undefined) ? w[k] : 1;
      const r = rows[k];
      for ( let a = 0; a < p; ++a )
      {
         b[a] += wk*r[a]*y[k];
         for ( let c = 0; c < p; ++c )
            N[a*p + c] += wk*r[a]*r[c];
      }
   }
   let trace = 0;
   for ( let a = 0; a < p; ++a )
      trace += N[a*p + a];
   const R = Float64Array.from( N );
   for ( let a = 0; a < p; ++a )
      R[a*p + a] += 1e-12*Math.max( trace/p, 1e-300 );
   const L = MLRCholesky( R, p );
   if ( L === null )
      return null;
   const x = MLRCholeskySolve( L, p, b );
   const cov = new Float64Array( p*p );
   for ( let c = 0; c < p; ++c )
   {
      const e = new Float64Array( p );
      e[c] = 1;
      const col = MLRCholeskySolve( L, p, e );
      for ( let a = 0; a < p; ++a )
         cov[a*p + c] = col[a];
   }
   let rss = 0;
   for ( let k = 0; k < n; ++k )
   {
      let m = 0;
      for ( let a = 0; a < p; ++a )
         m += x[a]*rows[k][a];
      const wk = (w !== null && w !== undefined) ? w[k] : 1;
      rss += wk*(y[k] - m)*(y[k] - m);
   }
   return { x, cov, rss, n };
}

/*
 * The largest gap (degrees) between valid sector centres around the circle,
 * and the span they cover.
 */
function MLRReflCoverage( angles )
{
   if ( angles.length === 0 )
      return { gap: 360, span: 0 };
   const a = angles.slice().sort( ( p, q ) => p - q );
   let gap = 360 - (a[a.length - 1] - a[0]);
   for ( let k = 1; k < a.length; ++k )
      gap = Math.max( gap, a[k] - a[k - 1] );
   return { gap, span: 360 - gap + 360/MLR_REFL_SECTORS };
}

/*
 * One reflection's model on the grid at its current values, with an extra
 * shift (image px) and a disc-size factor (the null rings): Float32Array of
 * the tile, and the scanned range.
 */
function MLRReflModel( tile, rr, extra, scale, plain )
{
   const out = new Float32Array( tile.width*tile.height );
   const ranges = [];
   if ( rr.kind === "ghost" )
   {
      const g = Object.assign( {}, rr.geometry, { cx: rr.geometry.cx + extra[0], cy: rr.geometry.cy + extra[1],
                                                  R: rr.geometry.R*scale } );
      if ( plain )
         Object.assign( g, { profile: null, own: null, gradient: 0 } );
      const range = {};
      MLRRenderGhostDisc( tile, g, { out, weight: rr.weight, rangeOut: range } );
      if ( range.i0 !== undefined )
         ranges.push( range );
      return { values: out, ranges };
   }
   const Scaled = g => (scale === 1) ? g :
                       Object.assign( {}, g, { NA: g.NA*scale, latticeNA: (g.latticeNA > 0) ? g.latticeNA*scale : g.latticeNA,
                                               interior: null, align: null } );
   for ( const cp of rr.copies )
   {
      // (D431: the light may differ from place to place)
      const geometry = Scaled( (cp.geometry !== undefined) ? cp.geometry : rr.geometry );
      const star = Object.assign( {}, cp.star, { x: cp.star.x + rr.dx + extra[0], y: cp.star.y + rr.dy + extra[1] } );
      const o = Object.assign( { out, edgeWidth: geometry.edgeWidth, ranges, weight: rr.weight*cp.weight, own: plain ? null : rr.own },
                               // M11j (D161): its own vane value
                               (rr.vane !== undefined && rr.vane !== 1) ? { vane: rr.vane } : {} );
      // M11n (design 7.31): its edge values as drawn (plain: no rim; a
      // resized disc drops the alignment, as the fitted one is dropped)
      if ( rr.edges !== undefined && rr.edges !== null )
         MLRReflectionEdgeOptions( o, rr.edges, geometry, rr.m, rr.n, { rim: !plain, align: scale === 1 } );
      MLRRenderOrder( tile, star, geometry, rr.m, rr.n, o );
   }
   return { values: out, ranges };
}

/*
 * The pupil coordinates of a lattice disc's cells out to reach disc radii
 * (R18): the renderer in capture mode on a filled disc of reach x the
 * radius, so that the plate map's radial stretch of the higher orders, the
 * distortion and the disc's edge alignment are those of the model; a circle
 * about the centre puts a second order's edge 10 % outside its band. Per
 * cell the copy it lies deepest in. Returns Map q -> [ rho, phi ].
 */
function MLRReflPupilCoords( tile, rr, reach )
{
   const L = rr.lattice;
   const cap = MLRLatticeGeometry( Object.assign( {}, L, {
      discRadius: L.discRadius*reach, epsilon: 0, vanes: null, interior: null, edgeWidth: 1, holeEdgeWidth: -1, edgeTail: 0,
      edgeTailLength: 0, gradient: 0, gradients: null } ) );
   const k = cap.latticeNA/rr.geometry.latticeNA;
   const al = MLRAlignOf( rr.geometry, rr.m, rr.n );
   const align = (al !== null) ? { outer: al.outer, hole: al.hole, eps: rr.geometry.epsilon } : null;
   const out = new Map();
   for ( const cp of rr.copies )
   {
      const star = Object.assign( {}, cp.star, { x: cp.star.x + rr.dx + ((al !== null) ? al.tx : 0),
                                                 y: cp.star.y + rr.dy + ((al !== null) ? al.ty : 0) } );
      const cells = MLRInteriorOrderCells( tile, { geometry: cap, star }, rr.m, rr.n, rr.buf );
      for ( let t = 0; t < cells.q.length; ++t )
      {
         const c = cells.ct[t]*rr.dirX - cells.st[t]*rr.dirY;
         const s = cells.st[t]*rr.dirX + cells.ct[t]*rr.dirY;
         let rho = cells.rho[t]*k;
         if ( align !== null )
            rho *= MLRAlignFactor( align, rho*c, rho*s, 1 );
         const q = cells.q[t];
         const had = out.get( q );
         if ( had === undefined || rho < had[0] )
            out.set( q, [ rho, Math.atan2( s, c ) ] );
      }
   }
   return out;
}

/*
 * The cells of a reflection's footprint with their pupil radius and image
 * azimuth: { q[], rho[], phi[] (radians), M[] } (M the model there), over
 * its scanned range, where the model is above 0 or within band of an edge.
 * A lattice disc takes its pupil coordinates from the renderer
 * (MLRReflPupilCoords(), cached per reach); a ghost is a circle.
 */
function MLRReflCells( tile, rr, model, extraRho )
{
   if ( rr.kind === "disc" && rr.lattice !== undefined && rr.buf !== undefined )
   {
      const reach = 1 + extraRho + 0.1;
      const key = reach.toFixed( 3 );
      if ( rr.coords === undefined )
         rr.coords = {};
      if ( rr.coords[key] === undefined )
         rr.coords[key] = MLRReflPupilCoords( tile, rr, reach );
      const co = rr.coords[key];
      const qs = [];
      const rhos = [];
      const phis = [];
      const Ms = [];
      for ( const [ q, v ] of co )
      {
         if ( !(model.values[q] > 0) && v[0] > 1 + extraRho )
            continue;
         qs.push( q );
         rhos.push( v[0] );
         phis.push( v[1] );
         Ms.push( model.values[q] );
      }
      return { q: qs, rho: rhos, phi: phis, M: Ms };
   }
   const W = tile.width;
   const f = tile.scale;
   const pad = Math.ceil( (extraRho + 0.1)*rr.R/f ) + 2;
   const q = [];
   const rho = [];
   const phi = [];
   const M = [];
   const centres = rr.centres;
   for ( const r of model.ranges )
      for ( let j = Math.max( 0, r.j0 - pad ); j <= Math.min( tile.height - 1, r.j1 + pad ); ++j )
         for ( let i = Math.max( 0, r.i0 - pad ); i <= Math.min( W - 1, r.i1 + pad ); ++i )
         {
            const k = j*W + i;
            const x = MLRTileCentre( tile.x0, i, f );
            const y = MLRTileCentre( tile.y0, j, f );
            let best = Infinity;
            let bc = null;
            for ( const c of centres )
            {
               const d = Math.hypot( x - c.x, y - c.y );
               if ( d < best )
               {
                  best = d;
                  bc = c;
               }
            }
            const p = best/rr.R;
            if ( !(model.values[k] > 0) && p > 1 + extraRho )
               continue;
            q.push( k );
            rho.push( p );
            phi.push( Math.atan2( y - bc.y, x - bc.x ) );
            M.push( model.values[k] );
         }
   // a range scanned twice (copies) gives a cell twice: keep the first
   const seen = new Set();
   const keep = [];
   for ( let t = 0; t < q.length; ++t )
      if ( !seen.has( q[t] ) )
      {
         seen.add( q[t] );
         keep.push( t );
      }
   return { q: keep.map( t => q[t] ), rho: keep.map( t => rho[t] ), phi: keep.map( t => phi[t] ), M: keep.map( t => M[t] ) };
}

/*
 * The bands of a reflection: [ { rhoE, lo, hi } ], the outer and the hole
 * edge, merged into one at ( 1 + eps )/2 where they overlap (R18).
 */
function MLRReflBands( rr )
{
   const z = Math.max( MLR_REFL_BAND_WIDTHS*rr.edgeWidth, MLR_REFL_BAND_RADII*rr.R )/rr.R;
   if ( !(rr.eps > 0) )
      return [ { name: "outer", rhoE: 1, lo: 1 - z, hi: 1 + z } ];
   if ( 1 - z <= rr.eps + z )
      return [ { name: "merged", rhoE: (1 + rr.eps)/2, lo: rr.eps - z, hi: 1 + z } ];
   return [ { name: "outer", rhoE: 1, lo: 1 - z, hi: 1 + z }, { name: "hole", rhoE: rr.eps, lo: rr.eps - z, hi: rr.eps + z } ];
}

/*
 * The fine-structure fit of one lattice disc (design 7.22, D61; R21 7.2):
 * the high-passed leftover y0 = y + Mdrawn - M0 regressed on the
 * high-passed M0, M0 u and M0 v (u, v in the disc's turned frame, rho
 * capped at 1), over the cells from eps - 0.12 to 1.12 radii; the normal
 * equations per 15 degree sector of the turned azimuth, so that the
 * jackknife over sectors gives the errors and each sector its own amount.
 * mv: the disc at its measured place drawn as fitted (weight0, own0);
 * M0: its model; Mdrawn: the disc's model as drawn now, at its place; y:
 * I - C - B; usable, between: the analysis's cells; spike( x, y ): true on
 * a spike strip. Returns { alpha, bu, bv, sigma: [ 3 ], aK, bK (per
 * sector, NaN where none), sectors (fine sector amounts) } or null.
 */
function MLRReflFineFit( tile, mv, M0, Mdrawn, y, usable, between, spike, meanM, box )
{
   const W = tile.width;
   const H = tile.height;
   const f = tile.scale;
   const cells = MLRReflCells( tile, mv, { values: M0, ranges: [] }, 0.3 );
   if ( cells.q.length === 0 || !(meanM > 0) )
      return null;
   const theta = Math.atan2( mv.dirY, mv.dirX );
   const eps = mv.eps;
   const ze = Math.min( Math.max( 0.05, 2*mv.edgeWidth/mv.R ), MLR_REFL_EDGE_ZONE_MAX*(1 - eps) );
   const vanes = MLRReflVaneStripLines( mv.geometry.vanes );
   const vaneHalf = mv.geometry.vanes ? (mv.geometry.vanes.width || 0.025) : 0;
   // the bounding box of the disc's cells
   let i0 = W;
   let i1 = -1;
   let j0 = H;
   let j1 = -1;
   const at = new Map();
   for ( let t = 0; t < cells.q.length; ++t )
   {
      const q = cells.q[t];
      const i = q % W;
      const j = (q - i)/W;
      i0 = Math.min( i0, i );
      i1 = Math.max( i1, i );
      j0 = Math.min( j0, j );
      j1 = Math.max( j1, j );
      at.set( q, t );
   }
   const bw = i1 - i0 + 1;
   const bh = j1 - j0 + 1;
   // valid cells, and the four quantities on them, summed-area tables
   const S = [ 0, 1, 2, 3, 4 ].map( () => new Float64Array( (bw + 1)*(bh + 1) ) );   // count, y0, M0, M0 u, M0 v
   const val = new Float64Array( 4*bw*bh );
   const ok = new Uint8Array( bw*bh );
   for ( let j = 0; j < bh; ++j )
   {
      const yy = MLRTileCentre( tile.y0, j0 + j, f );
      for ( let i = 0; i < bw; ++i )
      {
         const q = (j0 + j)*W + i0 + i;
         const k = j*bw + i;
         const xx = MLRTileCentre( tile.x0, i0 + i, f );
         const good = usable[q] && !spike( xx, yy ) && (M0[q] > 0 || between[q]);
         if ( good )
         {
            ok[k] = 1;
            const y0 = y[q] + Mdrawn[q] - M0[q];
            let u = 0;
            let v = 0;
            const t = at.get( q );
            if ( t !== undefined && M0[q] > 0 )
            {
               const r = Math.min( cells.rho[t], 1 );
               const psi = cells.phi[t] - theta;
               u = r*Math.cos( psi );
               v = r*Math.sin( psi );
            }
            val[4*k] = y0;
            val[4*k + 1] = M0[q];
            val[4*k + 2] = M0[q]*u;
            val[4*k + 3] = M0[q]*v;
         }
      }
   }
   for ( let j = 0; j < bh; ++j )
      for ( let i = 0; i < bw; ++i )
      {
         const k = j*bw + i;
         const o = (j + 1)*(bw + 1) + i + 1;
         const up = j*(bw + 1) + i + 1;
         const left = (j + 1)*(bw + 1) + i;
         const diag = j*(bw + 1) + i;
         S[0][o] = ok[k] + S[0][up] + S[0][left] - S[0][diag];
         for ( let c = 0; c < 4; ++c )
            S[c + 1][o] = (ok[k] ? val[4*k + c] : 0) + S[c + 1][up] + S[c + 1][left] - S[c + 1][diag];
      }
   const h = Math.max( 1, Math.round( box/f ) );
   const minCount = (2*h + 1)*(2*h + 1)/4;
   const Box = ( T, ia, ib, ja, jb ) => T[(jb + 1)*(bw + 1) + ib + 1] - T[ja*(bw + 1) + ib + 1] - T[(jb + 1)*(bw + 1) + ia] +
                                       T[ja*(bw + 1) + ia];
   // the normal equations per sector, and the sector amounts
   const NS = MLR_REFL_FINE_SECTORS;
   const A = [];
   for ( let k = 0; k < NS; ++k )
      A.push( { xx: new Float64Array( 9 ), xy: new Float64Array( 3 ), n: 0, fy: 0, fm: 0, by: 0, bm: 0, bn: 0 } );
   for ( let t = 0; t < cells.q.length; ++t )
   {
      const q = cells.q[t];
      const i = (q % W) - i0;
      const j = (q - (q % W))/W - j0;
      const k = j*bw + i;
      if ( !ok[k] )
         continue;
      const p = cells.rho[t];
      let psi = cells.phi[t] - theta;
      psi = ((psi % (2*Math.PI)) + 2*Math.PI) % (2*Math.PI);
      const sector = Math.min( NS - 1, Math.floor( psi*NS/(2*Math.PI) ) );
      const e = A[sector];
      // the body amount of the sector (the body zone, off the vanes)
      const y0 = val[4*k];
      const m0 = val[4*k + 1];
      let inVane = false;
      for ( const vv of vanes )
         if ( Math.abs( Math.sin( cells.phi[t] - vv.a )*p - vv.p ) < 3*vaneHalf )
            inVane = true;
      if ( m0 > 0 && !inVane && p >= eps + 0.05 && p <= 0.95 && !(Math.abs( p - 1 ) < ze || (eps > 0 && Math.abs( p - eps ) < ze)) )
      {
         e.by += m0*y0;
         e.bm += m0*m0;
         ++e.bn;
      }
      if ( p < eps - MLR_REFL_FINE_LO || p > MLR_REFL_FINE_HI )
         continue;
      const ia = Math.max( 0, i - h );
      const ib = Math.min( bw - 1, i + h );
      const ja = Math.max( 0, j - h );
      const jb = Math.min( bh - 1, j + h );
      const N = Box( S[0], ia, ib, ja, jb );
      if ( N < minCount )
         continue;
      const x = [ 0, 0, 0 ];
      const hy = y0 - Box( S[1], ia, ib, ja, jb )/N;
      for ( let c = 0; c < 3; ++c )
         x[c] = val[4*k + 1 + c] - Box( S[c + 2], ia, ib, ja, jb )/N;
      for ( let r = 0; r < 3; ++r )
      {
         e.xy[r] += x[r]*hy;
         for ( let c = 0; c < 3; ++c )
            e.xx[3*r + c] += x[r]*x[c];
      }
      e.fy += x[0]*hy;
      e.fm += x[0]*x[0];
      ++e.n;
   }
   const Solve = ( xx, xy ) =>
   {
      const a = Float64Array.from( xx );
      a[4] *= MLR_REFL_FINE_RIDGE;
      a[8] *= MLR_REFL_FINE_RIDGE;
      const b = Float64Array.from( xy );
      // Gaussian elimination, partial pivoting
      for ( let c = 0; c < 3; ++c )
      {
         let piv = c;
         for ( let r = c + 1; r < 3; ++r )
            if ( Math.abs( a[3*r + c] ) > Math.abs( a[3*piv + c] ) )
               piv = r;
         if ( !(Math.abs( a[3*piv + c] ) > 0) )
            return null;
         if ( piv !== c )
         {
            for ( let k = 0; k < 3; ++k )
            {
               const tmp = a[3*c + k];
               a[3*c + k] = a[3*piv + k];
               a[3*piv + k] = tmp;
            }
            const tb = b[c];
            b[c] = b[piv];
            b[piv] = tb;
         }
         for ( let r = c + 1; r < 3; ++r )
         {
            const g = a[3*r + c]/a[3*c + c];
            for ( let k = c; k < 3; ++k )
               a[3*r + k] -= g*a[3*c + k];
            b[r] -= g*b[c];
         }
      }
      const xs = [ 0, 0, 0 ];
      for ( let r = 2; r >= 0; --r )
      {
         let v = b[r];
         for ( let k = r + 1; k < 3; ++k )
            v -= a[3*r + k]*xs[k];
         xs[r] = v/a[3*r + r];
      }
      return xs.every( v => v === v ) ? xs : null;
   };
   const totXX = new Float64Array( 9 );
   const totXY = new Float64Array( 3 );
   const used = [];
   for ( let k = 0; k < NS; ++k )
      if ( A[k].n > 0 )
      {
         used.push( k );
         for ( let c = 0; c < 9; ++c )
            totXX[c] += A[k].xx[c];
         for ( let c = 0; c < 3; ++c )
            totXY[c] += A[k].xy[c];
      }
   const theta0 = (used.length >= 3) ? Solve( totXX, totXY ) : null;
   if ( theta0 === null )
      return null;
   // the delete-one-sector jackknife
   const jk = [];
   for ( const k of used )
   {
      const xx = Float64Array.from( totXX );
      const xy = Float64Array.from( totXY );
      for ( let c = 0; c < 9; ++c )
         xx[c] -= A[k].xx[c];
      for ( let c = 0; c < 3; ++c )
         xy[c] -= A[k].xy[c];
      const tk = Solve( xx, xy );
      if ( tk !== null )
         jk.push( tk );
   }
   const sigma = [ 0, 1, 2 ].map( c =>
   {
      if ( jk.length < 2 )
         return Infinity;
      const m = jk.reduce( ( s2, v ) => s2 + v[c], 0 )/jk.length;
      const ss = jk.reduce( ( s2, v ) => s2 + (v[c] - m)*(v[c] - m), 0 );
      return Math.sqrt( (jk.length - 1)/jk.length*ss );
   } );
   // the sector amounts: fine (5 % of the largest power) and body
   const maxFm = Math.max( 0, ...A.map( e => e.fm ) );
   const aK = A.map( e => (e.fm > MLR_REFL_FINE_SECTOR_DEN*maxFm && e.fm > 0) ? e.fy/e.fm : NaN );
   const minBody = MLR_REFL_FINE_BODY_AREA/(f*f);
   const bK = A.map( e => (e.bn >= minBody && e.bm > MLR_REFL_FINE_BODY_POWER*e.bn*meanM*meanM) ? e.by/e.bm : NaN );
   return { alpha: theta0[0], bu: theta0[1], bv: theta0[2], sigma, aK, bK,
            sectors: aK.filter( v => v === v ).length, cells: A.reduce( ( s2, e ) => s2 + e.n, 0 ) };
}

/*
 * A reflection's body and edge leftover (rms, % of meanM, the noise floor
 * taken out), on its cells: the zones of the analysis (MLRAnalyseReflections,
 * the edge zone at most a quarter of the annulus). { body, edge } (NaN with
 * under 4 cells).
 */
function MLRReflZoneScores( rr, cells, yv, usable, floor, meanM )
{
   const eps = rr.eps;
   const ze = Math.min( Math.max( 0.05, 2*rr.edgeWidth/rr.R ), MLR_REFL_EDGE_ZONE_MAX*(1 - eps) );
   const vanes = (rr.kind === "disc") ? MLRReflVaneStripLines( rr.geometry.vanes ) : [];
   const vaneHalf = (rr.kind === "disc" && rr.geometry.vanes) ? (rr.geometry.vanes.width || 0.025) : 0;
   let sb = 0;
   let nb = 0;
   let se = 0;
   let ne = 0;
   for ( let t = 0; t < cells.q.length; ++t )
   {
      const q = cells.q[t];
      if ( !usable[q] || !(cells.M[t] > 0) )
         continue;
      const p = cells.rho[t];
      let inVane = false;
      for ( const v of vanes )
         if ( Math.abs( Math.sin( cells.phi[t] - v.a )*p - v.p ) < 3*vaneHalf )
            inVane = true;
      if ( inVane )
         continue;
      const r = yv[q];
      if ( Math.abs( p - 1 ) < ze || (eps > 0 && Math.abs( p - eps ) < ze) )
      {
         se += r*r;
         ++ne;
      }
      else if ( p >= eps + 0.05 && p <= 0.95 )
      {
         sb += r*r;
         ++nb;
      }
   }
   const Rms = ( s, k ) => (k >= 4 && meanM > 0) ? 100*Math.sqrt( Math.max( 0, s/k - floor*floor ) )/meanM : NaN;
   return { body: Rms( sb, nb ), edge: Rms( se, ne ) };
}

#define MLR_REFL_CHECK_RISE       1       // a zone may rise by at most 1 point (design 9.3 e, "not worse")

/*
 * The self-check of a suggestion (owner's plan, 2026-12-01): the reflection
 * drawn with the suggestion set (that reflection only), the leftover it
 * then leaves on its own zones against the leftover now. A suggestion is
 * kept when neither the body nor the edge rises by more than
 * MLR_REFL_CHECK_RISE points and their sum falls; else the groups that pass
 * alone (amount, slope, shape, position), together if that passes, else the
 * best one alone; else none. Returns { suggestion (or null), report:
 * { before, after, kept: [ groups ] } }.
 */
function MLRReflSelfCheck( tile, maps, result, a, ref, rr, suggestion, y, usable, floor, buf )
{
   const n = tile.width*tile.height;
   const nc = maps.mean.length;
   const m0 = MLRReflModel( tile, rr, [ 0, 0 ], 1, false );
   const cells0 = MLRReflCells( tile, rr, m0, 0 );
   const before = MLRReflZoneScores( rr, cells0, y, usable, floor, rr.meanM );
   const Try = sg =>
   {
      const a2 = MLRAdjustSetReflection( a, rr.sourceId, rr.key, sg, "suggested" );
      const plan2 = MLRRemovalPlan( result.lattices, maps.fullWidth, maps.fullHeight, nc, { sources: result.sources, adjust: a2 } );
      const rr2 = MLRReflItems( plan2, result, a2, ref ).find( q => q.sourceId === rr.sourceId && q.key === rr.key );
      if ( rr2 === undefined )
         return null;
      rr2.buf = buf;
      const m2 = MLRReflModel( tile, rr2, [ 0, 0 ], 1, false );
      const y2 = Float64Array.from( y );
      for ( let q = 0; q < n; ++q )
      {
         const d = m2.values[q] - m0.values[q];
         if ( d !== 0 )
            y2[q] -= d;
      }
      const after = MLRReflZoneScores( rr2, MLRReflCells( tile, rr2, m2, 0 ), y2, usable, floor, rr.meanM );
      return after;
   };
   const Passes = after =>
   {
      if ( after === null )
         return false;
      const Rise = k => (before[k] === before[k] && after[k] === after[k]) ? after[k] - before[k] : 0;
      const sumB = ((before.body === before.body) ? before.body : 0) + ((before.edge === before.edge) ? before.edge : 0);
      const sumA = ((after.body === after.body) ? after.body : 0) + ((after.edge === after.edge) ? after.edge : 0);
      return Rise( "body" ) <= MLR_REFL_CHECK_RISE && Rise( "edge" ) <= MLR_REFL_CHECK_RISE && sumA < sumB;
   };
   const Sum = s => ((s.body === s.body) ? s.body : 0) + ((s.edge === s.edge) ? s.edge : 0);
   const full = Try( suggestion );
   if ( Passes( full ) )
      return { suggestion, report: { before, after: full, kept: Object.keys( MLR_SUGGESTION_GROUPS ).filter( g =>
               MLR_SUGGESTION_GROUPS[g].some( k => suggestion[k] !== undefined ) ) } };
   // the groups alone
   const groups = Object.keys( MLR_SUGGESTION_GROUPS ).filter( g => MLR_SUGGESTION_GROUPS[g].some( k => suggestion[k] !== undefined ) );
   const Part = list =>
   {
      const sg = {};
      for ( const g of list )
         for ( const k of MLR_SUGGESTION_GROUPS[g] )
            if ( suggestion[k] !== undefined )
               sg[k] = suggestion[k];
      return sg;
   };
   const passing = [];
   let best = null;
   if ( groups.length > 1 )
      for ( const g of groups )
      {
         const after = Try( Part( [ g ] ) );
         if ( Passes( after ) )
         {
            passing.push( g );
            if ( best === null || Sum( after ) < Sum( best.after ) )
               best = { groups: [ g ], after };
         }
      }
   if ( passing.length > 1 )
   {
      const after = Try( Part( passing ) );
      if ( Passes( after ) )
         best = { groups: passing, after };
   }
   if ( best === null )
      return { suggestion: null, report: { before, after: full, kept: [] } };
   return { suggestion: Part( best.groups ), report: { before, after: best.after, kept: best.groups } };
}

/*
 * The position of a reflection by Gauss-Newton on its edge bands (R18): per
 * sector and band the amount and a linear baseline are profiled out; the
 * shift ( dx, dy ) solved from the model's gradient; at most
 * MLR_REFL_NUDGE_ROUNDS rounds. Returns { dx, dy, F (first round),
 * converged }. bandsOnly: the outer band alone (the null rings).
 */
function MLRReflPosition( tile, rr, y, usable, scale, outerOnly, positionAmount )
{
   const perSector = positionAmount !== "common";
   const f = tile.scale;
   const W = tile.width;
   let dx = 0;
   let dy = 0;
   let F = 0;
   let converged = false;
   const rounds = (scale !== 1) ? 1 : MLR_REFL_NUDGE_ROUNDS;
   // y is the residual against the model where it is now; each round regresses
   // the residual against the model where this round has moved it
   const model0 = MLRReflModel( tile, rr, [ 0, 0 ], scale, scale !== 1 );
   for ( let round = 0; round < rounds; ++round )
   {
      const model = (round === 0) ? model0 : MLRReflModel( tile, rr, [ dx, dy ], scale, scale !== 1 );
      const cells = MLRReflCells( tile, rr, model, 0.3 + (scale - 1) );
      const bands = (scale !== 1 || outerOnly) ? [ { name: "outer", rhoE: scale, lo: scale - 0.08, hi: scale + 0.08 } ] :
                    MLRReflBands( rr );
      // the gradient of the model (per image px), by central differences
      const G = ( q, step ) =>
      {
         const a = model.values[q + step];
         const b = model.values[q - step];
         return ((a !== undefined) ? a : 0) - ((b !== undefined) ? b : 0);
      };
      // per group (band, sector): profile out [ M, 1, t ]; accumulate the
      // 2 x 2 system of the shift
      const groups = new Map();
      for ( let t = 0; t < cells.q.length; ++t )
      {
         const q = cells.q[t];
         if ( !usable[q] )
            continue;
         for ( let b = 0; b < bands.length; ++b )
         {
            const B = bands[b];
            if ( cells.rho[t] < B.lo || cells.rho[t] > B.hi )
               continue;
            let a = cells.phi[t];
            if ( a < 0 )
               a += 2*Math.PI;
            const s = Math.min( MLR_REFL_SECTORS - 1, Math.floor( a*MLR_REFL_SECTORS/(2*Math.PI) ) );
            const key = b*MLR_REFL_SECTORS + s;
            if ( !groups.has( key ) )
               groups.set( key, [] );
            const i = q % W;
            groups.get( key ).push( [ cells.M[t], 1, cells.rho[t] - B.rhoE,
                                      -((i > 0 && i < W - 1) ? G( q, 1 ) : 0)/(2*f),
                                      -G( q, W )/(2*f), y[q] + model0.values[q] - model.values[q] ] );
         }
      }
      // per group (band, sector) the amount and the baseline [ M, 1, t ] are
      // profiled out (R18), so that what varies from sector to sector does
      // not read as a shift; positionAmount "common": one amount for the
      // whole reflection, only [ 1, t ] per group (test option)
      const p = perSector ? 2 : 3;
      const cols = perSector ? [ 3, 4, 5 ] : [ 3, 4, 0, 5 ];
      const N = new Float64Array( p*p );
      const bv = new Float64Array( p );
      let rss0 = 0;
      let nAll = 0;
      for ( const rows of groups.values() )
      {
         if ( rows.length < MLR_REFL_SECTOR_CELLS )
            continue;
         const Z = perSector ? rows.map( r => [ r[0], 1, r[2] ] ) : rows.map( r => [ 1, r[2] ] );
         const fits = cols.map( c => MLRReflLSQ( Z, rows.map( r => r[c] ), null ) );
         if ( fits.some( v => v === null ) )
            continue;
         for ( let k = 0; k < rows.length; ++k )
         {
            const z = Z[k];
            const R = j =>
            {
               let m = 0;
               for ( let a = 0; a < z.length; ++a )
                  m += fits[j].x[a]*z[a];
               return rows[k][cols[j]] - m;
            };
            const c = [];
            for ( let a = 0; a < p; ++a )
               c.push( R( a ) );
            const ry = R( p );
            for ( let a = 0; a < p; ++a )
            {
               bv[a] += c[a]*ry;
               for ( let b = 0; b < p; ++b )
                  N[a*p + b] += c[a]*c[b];
            }
            rss0 += ry*ry;
         }
         nAll += rows.length - Z[0].length;
      }
      if ( nAll < 10 )
         break;
      // F of the two shift terms (against the common amount alone, when
      // there is one)
      const Lp = MLRCholesky( Float64Array.from( N ), p );
      if ( Lp === null || (!perSector && !(N[8] > 0)) )
         break;
      const sol = MLRCholeskySolve( Lp, p, bv );
      let sx = sol[0];
      let sy = sol[1];
      let gainAll = 0;
      for ( let a = 0; a < p; ++a )
         gainAll += sol[a]*bv[a];
      const gainAmount = perSector ? 0 : bv[2]*bv[2]/N[8];
      if ( round === 0 )
      {
         const s2 = Math.max( (rss0 - gainAll)/Math.max( 1, nAll - p ), 1e-300 );
         F = ((gainAll - gainAmount)/2)/s2;
      }
      // damped: a step at most a quarter of the bound, and none past it
      const step = Math.hypot( sx, sy );
      const cap = 0.25*MLR_REFL_MAX_NUDGE*rr.R;
      if ( step > cap )
      {
         sx *= cap/step;
         sy *= cap/step;
      }
      dx += sx;
      dy += sy;
      if ( Math.hypot( dx, dy ) > MLR_REFL_MAX_NUDGE*rr.R )
         break;
      if ( Math.hypot( sx, sy ) < MLR_REFL_NUDGE_CONVERGED )
      {
         converged = true;
         break;
      }
   }
   return { dx, dy, F, converged };
}

/*
 * The sector fits and the surface of the brightness terms (design 7.20
 * point 2, R18): per sector and band, I - C - B ~ a_k M + p0 + p1 t; then
 * the weighted surface a_k ~ delta + rho_e ( sx cos phi + sy sin phi ) +
 * gamma b( rho_e ) + rho_e^2 ( axx cos 2 phi + axy sin 2 phi ), each term
 * kept by its coverage. Returns { sectors, delta, slope: [ sx, sy ], gamma,
 * saddle: [ axx, axy ], sigma: { ... } } (null terms not measurable).
 */
function MLRReflSurface( tile, rr, y, usable, scale )
{
   const model = MLRReflModel( tile, rr, [ 0, 0 ], scale, scale !== 1 );
   const cells = MLRReflCells( tile, rr, model, 0.3 + (scale - 1) );
   const bands = (scale !== 1) ? [ { name: "outer", rhoE: scale, lo: scale - 0.08, hi: scale + 0.08 } ] : MLRReflBands( rr );
   const groups = new Map();
   for ( let t = 0; t < cells.q.length; ++t )
   {
      const q = cells.q[t];
      if ( !usable[q] )
         continue;
      for ( let b = 0; b < bands.length; ++b )
      {
         const B = bands[b];
         if ( cells.rho[t] < B.lo || cells.rho[t] > B.hi )
            continue;
         let a = cells.phi[t];
         if ( a < 0 )
            a += 2*Math.PI;
         const s = Math.min( MLR_REFL_SECTORS - 1, Math.floor( a*MLR_REFL_SECTORS/(2*Math.PI) ) );
         const key = b*MLR_REFL_SECTORS + s;
         if ( !groups.has( key ) )
            groups.set( key, { b, s, rows: [], y: [] } );
         const g = groups.get( key );
         g.rows.push( [ cells.M[t], 1, cells.rho[t] - B.rhoE ] );
         g.y.push( y[q] );
      }
   }
   const sectors = [];
   // why sectors were dropped (diagnostics): too few cells, no solve, loose
   const dropped = { few: 0, solve: 0, loose: 0, sigmas: [] };
   for ( const g of groups.values() )
   {
      if ( g.rows.length < MLR_REFL_SECTOR_CELLS )
      {
         ++dropped.few;
         continue;
      }
      const fit = MLRReflLSQ( g.rows, g.y, null );
      if ( fit === null || !(fit.cov[0] > 0) )
      {
         ++dropped.solve;
         continue;
      }
      const s2 = fit.rss/Math.max( 1, fit.n - 3 );
      const sigma = Math.sqrt( fit.cov[0]*s2 );
      if ( !(sigma <= MLR_REFL_SECTOR_SIGMA) )
      {
         ++dropped.loose;
         dropped.sigmas.push( sigma );
         continue;
      }
      sectors.push( { band: bands[g.b], phi: (g.s + 0.5)*2*Math.PI/MLR_REFL_SECTORS, a: fit.x[0], sigma } );
   }
   const out = { sectors: sectors.length, delta: null, slope: null, gamma: null, saddle: null, sigma: {}, dropped,
                 groups: groups.size };
   if ( sectors.length < MLR_REFL_MIN_SECTORS )
      return out;
   const cov = MLRReflCoverage( sectors.map( s => s.phi*180/Math.PI ) );
   const useSlope = cov.span > 180 && cov.gap <= 90;
   const hole = bands.some( b => b.name === "hole" ) && sectors.some( s => s.band.name === "hole" );
   const useShape = cov.span > 270 && cov.gap <= 60;
   const rows = [];
   const yy = [];
   const ww = [];
   const eps2 = (rr.eps > 0) ? rr.eps*rr.eps : 0;
   for ( const s of sectors )
   {
      const r = s.band.rhoE;
      const row = [ 1 ];
      if ( useSlope )
         row.push( r*Math.cos( s.phi ), r*Math.sin( s.phi ) );
      if ( useShape && hole )
         row.push( (2*r*r - 1 - eps2)/(1 - eps2) );
      if ( useShape )
         row.push( r*r*Math.cos( 2*s.phi ), r*r*Math.sin( 2*s.phi ) );
      rows.push( row );
      yy.push( s.a );
      ww.push( 1/(s.sigma*s.sigma) );
   }
   const fit = MLRReflLSQ( rows, yy, ww );
   if ( fit === null )
      return out;
   const p = rows[0].length;
   const scaleCov = Math.max( 1, fit.rss/Math.max( 1, fit.n - p ) );
   const Sig = a => Math.sqrt( fit.cov[a*p + a]*scaleCov );
   let at = 0;
   out.delta = fit.x[at];
   out.sigma.delta = Sig( at++ );
   if ( useSlope )
   {
      out.slope = [ fit.x[at], fit.x[at + 1] ];
      out.sigma.slope = Math.max( Sig( at ), Sig( at + 1 ) );
      at += 2;
   }
   if ( useShape && hole )
   {
      out.gamma = fit.x[at];
      out.sigma.gamma = Sig( at++ );
   }
   if ( useShape )
   {
      out.saddle = [ fit.x[at], fit.x[at + 1] ];
      out.sigma.saddle = Math.max( Sig( at ), Sig( at + 1 ) );
   }
   return out;
}

// ----------------------------------------------------------------------------
// The vane amount (design 7.30, "Analyse and the vane amount"; revision 8.19,
// D175 to D181; R38): each lattice disc's vane shadows measured in its own
// strips, and the rule that may suggest its vane amount
// ----------------------------------------------------------------------------

#define MLR_REFL_VANE_WINDOW        5       // vane half-widths each side of a line
#define MLR_REFL_VANE_BINS          4       // pieces along an arm
#define MLR_REFL_VANE_CLIP          4       // a piece's cells farther than 4 robust sigma from its fit are left out, once
#define MLR_REFL_VANE_PIECE_CELLS   12      // a piece's usable cells, ...
#define MLR_REFL_VANE_STRIP_CELLS   3       // ... of them in the strip (the shadows' light at half the piece's largest) ...
#define MLR_REFL_VANE_BESIDE_CELLS  6       // ... and beside it
#define MLR_REFL_VANE_BESIDE        2.5     // beside a line: farther than 2.5 half-widths
#define MLR_REFL_VANE_PIECE_DEN     0.05    // a piece counts with 5 % of the largest piece's power
#define MLR_REFL_VANE_MIN_PIECES    4       // the pieces a reflection needs, ...
#define MLR_REFL_VANE_MIN_ARMS      2       // ... on two arms
#define MLR_REFL_VANE_NULL_PIECES   2       // the pieces a turned copy needs
#define MLR_REFL_VANE_STRIPS        3       // the strips of the veto: within 3 half-widths of a line
#define MLR_REFL_VANE_JUDGED        0.3333333333333333   // judged at an own floor of 1/3 or less
#define MLR_REFL_VANE_COMMON        3       // the judged reflections the common value needs
#define MLR_REFL_VANE_COMMON_ERROR  1.25    // its error: 1.25 x the larger of their floors' rms and scatter, over root n
#define MLR_REFL_MIN_VANE           0.10    // the smallest vane suggestion (and the common value's least difference)
#define MLR_REFL_VANE_MAX           2       // the control's range: 0 ... 2

var MLR_REFL_VANE_TURNS = [ 20, 30, 40, 50, 60, 70 ];   // the null: the shadows turned by these, degrees

/*
 * The least-squares plane a + b d + c t of ys over the cells (ds across the
 * line, ts along it) taken out: the residuals (Float64Array), or null for a
 * singular system (a 3 x 3 solve by Cramer's rule).
 */
function MLRReflVanePlaneOut( ys, ds, ts )
{
   const n = ys.length;
   let s1 = n, sd = 0, st = 0, sdd = 0, sdt = 0, stt = 0, sy = 0, syd = 0, syt = 0;
   for ( let k = 0; k < n; ++k )
   {
      sd += ds[k];
      st += ts[k];
      sdd += ds[k]*ds[k];
      sdt += ds[k]*ts[k];
      stt += ts[k]*ts[k];
      sy += ys[k];
      syd += ys[k]*ds[k];
      syt += ys[k]*ts[k];
   }
   const det = s1*(sdd*stt - sdt*sdt) - sd*(sd*stt - sdt*st) + st*(sd*sdt - sdd*st);
   if ( !(Math.abs( det ) > 1e-12*Math.abs( s1*sdd*stt )) )
      return null;
   const a = (sy*(sdd*stt - sdt*sdt) - sd*(syd*stt - sdt*syt) + st*(syd*sdt - sdd*syt))/det;
   const b = (s1*(syd*stt - sdt*syt) - sy*(sd*stt - sdt*st) + st*(sd*syt - syd*st))/det;
   const c = (s1*(sdd*syt - syd*sdt) - sd*(sd*syt - syd*st) + sy*(sd*sdt - sdd*st))/det;
   const out = new Float64Array( n );
   for ( let k = 0; k < n; ++k )
      out[k] = ys[k] - a - b*ds[k] - c*ts[k];
   return out;
}

/*
 * The lines of a vane description as the strips read them: [ { a (radians),
 * p (D292: the line's distance from the disc's middle, radii) } ], empty
 * for none. A cell at (rho, phi) lies rho sin( phi - a ) - p from its line.
 */
function MLRReflVaneStripLines( vanes )
{
   if ( vanes === null || vanes === undefined || vanes.anglesDeg === undefined )
      return [];
   const p = MLRVaneOffsets( vanes );
   return Array.from( vanes.anglesDeg ).map( ( d, k ) => ( { a: d*Math.PI/180, p: p[k] } ) );
}

/*
 * The pieces of one shadow pattern on one reflection (design 7.30, D175):
 * the body's cells (rho from lo to hi) within MLR_REFL_VANE_WINDOW
 * half-widths w of a line of vanes (its angles and shift), split by line,
 * by arm and into MLR_REFL_VANE_BINS parts along the arm; per piece the leftover yv
 * and the shadows' light S, each less a plane of its own, the first fitted
 * to the second (N = sum S y, D = sum S^2) with one clip pass. cells: {
 * q, rho, phi }; valid( t ): the cell may be used; avoid: the real shadows'
 * vanes, whose strips a turned copy leaves out (null for none).
 * Returns { kept (pieces counted), arms, x (sum N / sum D: the share of S
 * left), jackknife, formal, armSigma, perArm: { arm: x } }.
 */
function MLRReflVanePieces( cells, S, yv, valid, vanes, w, lo, hi, avoid )
{
   const lines = MLRReflVaneStripLines( vanes );
   let sMax = 0;
   for ( let t = 0; t < cells.q.length; ++t )
      if ( cells.rho[t] >= lo && cells.rho[t] <= hi && S[cells.q[t]] > sMax )
         sMax = S[cells.q[t]];
   const av = (avoid !== null) ? MLRReflVaneStripLines( avoid ) : [];
   const groups = new Map();
   for ( let t = 0; t < cells.q.length; ++t )
   {
      const rho = cells.rho[t];
      if ( rho < lo || rho > hi || !valid( t ) )
         continue;
      // a turned copy keeps out of the real shadows' strips
      if ( av.some( l => Math.abs( rho*Math.sin( cells.phi[t] - l.a ) - l.p ) < MLR_REFL_VANE_BESIDE*w ) )
         continue;
      let best = -1;
      let bd = Infinity;
      for ( let k = 0; k < lines.length; ++k )
      {
         const d = Math.abs( rho*Math.sin( cells.phi[t] - lines[k].a ) - lines[k].p );
         if ( d < bd )
         {
            bd = d;
            best = k;
         }
      }
      if ( bd > MLR_REFL_VANE_WINDOW*w )
         continue;
      const d = rho*Math.sin( cells.phi[t] - lines[best].a ) - lines[best].p;
      const al = rho*Math.cos( cells.phi[t] - lines[best].a );
      const bin = Math.max( 0, Math.min( MLR_REFL_VANE_BINS - 1, Math.floor( MLR_REFL_VANE_BINS*(Math.abs( al ) - lo)/(hi - lo) ) ) );
      const arm = 2*best + ((al >= 0) ? 0 : 1);
      const id = arm*MLR_REFL_VANE_BINS + bin;
      if ( !groups.has( id ) )
         groups.set( id, { arm, q: [], d: [], t: [] } );
      const g = groups.get( id );
      g.q.push( cells.q[t] );
      g.d.push( d );
      g.t.push( al );
   }
   const Fit = ( sv, yy, ds, ts ) =>
   {
      const rs = MLRReflVanePlaneOut( sv, ds, ts );
      const ry = MLRReflVanePlaneOut( yy, ds, ts );
      if ( rs === null || ry === null )
         return null;
      let N = 0;
      let D = 0;
      for ( let k = 0; k < rs.length; ++k )
      {
         N += rs[k]*ry[k];
         D += rs[k]*rs[k];
      }
      const x = (D > 0) ? N/D : 0;
      const res = new Float64Array( rs.length );
      for ( let k = 0; k < rs.length; ++k )
         res[k] = ry[k] - x*rs[k];
      return { N, D, res };
   };
   const pieces = [];
   for ( const g of groups.values() )
   {
      const n = g.q.length;
      // the strip: where the shadows' light is at half the piece's own
      // largest or more (a reflection on a ramp is several times fainter on
      // its far side, and its shadows with it)
      let pMax = 0;
      for ( let k = 0; k < n; ++k )
         if ( S[g.q[k]] > pMax )
            pMax = S[g.q[k]];
      let strip = 0;
      let beside = 0;
      for ( let k = 0; k < n; ++k )
      {
         if ( S[g.q[k]] >= 0.5*pMax && pMax > 0.02*sMax )
            ++strip;
         if ( Math.abs( g.d[k] ) > MLR_REFL_VANE_BESIDE*w )
            ++beside;
      }
      if ( n < MLR_REFL_VANE_PIECE_CELLS || strip < MLR_REFL_VANE_STRIP_CELLS || beside < MLR_REFL_VANE_BESIDE_CELLS )
         continue;
      const sv = new Float64Array( n );
      const yy = new Float64Array( n );
      for ( let k = 0; k < n; ++k )
      {
         sv[k] = S[g.q[k]];
         yy[k] = yv[g.q[k]];
      }
      let fit = Fit( sv, yy, g.d, g.t );
      if ( fit === null )
         continue;
      let used = n;
      if ( MLR_REFL_VANE_CLIP > 0 && n > 8 )
      {
         // one pass: the cells far from the piece's fit (a star, a hot cell)
         const sorted = Array.from( fit.res, Math.abs ).sort( ( a, b ) => a - b );
         const mad = 1.4826*sorted[Math.floor( n/2 )];
         const keep = [];
         for ( let k = 0; k < n; ++k )
            if ( Math.abs( fit.res[k] ) <= MLR_REFL_VANE_CLIP*mad )
               keep.push( k );
         if ( keep.length < n && keep.length >= MLR_REFL_VANE_PIECE_CELLS )
         {
            const again = Fit( Float64Array.from( keep, k => sv[k] ), Float64Array.from( keep, k => yy[k] ),
                               keep.map( k => g.d[k] ), keep.map( k => g.t[k] ) );
            if ( again !== null )
            {
               fit = again;
               used = keep.length;
            }
         }
      }
      // the piece's own noise: the scatter about its fit
      let rss = 0;
      for ( let k = 0; k < fit.res.length; ++k )
         rss += fit.res[k]*fit.res[k];
      pieces.push( { arm: g.arm, N: fit.N, D: fit.D, s2: (used > 4) ? rss/(used - 4) : 0 } );
   }
   const dMax = pieces.reduce( ( m, p ) => Math.max( m, p.D ), 0 );
   const kept = pieces.filter( p => p.D >= MLR_REFL_VANE_PIECE_DEN*dMax && p.D > 0 );
   const arms = [];
   for ( const p of kept )
      if ( arms.indexOf( p.arm ) < 0 )
         arms.push( p.arm );
   const out = { kept: kept.length, arms: arms.length, x: NaN, jackknife: NaN, formal: NaN, armSigma: NaN, perArm: {} };
   if ( kept.length === 0 )
      return out;
   const sN = kept.reduce( ( s, p ) => s + p.N, 0 );
   const sD = kept.reduce( ( s, p ) => s + p.D, 0 );
   out.x = sN/sD;
   // D176: the error from each piece's own scatter (cells taken as
   // independent), ...
   out.formal = Math.sqrt( kept.reduce( ( s, p ) => s + p.D*p.s2, 0 ) )/sD;
   // ... the delete-one-piece jackknife, ...
   if ( kept.length >= 2 )
   {
      const xs = kept.map( p => (sN - p.N)/(sD - p.D) );
      const m = xs.reduce( ( s, v ) => s + v, 0 )/xs.length;
      out.jackknife = Math.sqrt( (xs.length - 1)/xs.length*xs.reduce( ( s, v ) => s + (v - m)*(v - m), 0 ) );
   }
   // ... and the arms: each arm's own value, and the standard error of
   // their weighted mean from their spread
   let sw = 0;
   let swx2 = 0;
   for ( const a of arms )
   {
      const ps = kept.filter( p => p.arm === a );
      const dA = ps.reduce( ( s, p ) => s + p.D, 0 );
      out.perArm[a] = ps.reduce( ( s, p ) => s + p.N, 0 )/dA;
      sw += dA;
      swx2 += dA*(out.perArm[a] - out.x)*(out.perArm[a] - out.x);
   }
   if ( arms.length >= 2 )
      out.armSigma = Math.sqrt( swx2/sw/(arms.length - 1) );
   return out;
}

/*
 * The vane shadows of a reflection's model, when they can be measured: its
 * geometry's vanes in model mode with a width and angles, else null (D293:
 * null for a profile's vanes that the image does not show; D299: and for
 * stacked donuts, whose shadows lie at several places).
 */
function MLRReflVanesOf( rr )
{
   const v = (rr.kind === "disc" && rr.geometry !== undefined) ? rr.geometry.vanes : null;
   if ( v === null || v === undefined || v.mode === "mask" || !(v.width > 0) || v.anglesDeg === undefined || v.anglesDeg.length === 0 ||
        v.assumed === true || rr.stacked === true )
      return null;
   return v;
}

/*
 * The vane measure of one lattice disc (design 7.30, D175, D176): rr the
 * reflection as the analysis drew it (its row and lit cells), rr2 the same
 * reflection as the other suggestions leave it (D178; rr when there are
 * none), y2 the leftover with them set, usable the analysis's cells. Its
 * shadows' light S = M(0) - M(1) at the place its edges support, the
 * leftover with its value at 1 fitted to S in pieces (MLRReflVanePieces()),
 * the six turned copies on the leftover with the measured value set.
 * Returns { state ("measured", "clipped", "few pieces"), value (1 - x: what
 * its own strips ask for, 1 being the common depth as drawn), sigma (the
 * largest of the jackknife, the pieces' scatter and the arms' spread),
 * jackknife, formal, armSigma, pieces, arms, perArm, nulls (the turned
 * copies' x), nullRms, own (the larger of sigma and nullRms), zone (the
 * strips' sums for the veto: sse0, sSS, sSy, cells), current (the value as
 * drawn), depth (the shadows' depth as drawn) }.
 */
function MLRReflVaneMeasure( tile, rr, rr2, y2, usable )
{
   const v = MLRReflVanesOf( rr2 );
   const rec = { state: "measured", value: NaN, sigma: NaN, jackknife: NaN, formal: NaN, armSigma: NaN, pieces: 0, arms: 0, perArm: {},
                 nulls: [], nullRms: NaN, own: NaN, zone: null, current: (rr2.vane !== undefined) ? rr2.vane : 1,
                 depth: (v !== null) ? v.depth : NaN };
   if ( !(rr.cellsLit >= MLR_REFL_MIN_CELLS) )
   {
      rec.state = "clipped";
      return rec;
   }
   const f = tile.scale;
   const W = tile.width;
   const n = W*tile.height;
   // the place its edges support (the analysis's position, when it settled)
   const P = rr.row.measure.position;
   const conv = P !== undefined && P !== null && P.converged === true;
   const mv = Object.assign( {}, rr2, { dx: rr.dx + (conv ? P.dx : 0), dy: rr.dy + (conv ? P.dy : 0), coords: undefined } );
   const Md = MLRReflModel( tile, rr2, [ 0, 0 ], 1, false ).values;
   const M1 = MLRReflModel( tile, Object.assign( {}, mv, { vane: 1 } ), [ 0, 0 ], 1, false ).values;
   const m0 = MLRReflModel( tile, Object.assign( {}, mv, { vane: 0 } ), [ 0, 0 ], 1, false );
   const M0 = m0.values;
   const cells = MLRReflCells( tile, mv, m0, 0 );
   // the shadows' light, and the leftover with this reflection's value at 1
   const S = new Float64Array( n );
   const y1 = new Float64Array( n );
   for ( let t = 0; t < cells.q.length; ++t )
   {
      const q = cells.q[t];
      S[q] = M0[q] - M1[q];
      y1[q] = y2[q] + Md[q] - M1[q];
   }
   // the star's spike strips (as the fine structure leaves them out) and the
   // same strips along the pattern's two axes (a saturated star's streak)
   const star = rr.copies[0].star;
   const angles = Array.from( v.anglesDeg );
   const dirs = angles.map( d => [ Math.cos( d*Math.PI/180 ), Math.sin( d*Math.PI/180 ) ] );
   for ( const [ m, k ] of [ [ 1, 0 ], [ 0, 1 ] ] )
   {
      const u = MLROrderDirection( m, k, 1, 0, 0, rr.geometry.phi );
      const len = Math.hypot( u.a, u.b );
      dirs.push( [ u.a/len, u.b/len ] );
   }
   const half = MLR_INTERIOR_SPIKE_HALF_PX + f/2;
   const valid = new Uint8Array( cells.q.length );
   for ( let t = 0; t < cells.q.length; ++t )
   {
      const q = cells.q[t];
      if ( !usable[q] )
         continue;
      const xx = (q % W + 0.5)*f;
      const yy = (Math.floor( q/W ) + 0.5)*f;
      valid[t] = dirs.some( u => Math.abs( (xx - star.x)*u[1] - (yy - star.y)*u[0] ) < half ) ? 0 : 1;
   }
   const Valid = t => valid[t] === 1;
   const eps = rr.eps;
   const ze = Math.min( Math.max( 0.05, 2*rr.edgeWidth/rr.R ), MLR_REFL_EDGE_ZONE_MAX*(1 - eps) );
   const lo = eps + ze;
   const hi = 1 - ze;
   const w = v.width;
   const fit = MLRReflVanePieces( cells, S, y1, Valid, v, w, lo, hi, null );
   rec.pieces = fit.kept;
   rec.arms = fit.arms;
   for ( const k of Object.keys( fit.perArm ) )
      rec.perArm[k] = 1 - fit.perArm[k];
   if ( !(fit.kept >= MLR_REFL_VANE_MIN_PIECES) || fit.arms < MLR_REFL_VANE_MIN_ARMS || !(fit.jackknife === fit.jackknife) )
   {
      rec.state = "few pieces";
      return rec;
   }
   rec.value = 1 - fit.x;
   rec.jackknife = fit.jackknife;
   rec.formal = fit.formal;
   rec.armSigma = fit.armSigma;
   rec.sigma = Math.max( fit.jackknife, fit.formal, (fit.armSigma === fit.armSigma) ? fit.armSigma : 0 );
   // the null: the shadows turned, on the leftover with the measured value
   // set (what narrow structure in this reflection reads at their scale)
   const yb = new Float64Array( n );
   for ( let t = 0; t < cells.q.length; ++t )
   {
      const q = cells.q[t];
      yb[q] = y1[q] - fit.x*S[q];
   }
   const St = new Float64Array( n );
   for ( const turn of MLR_REFL_VANE_TURNS )
   {
      const turned = Object.assign( {}, v, { anglesDeg: angles.map( a => a + turn ) } );
      const g = Object.assign( {}, mv.geometry, { vanes: turned, vaneLines: null } );
      const mt = MLRReflModel( tile, Object.assign( {}, mv, { geometry: g, vane: 1 } ), [ 0, 0 ], 1, false ).values;
      for ( let t = 0; t < cells.q.length; ++t )
         St[cells.q[t]] = M0[cells.q[t]] - mt[cells.q[t]];
      const nf = MLRReflVanePieces( cells, St, yb, Valid, turned, w, lo, hi, v );
      if ( nf.kept >= MLR_REFL_VANE_NULL_PIECES )
         rec.nulls.push( nf.x );
   }
   rec.nullRms = (rec.nulls.length > 0) ? Math.sqrt( rec.nulls.reduce( ( s, x ) => s + x*x, 0 )/rec.nulls.length ) : NaN;
   rec.own = Math.max( rec.sigma, (rec.nullRms === rec.nullRms) ? rec.nullRms : 0 );
   // the strips, for the veto: within MLR_REFL_VANE_STRIPS half-widths of a
   // line, in the body, the leftover as drawn now
   const strips = MLRReflVaneStripLines( v );
   const zone = { sse0: 0, sSS: 0, sSy: 0, cells: 0 };
   for ( let t = 0; t < cells.q.length; ++t )
   {
      const rho = cells.rho[t];
      if ( rho < lo || rho > hi || !Valid( t ) )
         continue;
      if ( !strips.some( l => Math.abs( rho*Math.sin( cells.phi[t] - l.a ) - l.p ) < MLR_REFL_VANE_STRIPS*w ) )
         continue;
      const q = cells.q[t];
      const r = y1[q] - (1 - rec.current)*S[q];
      zone.sse0 += r*r;
      zone.sSS += S[q]*S[q];
      zone.sSy += S[q]*r;
      ++zone.cells;
   }
   rec.zone = zone;
   return rec;
}

/*
 * The strips' sum of squares with the value moved from the one drawn to
 * value, over the one now (the change takes (current - value) S out).
 */
function MLRReflVaneStrips( rec, value )
{
   const k = rec.current - value;
   const z = rec.zone;
   return (z !== null && z.sse0 > 0) ? (z.sse0 - 2*k*z.sSy + k*k*z.sSS)/z.sse0 : Infinity;
}

/*
 * The rule of the vane amount (design 7.30, D177, D180) on the measures of
 * the reflections of one lattice (records of MLRReflVaneMeasure()). Sets on
 * each rec.rule = { own, judged, floor (the rule's: the largest of the own
 * floor, the other judged reflections' nulls and their scatter), classNull,
 * scatter, departure (value - 1), strips (the strips' ratio at the value),
 * suggested (a value or null), why ("suggested", "clipped", "few pieces",
 * "uncertain", "together", "within", "step", "range", "strips") }. Returns
 * the common value { judged, value, error, differs, firm, strips } (value
 * NaN with fewer than MLR_REFL_VANE_COMMON judged).
 */
function MLRReflVaneRule( recs )
{
   const Median = a =>
   {
      const s = a.slice().sort( ( p, q ) => p - q );
      const k = s.length;
      return (k === 0) ? NaN : ((k % 2 === 1) ? s[(k - 1)/2] : 0.5*(s[k/2 - 1] + s[k/2]));
   };
   const Scatter = a =>
   {
      const m = Median( a );
      return 1.4826*Median( a.map( x => Math.abs( x - m ) ) );
   };
   for ( const r of recs )
      r.rule = { own: r.own, judged: r.state === "measured" && r.own <= MLR_REFL_VANE_JUDGED, floor: NaN, classNull: NaN, scatter: NaN,
                 departure: (r.state === "measured") ? r.value - 1 : NaN, strips: NaN, suggested: null,
                 why: (r.state === "measured") ? "" : r.state };
   const judged = recs.filter( r => r.rule.judged );
   // D180: the common value, the median of the judged reflections
   const common = { judged: judged.length, value: NaN, error: NaN, differs: false, firm: false, strips: NaN };
   if ( judged.length >= MLR_REFL_VANE_COMMON )
   {
      common.value = Median( judged.map( r => r.value ) );
      const rms = Math.sqrt( judged.reduce( ( s, r ) => s + r.own*r.own, 0 )/judged.length );
      common.error = MLR_REFL_VANE_COMMON_ERROR*Math.max( rms, Scatter( judged.map( r => r.value ) ) )/Math.sqrt( judged.length );
      // the strips together, with every judged reflection's shadows at the
      // common value (a factor on the value drawn)
      let sse0 = 0;
      let sse1 = 0;
      for ( const r of judged )
      {
         const k = r.current*(1 - common.value);
         sse0 += r.zone.sse0;
         sse1 += r.zone.sse0 - 2*k*r.zone.sSy + k*k*r.zone.sSS;
      }
      common.strips = (sse0 > 0) ? sse1/sse0 : Infinity;
      const d = Math.abs( common.value - 1 );
      common.differs = d >= MLR_REFL_MIN_VANE && d >= MLR_REFL_SIGMA*common.error;
      common.firm = common.differs && common.strips <= 1 - MLR_REFL_VETO;
   }
   for ( const r of recs )
   {
      const rule = r.rule;
      if ( r.state !== "measured" )
         continue;
      if ( !rule.judged )
      {
         rule.why = "uncertain";
         continue;
      }
      const others = judged.filter( q => q !== r );
      const nulls = [];
      for ( const q of others )
         for ( const x of q.nulls )
            nulls.push( x );
      rule.classNull = (nulls.length > 0) ? Math.sqrt( nulls.reduce( ( s, x ) => s + x*x, 0 )/nulls.length ) : 0;
      rule.scatter = (others.length >= 2) ? Scatter( others.map( q => q.value ) ) : 0;
      rule.floor = Math.max( rule.own, rule.classNull, rule.scatter );
      // the depth of the whole pattern is the pattern's control
      if ( common.differs )
      {
         rule.why = "together";
         continue;
      }
      const d = rule.departure;
      if ( !(Math.abs( d ) >= MLR_REFL_SIGMA*rule.floor) )
      {
         rule.why = "within";
         continue;
      }
      // within the control's range, and never past a black shadow
      const cap = Math.min( MLR_REFL_VANE_MAX, (r.depth > 0) ? Math.floor( 100/r.depth )/100 : MLR_REFL_VANE_MAX );
      let value = 1 + d;
      if ( value < -MLR_REFL_SIGMA*rule.floor || value > cap + MLR_REFL_SIGMA*rule.floor )
      {
         rule.why = "range";
         continue;
      }
      value = Math.round( Math.min( cap, Math.max( 0, value ) )*100 )/100;
      if ( !(Math.abs( value - r.current ) >= MLR_REFL_MIN_VANE) )
      {
         rule.why = "step";
         continue;
      }
      // the strips confirm it: their sum of squares falls by 5 %
      rule.strips = MLRReflVaneStrips( r, value );
      if ( !(rule.strips <= 1 - MLR_REFL_VETO) )
      {
         rule.why = "strips";
         continue;
      }
      rule.suggested = value;
      rule.why = "suggested";
   }
   return common;
}

/*
 * The vane self-check (design 7.30, D178; D63's check on the vane group):
 * the reflection rr2 (as the other suggestions leave it, on its leftover y2)
 * drawn with its vane value at value; its body, edge and vane scores
 * against those now. Returns { before, after: { body, edge, vane }, kept
 * (no score more than MLR_REFL_CHECK_RISE points higher) }.
 */
function MLRReflVaneCheck( tile, rr, rr2, y2, usable, floor, value )
{
   const n = tile.width*tile.height;
   const Scores = ( item, yv ) =>
   {
      const m = MLRReflModel( tile, item, [ 0, 0 ], 1, false );
      const cells = MLRReflCells( tile, item, m, 0 );
      const zones = MLRReflZoneScores( item, cells, yv, usable, floor, rr.meanM );
      zones.vane = MLRReflVaneZoneScore( item, cells, yv, usable, floor, rr.meanM );
      return { zones, values: m.values };
   };
   const was = Scores( rr2, y2 );
   const set = Object.assign( {}, rr2, { vane: value } );
   const m2 = MLRReflModel( tile, set, [ 0, 0 ], 1, false ).values;
   const y3 = Float64Array.from( y2 );
   for ( let q = 0; q < n; ++q )
   {
      const d = m2[q] - was.values[q];
      if ( d !== 0 )
         y3[q] -= d;
   }
   const now = Scores( set, y3 );
   const Rise = k => (was.zones[k] === was.zones[k] && now.zones[k] === now.zones[k]) ? now.zones[k] - was.zones[k] : 0;
   return { before: was.zones, after: now.zones,
            kept: Rise( "body" ) <= MLR_REFL_CHECK_RISE && Rise( "edge" ) <= MLR_REFL_CHECK_RISE && Rise( "vane" ) <= MLR_REFL_CHECK_RISE };
}

/*
 * A reflection's vane score (rms, % of meanM, the noise floor taken out) on
 * the cells within 3 half-widths of a vane line, as the analysis's row
 * scores it.
 */
function MLRReflVaneZoneScore( rr, cells, yv, usable, floor, meanM )
{
   const vanes = (rr.kind === "disc") ? MLRReflVaneStripLines( rr.geometry.vanes ) : [];
   const vaneHalf = (rr.kind === "disc" && rr.geometry.vanes) ? (rr.geometry.vanes.width || 0.025) : 0;
   let s = 0;
   let k = 0;
   for ( let t = 0; t < cells.q.length; ++t )
   {
      const q = cells.q[t];
      if ( !usable[q] || !(cells.M[t] > 0) )
         continue;
      const p = cells.rho[t];
      if ( !vanes.some( v => Math.abs( Math.sin( cells.phi[t] - v.a )*p - v.p ) < 3*vaneHalf ) )
         continue;
      s += yv[q]*yv[q];
      ++k;
   }
   return (k >= 4 && meanM > 0) ? 100*Math.sqrt( Math.max( 0, s/k - floor*floor ) )/meanM : NaN;
}

/*
 * What the info box says of a reflection's vane measure (design 7.30, D179):
 * vm a row's vaneMeasured, entry its adjust entry now (MLRAdjustReflection(),
 * or null). "" when there is nothing to say (no measure).
 */
function MLRReflVaneSentence( vm, entry )
{
   if ( vm === null || vm === undefined )
      return "";
   const F = x => x.toFixed( 2 );
   switch ( vm.why )
   {
   case "suggested":
      {
         const value = (entry !== null && entry !== undefined) ? entry.vane : 1;
         const hand = entry !== null && entry !== undefined && (entry.by.vane || "hand") === "hand" && value !== vm.suggested;
         return "Analyse measured its vane shadows at " + F( vm.value ) + " ± " + F( vm.error ) + " times the pattern's" +
                (hand ? "; your value (" + F( value ) + ") is kept. Suggested takes " + F( vm.suggested ) + "." :
                        " and set " + F( vm.suggested ) + ".");
      }
   case "within":
      return "Its vane shadows measure " + F( vm.value ) + " ± " + F( vm.error ) + " times the pattern's: no clear difference.";
   case "step":
      return "Its vane shadows measure " + F( vm.value ) + " ± " + F( vm.error ) + " times the pattern's, close to its value " +
             "now (" + F( vm.current ) + "): nothing is suggested.";
   case "uncertain":
      return "Its vane shadows could not be measured well here (" + F( vm.value ) + " ± " + F( vm.error ) + "): nothing is suggested.";
   case "together":
      return "Its vane shadows measure " + F( vm.value ) + " ± " + F( vm.error ) + " times the pattern's, and so do the others': " +
             "see Analyse's summary.";
   case "strips":
   case "check":
      return "Its vane shadows measure " + F( vm.value ) + " ± " + F( vm.error ) + " times the pattern's, but that value would " +
             "not leave its strips cleaner: nothing is suggested. Check its amount, and Vane width under Vanes.";
   case "range":
      return "Its vane shadows measure " + F( vm.value ) + " ± " + F( vm.error ) + " times the pattern's, outside what Vane " +
             "shadows can set here: nothing is suggested. Check its amount, and Vane width under Vanes.";
   case "few pieces":
      return "Its vane shadows could not be measured: too little of them can be used here.";
   default:
      return "";
   }
}

/*
 * The summary's sentence of a lattice whose judged reflections together ask
 * for another depth (design 7.30, D180): firm or hedged; strength is
 * Vane shadows under Vanes now. "" when the common value does not differ.
 */
function MLRReflVaneCommonSentence( common, strength )
{
   if ( common === null || common === undefined || !common.differs )
      return "";
   const to = Math.min( MLR_ADJUST_RANGES.vaneStrength[1], Math.max( MLR_ADJUST_RANGES.vaneStrength[0], strength*common.value ) );
   return common.firm ?
      "Together the reflections ask for " + common.value.toFixed( 2 ) + " times the vane shadows as drawn. Set Vane shadows under " +
      "Vanes to " + to.toFixed( 2 ) + " (now " + strength.toFixed( 2 ) + ") and Analyse again; no reflection was given a vane amount." :
      "Together the reflections seem to ask for " + common.value.toFixed( 2 ) + " times the vane shadows as drawn, but their strips " +
      "do not show it clearly. Try Vane shadows under Vanes at " + to.toFixed( 2 ) + " (now " + strength.toFixed( 2 ) + "), or " +
      "check the reflections' amounts, and Analyse again; no reflection was given a vane amount.";
}

/*
 * The reflections as Analyse leaves them (design 7.30, D178; M11o, D200):
 * the suggestions of the analysis so far set (the groups set by hand as
 * they are), each reflection whose entry they change drawn again (its
 * twin), and the leftover with them, the background kept. ctx: { tile,
 * maps, result, a, ref, items, y, buf, analysis }. Returns { applied
 * (MLRApplySuggestions()), twins (Map item -> its twin), y2 }.
 */
function MLRReflAsLeft( ctx )
{
   const tile = ctx.tile;
   const a = ctx.a;
   const items = ctx.items;
   const n = tile.width*tile.height;
   const applied = MLRApplySuggestions( a, ctx.analysis );
   const twins = new Map();
   let y2 = ctx.y;
   if ( applied.set > 0 )
   {
      const plan2 = MLRRemovalPlan( ctx.result.lattices, ctx.maps.fullWidth, ctx.maps.fullHeight, ctx.maps.mean.length,
                                    { sources: ctx.result.sources, adjust: applied.adjust } );
      const items2 = MLRReflItems( plan2, ctx.result, applied.adjust, ctx.ref );
      y2 = Float64Array.from( ctx.y );
      for ( const rr of items )
      {
         if ( JSON.stringify( MLRAdjustReflection( a, rr.sourceId, rr.key ) ) ===
              JSON.stringify( MLRAdjustReflection( applied.adjust, rr.sourceId, rr.key ) ) )
            continue;
         const rr2 = items2.find( q => q.sourceId === rr.sourceId && q.key === rr.key );
         if ( rr2 === undefined )
            continue;
         rr2.buf = ctx.buf;
         twins.set( rr, rr2 );
         const m0 = MLRReflModel( tile, rr, [ 0, 0 ], 1, false ).values;
         const m1 = MLRReflModel( tile, rr2, [ 0, 0 ], 1, false ).values;
         for ( let q = 0; q < n; ++q )
         {
            const d = m1[q] - m0[q];
            if ( d !== 0 )
               y2[q] -= d;
         }
      }
   }
   return { applied, twins, y2 };
}

/*
 * The vane amounts of an analysis (design 7.30, "Analyse and the vane
 * amount"; D175 to D181), run by MLRAnalyseReflections() once every other
 * suggestion is final. ctx: { tile, maps, result, a, ref, items, y,
 * usable, floor, buf, selfCheck, debug, analysis, Verdict, State, left
 * (M11o, D200: MLRReflAsLeft() when the edge step made it; absent or null:
 * made here) }. Every lattice disc whose vane shadows are drawn is measured
 * on the reflection as the other suggestions leave it (D178), the rule is
 * applied per lattice, and each row gets its vaneMeasured, its vane
 * suggestion and mark and the self-check's vane record; the summary gets
 * its lines and the analysis its vane record. Writes nothing when no disc
 * has vane shadows drawn.
 */
function MLRReflVaneAnalysis( ctx )
{
   const tile = ctx.tile;
   const a = ctx.a;
   const items = ctx.items;
   const analysis = ctx.analysis;
   const vaned = items.filter( rr => rr.kind === "disc" && MLRReflVanesOf( rr ) !== null &&
                                     MLRAdjustVanesDrawn( ctx.result, a, rr.sourceId, rr.key ) );
   if ( vaned.length === 0 )
      return;
   // D178: the reflections as Analyse leaves them, with the other suggestions
   // set (the groups set by hand as they are), and the leftover with them
   const left = (ctx.left !== undefined && ctx.left !== null) ? ctx.left : MLRReflAsLeft( ctx );
   const twins = left.twins;
   const y2 = left.y2;
   const Twin = rr => twins.has( rr ) ? twins.get( rr ) : rr;
   // D175, D176: the measure
   const recs = new Map();
   for ( const rr of vaned )
   {
      MLRHeartbeat( "analyse" );
      recs.set( rr, MLRReflVaneMeasure( tile, rr, Twin( rr ), y2, ctx.usable ) );
   }
   // D177, D180: the rule, per lattice
   const lattices = [];
   for ( const rr of vaned )
      if ( lattices.indexOf( rr.lattice ) < 0 )
         lattices.push( rr.lattice );
   const record = { discs: vaned.length, measured: 0, suggested: 0, lattices: [] };
   const held = [];
   for ( const L of lattices )
   {
      const members = vaned.filter( rr => rr.lattice === L );
      const common = MLRReflVaneRule( members.map( rr => recs.get( rr ) ) );
      record.lattices.push( { id: (L.id !== undefined) ? L.id : null, discs: members.length, judged: common.judged,
                              common: common.value, error: common.error, differs: common.differs, firm: common.firm,
                              strips: common.strips } );
      if ( common.differs )
         held.push( common );
      for ( const rr of members )
      {
         const rec = recs.get( rr );
         const rule = rec.rule;
         const row = rr.row;
         // (tests: options.debug.vaneValue( key, value ) replaces the value
         // the self-check is given)
         if ( rule.suggested !== null && ctx.debug !== null && typeof ctx.debug.vaneValue === "function" )
            rule.suggested = ctx.debug.vaneValue( rr.key, rule.suggested );
         // D178: the self-check, with the vane, body and edge scores
         if ( rule.suggested !== null && ctx.selfCheck )
         {
            const check = MLRReflVaneCheck( tile, rr, Twin( rr ), y2, ctx.usable, ctx.floor, rule.suggested );
            if ( row.measure.check === undefined )
               row.measure.check = { before: { body: check.before.body, edge: check.before.edge },
                                     after: { body: check.after.body, edge: check.after.edge }, kept: [] };
            row.measure.check.vane = { before: check.before, after: check.after, kept: check.kept };
            if ( check.kept )
               row.measure.check.kept.push( "vane" );
            else
            {
               rule.suggested = null;
               rule.why = "check";
            }
         }
         if ( rec.state === "clipped" )
            continue;
         if ( rec.state === "measured" )
            ++record.measured;
         row.vaneMeasured = { value: (rec.state === "measured") ? rec.value : NaN,
                              error: rule.judged ? rule.floor : rec.own, why: rule.why, suggested: rule.suggested,
                              current: rec.current, pieces: rec.pieces, arms: rec.arms, sigma: rec.sigma, nullRms: rec.nullRms,
                              judged: rule.judged };
         if ( rule.suggested === null )
            continue;
         ++record.suggested;
         row.suggestion = Object.assign( (row.suggestion !== null) ? row.suggestion : {}, { vane: rule.suggested } );
         row.marks.vane = "vane strips";
         const st = ctx.State( rr );
         st.sug.vane = rule.suggested;
         ctx.Verdict( rr, st );
      }
   }
   // D179, D180: the summary
   for ( const common of held )
      analysis.summary.push( MLRReflVaneCommonSentence( common, a.vaneStrength ) );
   analysis.summary.push( "Vane shadows: measured on " + record.measured + " of " + record.discs + " reflections, " +
                          ((record.suggested > 0) ? record.suggested + " suggested." : "none suggested.") );
   analysis.vane = record;
}

// ----------------------------------------------------------------------------
// M11o (design 7.32, "Analyse and the edge values"; D194 to D204): each
// reflection's four edge values measured at its two edges, the rule, and
// the check as drawn
// ----------------------------------------------------------------------------

#define MLR_REFL_EDGES_SECTORS      16      // sectors of the azimuth
#define MLR_REFL_EDGES_ZONE         0.12    // disc radii each side of an edge (at most half the annulus)
#define MLR_REFL_EDGES_OUTER_MAX    1.3     // the outer zone's far side (disc radii)
#define MLR_REFL_EDGES_HOLE_MIN     0.05    // no hole zone under this hole
#define MLR_REFL_EDGES_RING_PX      2       // rings of max( 2 px, half a grid cell )
#define MLR_REFL_EDGES_BIN_CELLS    3       // a bin's usable cells
#define MLR_REFL_EDGES_SECTOR_RINGS 0.7     // a sector needs 70 % of its zone's rings (and 3)
#define MLR_REFL_EDGES_MIN_SECTORS  6       // a zone needs 6 of the 16 sectors ...
#define MLR_REFL_EDGES_HOLE_SECTORS 12      // ... and Hole moved 12 of the hole zone's (a first harmonic)
#define MLR_REFL_EDGES_CLIP         4       // the screen: a bin farther than 4 robust sigma ...
#define MLR_REFL_EDGES_CLIP_MIN     1.5     // ... and 1.5 times the reflection's brightness from both medians
#define MLR_REFL_EDGES_PROMISE      2       // a second round when a value reaches 2 of its errors
#define MLR_REFL_EDGES_PAIR_SIGMA   4       // a pair (Hole moved, the place): 4 floors on its length
#define MLR_REFL_EDGES_LINE_WIDTHS  2       // the lines: the rings within 2 edge widths of an edge ...
#define MLR_REFL_EDGES_LINE_PX      4       // ... in groups of about 4 px
#define MLR_REFL_EDGES_LINE_GAIN    0.15    // their power must fall by 15 % ...
#define MLR_REFL_EDGES_LINE_RISE    1       // ... and no line rise by more than 1 point
#define MLR_REFL_MIN_RIM            0.10    // the least values (question 97)
#define MLR_REFL_MIN_EDGE           0.003
#define MLR_REFL_MIN_SOFT           0.010
#define MLR_REFL_MIN_HOLE           1.0
#define MLR_REFL_EDGE_MOST          0.05    // D309: Outer edge is suggested this far (by hand it reaches farther)

// M11p (design 7.33, "The finer measurement"; D205 to D212; all provisional)
#define MLR_REFL_FINE_PAD           0.32    // D206: the box, the reflection's centres +/- ((1 + 0.32) R ...
#define MLR_REFL_FINE_PAD_PX        4       // ... + 4 px), cut by the frame
#define MLR_REFL_FINE_MIN_BOX       16      // a box narrower or lower than 16 px is not measured
#define MLR_REFL_FINE_BIN_PX        30      // a bin's usable pixels (the grid's: 3 cells)
#define MLR_REFL_FINE_AMOUNT_SIGMA  4       // D208: above the contrast limit the amount needs 4 floors ...
#define MLR_REFL_FINE_PLACE_SIGMA   5       // ... and the place 5 on its length
#define MLR_REFL_FINE_AUTO_S        60      // D210: "auto" runs it when the estimate is at most 60 s (D20's limit) ...
#define MLR_REFL_FINE_S_PER_MPX     0.9     // ... at 0.9 s per megapixel of boxes (Node; the caller hands over its own)
#define MLR_REFL_FINE_STRIP_PX      1048576 // the leftover and the coordinates in strips of about 1 Mpx
#define MLR_REFL_FINE_DIFFER        2       // D211: the two edges' amounts differ by 2 errors: "try Slope"

// the fitted numbers: Rim, Outer edge (radii), the square of Soft edge
// (radii squared: the edge widths add in quadrature, so the model is close
// to linear in it), Hole moved x and y (px), and three that this step never
// suggests alone: the reflection's own amount and its place x and y (px)
var MLR_REFL_EDGES_NAMES = [ "rim", "edge", "soft2", "holeX", "holeY", "amount", "placeX", "placeY" ];
// the renders' steps (soft 0.03, as its square)
var MLR_REFL_EDGES_STEPS = [ 0.3, 0.01, 0.0009, 4, 4, 0, 2, 2 ];
// the null: the data this far (disc radii) outside the outer edge and inside the hole's
var MLR_REFL_EDGES_NULL_SHIFTS = [ 0.10, 0.12, 0.14, 0.16, 0.18 ];

/*
 * The edge values of a vector x (over MLR_REFL_EDGES_NAMES) by name: { rim,
 * edge, soft, hx, hy, mx, my }.
 */
function MLRReflEdgeNamed( x )
{
   return { rim: x[0], edge: x[1], soft: Math.sqrt( Math.max( 0, x[2] ) ), hx: x[3], hy: x[4], mx: x[6], my: x[7] };
}

/*
 * D309 (design 7.45): the edges terms of a disc (or null) without what
 * Analyse measures: Hole size alone, which is set by hand only; null when
 * it is 0.
 */
function MLRReflEdgesByHand( t )
{
   return (t !== null && t !== undefined && t.hs !== undefined && t.hs !== 0) ?
          { edges: true, rim: 0, edge: 0, soft: 0, hx: 0, hy: 0, hs: t.hs } : null;
}

/*
 * The reflection rz (as drawn with no edge value of its own) drawn with the
 * values v ({ rim, edge, soft, hx, hy, mx, my }): a new item. A lattice
 * disc's values are its edges terms (MLRReflectionEdgeOptions()); a
 * ghost's go into its geometry (MLRAdjustGhostEdges()). Moved, a disc gets
 * pupil coordinates of its own and a ghost its centre.
 */
function MLRReflEdgeItem( rz, v )
{
   // D309: Hole size is set by hand only: drawn as it is, under what is measured
   const hs = (rz.kind === "disc" && rz.edges !== null && rz.edges !== undefined && rz.edges.hs !== undefined) ? rz.edges.hs : 0;
   const any = v.rim !== 0 || v.edge !== 0 || v.soft !== 0 || v.hx !== 0 || v.hy !== 0 || hs !== 0;
   const moved = v.mx !== 0 || v.my !== 0;
   if ( rz.kind === "disc" )
   {
      const o = { edges: any ? { edges: true, rim: v.rim, edge: v.edge, soft: v.soft, hx: v.hx, hy: v.hy, hs } : null };
      if ( moved )
         Object.assign( o, { dx: rz.dx + v.mx, dy: rz.dy + v.my, coords: undefined } );
      return Object.assign( {}, rz, o );
   }
   const g = Object.assign( {}, rz.geometry, { cx: rz.geometry.cx + v.mx, cy: rz.geometry.cy + v.my } );
   if ( any && g.R > 0 )
      MLRAdjustGhostEdges( g, v );
   return Object.assign( {}, rz, { geometry: g, centres: [ { x: g.cx, y: g.cy } ] } );
}

/*
 * The frame of one reflection's edge measure (D195): its cells (the pupil's
 * own coordinates, MLRReflCells(), so a fitted alignment and the distortion
 * are in them) in bins of 16 sectors by rings of max( 2 px, half a cell )
 * within 0.12 R of the outer edge and of the hole's edge (at most half the
 * annulus; no hole zone under a hole of 0.05), each zone 0.18 R longer on
 * its far side for the null. rz: the reflection with no edge value of its
 * own. Returns { R, eps, Z, dr, drPx, S, zones: [ { name, edge, lo, hi,
 * dir, nr, base } ], nb, start, flat (bin k's cells are flat[start[k]] to
 * flat[start[k + 1] - 1]), bad (the screen's), m0 (rz's model), height (its
 * median over 0.80 to 0.90 R), lineReach (radii), scratch, binMin (the
 * cells a bin needs: 3; M11p's frame on the full image, MLRReflFineFrame(),
 * 30 pixels) }.
 */
function MLRReflEdgeFrame( tile, usable, rz )
{
   const f = tile.scale;
   const L = MLRReflEdgeZones( rz, f );
   const R = L.R;
   const eps = L.eps;
   const Z = L.Z;
   const drPx = L.drPx;
   const dr = L.dr;
   const S = L.S;
   const zones = L.zones;
   const nb = L.nb;
   const m0 = MLRReflModel( tile, rz, [ 0, 0 ], 1, false );
   const cells = MLRReflCells( tile, rz, m0, 0.3 );
   const nt = cells.q.length;
   const bin = new Int32Array( nt ).fill( -1 );
   const count = new Int32Array( nb );
   const body = [];
   for ( let t = 0; t < nt; ++t )
   {
      const rho = cells.rho[t];
      if ( rho > 0.8 && rho < 0.9 )
         body.push( m0.values[cells.q[t]] );
      if ( !usable[cells.q[t]] )
         continue;
      for ( const z of zones )
         if ( rho >= z.lo && rho < z.hi )
         {
            let th = cells.phi[t];
            if ( th < 0 )
               th += 2*Math.PI;
            const s = Math.min( S - 1, Math.floor( th/(2*Math.PI)*S ) );
            const r = Math.min( z.nr - 1, Math.floor( (rho - z.lo)/dr ) );
            bin[t] = z.base + s*z.nr + r;
         }
      if ( bin[t] >= 0 )
         ++count[bin[t]];
   }
   const start = new Int32Array( nb + 1 );
   let most = 0;
   for ( let k = 0; k < nb; ++k )
   {
      start[k + 1] = start[k] + count[k];
      most = Math.max( most, count[k] );
   }
   const flat = new Int32Array( start[nb] );
   const fill = Int32Array.from( start.subarray( 0, nb ) );
   for ( let t = 0; t < nt; ++t )
      if ( bin[t] >= 0 )
         flat[fill[bin[t]]++] = cells.q[t];
   const w = (rz.edgeWidth > 0) ? rz.edgeWidth : 0;
   return { R, eps, Z, dr, drPx, S, zones, nb, start, flat, bad: new Uint8Array( nb ), m0,
            height: (body.length > 0) ? MLRMedian( body ) : NaN,
            lineReach: Math.max( MLR_REFL_EDGES_LINE_WIDTHS*Math.hypot( w, f )/R, 1.5*dr ),
            scratch: new Float64Array( Math.max( 1, most ) ), binMin: MLR_REFL_EDGES_BIN_CELLS };
}

/*
 * The zones of a reflection's edge frame (D195) on a tile of scale f: rings
 * of max( 2 px, f/2 ) within 0.12 R of the outer edge and of the hole's
 * edge (at most half the annulus; no hole zone under a hole of 0.05), each
 * zone 0.18 R longer on its far side for the null. Returns { R, eps, Z,
 * drPx, dr, S, zones: [ { name, edge, lo, hi, dir, nr, base } ], nb }.
 */
function MLRReflEdgeZones( rz, f )
{
   const R = rz.R;
   const eps = rz.eps;
   const hasHole = eps > MLR_REFL_EDGES_HOLE_MIN;
   const Z = hasHole ? Math.min( MLR_REFL_EDGES_ZONE, (1 - eps)/2 ) : MLR_REFL_EDGES_ZONE;
   const drPx = Math.max( MLR_REFL_EDGES_RING_PX, f/2 );
   const dr = drPx/R;
   const reach = Math.max.apply( null, MLR_REFL_EDGES_NULL_SHIFTS );
   const S = MLR_REFL_EDGES_SECTORS;
   const zones = [ { name: "outer", edge: 1, lo: 1 - Z, hi: Math.min( MLR_REFL_EDGES_OUTER_MAX, 1 + Z + reach ), dir: 1 } ];
   if ( hasHole )
      zones.push( { name: "hole", edge: eps, lo: Math.max( 0, eps - Z - reach ), hi: eps + Z, dir: -1 } );
   let nb = 0;
   for ( const z of zones )
   {
      z.nr = Math.max( 1, Math.ceil( (z.hi - z.lo)/dr ) );
      z.base = nb;
      nb += S*z.nr;
   }
   return { R, eps, Z, drPx, dr, S, zones, nb };
}

/*
 * True when bin k of frame fr has its cells and was not screened out.
 */
function MLRReflEdgeValid( fr, k )
{
   return fr.start[k + 1] - fr.start[k] >= fr.binMin && fr.bad[k] === 0;
}

/*
 * The data's table of frame fr (D195): each bin's median of y + (P - M)
 * (P and M models, or both null), so that a star in one cell does not move
 * it. A bin with fewer than 3 cells (fr.binMin) reads 0.
 */
function MLRReflEdgeData( fr, y, P, M )
{
   const out = new Float64Array( fr.nb );
   for ( let k = 0; k < fr.nb; ++k )
   {
      const a = fr.start[k];
      const n = fr.start[k + 1] - a;
      if ( n < fr.binMin )
         continue;
      const v = fr.scratch.subarray( 0, n );
      for ( let i = 0; i < n; ++i )
      {
         const q = fr.flat[a + i];
         v[i] = (P !== null) ? y[q] + (P[q] - M[q]) : y[q];
      }
      out[k] = MLRMedianInPlace( v );
   }
   return out;
}

/*
 * A model change's table of frame fr (D195): each bin's mean of (P - M)/
 * step, or of P alone (M null: the change of the reflection's own amount).
 */
function MLRReflEdgeChange( fr, P, M, step )
{
   const out = new Float64Array( fr.nb );
   for ( let k = 0; k < fr.nb; ++k )
   {
      const a = fr.start[k];
      const n = fr.start[k + 1] - a;
      if ( n < fr.binMin )
         continue;
      let s = 0;
      for ( let i = 0; i < n; ++i )
      {
         const q = fr.flat[a + i];
         s += (M !== null) ? (P[q] - M[q])/step : P[q];
      }
      out[k] = s/n;
   }
   return out;
}

/*
 * The screen (D195): a bin of the data's table Y farther than the larger of
 * 4 robust sigma and 1.5 times the reflection's brightness from both its
 * sector's and its ring's median (a star's core, a spike, a satellite) is
 * left out of every later table. Returns the number left out.
 */
function MLRReflEdgeScreen( fr, Y )
{
   let out = 0;
   const S = fr.S;
   for ( const z of fr.zones )
   {
      const d = new Float64Array( S*z.nr ).fill( NaN );
      for ( let s = 0; s < S; ++s )
      {
         const v = [];
         for ( let r = 0; r < z.nr; ++r )
            if ( MLRReflEdgeValid( fr, z.base + s*z.nr + r ) )
               v.push( Y[z.base + s*z.nr + r] );
         if ( v.length < 3 )
            continue;
         const m = MLRMedian( v );
         for ( let r = 0; r < z.nr; ++r )
            if ( MLRReflEdgeValid( fr, z.base + s*z.nr + r ) )
               d[s*z.nr + r] = Y[z.base + s*z.nr + r] - m;
      }
      const all = [];
      for ( let r = 0; r < z.nr; ++r )
      {
         const v = [];
         for ( let s = 0; s < S; ++s )
            if ( d[s*z.nr + r] === d[s*z.nr + r] )
               v.push( d[s*z.nr + r] );
         if ( v.length < 3 )
            continue;
         const m = MLRMedian( v );
         for ( let s = 0; s < S; ++s )
            if ( d[s*z.nr + r] === d[s*z.nr + r] )
            {
               d[s*z.nr + r] -= m;
               all.push( Math.abs( d[s*z.nr + r] ) );
            }
      }
      if ( all.length < 8 )
         continue;
      const limit = Math.max( MLR_REFL_EDGES_CLIP*1.4826*MLRMedian( all ), MLR_REFL_EDGES_CLIP_MIN*fr.height );
      for ( let k = 0; k < d.length; ++k )
         if ( Math.abs( d[k] ) > limit )
         {
            fr.bad[z.base + k] = 1;
            ++out;
         }
   }
   return out;
}

/*
 * The fit rings of each zone of frame fr, lagged by lag (disc radii; the
 * outer zone outwards, the hole's inwards, for the null): the data from the
 * rings there, the changes from the rings lag nearer the edge (where they
 * really are). Returns per zone { zone, sectors: [ { ok, idx (data bins),
 * src (change bins), u (radii from the zone's centre) } ], used }; a sector
 * is used with 70 % of its rings (and 3).
 */
function MLRReflEdgeLayout( fr, lag )
{
   const out = [];
   const lr = Math.round( lag/fr.dr );
   for ( const z of fr.zones )
   {
      const centre = z.edge + z.dir*lr*fr.dr;
      const sectors = [];
      for ( let s = 0; s < fr.S; ++s )
      {
         const idx = [];
         const src = [];
         const u = [];
         let rings = 0;
         for ( let r = 0; r < z.nr; ++r )
         {
            const rc = z.lo + (r + 0.5)*fr.dr;
            if ( Math.abs( rc - centre ) > fr.Z )
               continue;
            ++rings;
            const rs = r - z.dir*lr;
            if ( rs < 0 || rs >= z.nr )
               continue;
            const k = z.base + s*z.nr + r;
            const ks = z.base + s*z.nr + rs;
            if ( !MLRReflEdgeValid( fr, k ) || !MLRReflEdgeValid( fr, ks ) )
               continue;
            idx.push( k );
            src.push( ks );
            u.push( rc - centre );
         }
         sectors.push( { ok: rings > 0 && idx.length >= MLR_REFL_EDGES_SECTOR_RINGS*rings && idx.length >= 3, idx, src, u } );
      }
      out.push( { zone: z, sectors, used: sectors.filter( q => q.ok ).length } );
   }
   return out;
}

/*
 * values less their straight line in u (a level and a slope across the
 * zone, D195).
 */
function MLRReflEdgeDetrend( values, u )
{
   const n = values.length;
   let s1 = 0;
   let s2 = 0;
   let t0 = 0;
   let t1 = 0;
   for ( let i = 0; i < n; ++i )
   {
      s1 += u[i];
      s2 += u[i]*u[i];
      t0 += values[i];
      t1 += values[i]*u[i];
   }
   const det = n*s2 - s1*s1;
   const out = new Float64Array( n );
   if ( !(Math.abs( det ) > 0) )
      return out;
   const a = (t0*s2 - t1*s1)/det;
   const b = (n*t1 - s1*t0)/det;
   for ( let i = 0; i < n; ++i )
      out[i] = values[i] - a - b*u[i];
   return out;
}

/*
 * A x = b by Gaussian elimination with partial pivoting (A: an array of
 * rows; neither is changed); null when singular or not finite.
 */
function MLRReflEdgeSolve( A, b )
{
   const n = b.length;
   const M = A.map( ( r, i ) => r.concat( [ b[i] ] ) );
   for ( let i = 0; i < n; ++i )
   {
      let p = i;
      for ( let k = i + 1; k < n; ++k )
         if ( Math.abs( M[k][i] ) > Math.abs( M[p][i] ) )
            p = k;
      const t = M[i];
      M[i] = M[p];
      M[p] = t;
      if ( !(Math.abs( M[i][i] ) > 1e-300) )
         return null;
      for ( let k = i + 1; k < n; ++k )
      {
         const g = M[k][i]/M[i][i];
         for ( let j = i; j <= n; ++j )
            M[k][j] -= g*M[i][j];
      }
   }
   const x = new Array( n );
   for ( let i = n - 1; i >= 0; --i )
   {
      let s = M[i][n];
      for ( let j = i + 1; j < n; ++j )
         s -= M[i][j]*x[j];
      x[i] = s/M[i][i];
   }
   return x.every( v => v === v && isFinite( v ) ) ? x : null;
}

/*
 * Least squares of the data's table Y on the change tables B (active: the
 * indices of MLR_REFL_EDGES_NAMES fitted) over a layout, both detrended per
 * sector (D195); the normal equations are kept per sector, so that leaving
 * one sector out gives the errors (D196, a jackknife). Returns { x, sigma
 * (over MLR_REFL_EDGES_NAMES: 0 and Infinity where not active), sectors }
 * or null.
 */
function MLRReflEdgeFit( fr, layout, Y, B, active )
{
   const na = active.length;
   if ( na === 0 )
      return null;
   const S = fr.S;
   const Ns = [];
   const bs = [];
   for ( let s = 0; s < S; ++s )
   {
      Ns.push( active.map( () => new Array( na ).fill( 0 ) ) );
      bs.push( new Array( na ).fill( 0 ) );
   }
   for ( const L of layout )
      for ( let s = 0; s < S; ++s )
      {
         const q = L.sectors[s];
         if ( !q.ok )
            continue;
         const y = MLRReflEdgeDetrend( q.idx.map( k => Y[k] ), q.u );
         const cols = active.map( a => MLRReflEdgeDetrend( q.src.map( k => B[a][k] ), q.u ) );
         for ( let i = 0; i < y.length; ++i )
            for ( let a = 0; a < na; ++a )
            {
               bs[s][a] += cols[a][i]*y[i];
               for ( let c = 0; c < na; ++c )
                  Ns[s][a][c] += cols[a][i]*cols[c][i];
            }
      }
   const N = active.map( () => new Array( na ).fill( 0 ) );
   const b = new Array( na ).fill( 0 );
   for ( let s = 0; s < S; ++s )
      for ( let a = 0; a < na; ++a )
      {
         b[a] += bs[s][a];
         for ( let c = 0; c < na; ++c )
            N[a][c] += Ns[s][a][c];
      }
   // a column with no power (the rim on a frame of the hole alone) cannot
   // be solved
   const Solve = ( NN, bb ) =>
   {
      for ( let a = 0; a < na; ++a )
         if ( !(NN[a][a] > 0) )
            return null;
      return MLRReflEdgeSolve( NN, bb );
   };
   const x = Solve( N, b );
   if ( x === null )
      return null;
   // the jackknife over the sectors used
   const parts = [];
   let used = 0;
   for ( let s = 0; s < S; ++s )
   {
      if ( !(bs[s].some( v => v !== 0 ) || Ns[s].some( r => r.some( v => v !== 0 ) )) )
         continue;
      ++used;
      const xs = Solve( N.map( ( r, a ) => r.map( ( v, c ) => v - Ns[s][a][c] ) ), b.map( ( v, a ) => v - bs[s][a] ) );
      if ( xs !== null )
         parts.push( xs );
   }
   const m = parts.length;
   const xo = new Array( MLR_REFL_EDGES_NAMES.length ).fill( 0 );
   const so = new Array( MLR_REFL_EDGES_NAMES.length ).fill( Infinity );
   for ( let a = 0; a < na; ++a )
   {
      xo[active[a]] = x[a];
      if ( m >= 3 )
      {
         const mean = parts.reduce( ( t, v ) => t + v[a], 0 )/m;
         so[active[a]] = Math.sqrt( (m - 1)/m*parts.reduce( ( t, v ) => t + (v[a] - mean)*(v[a] - mean), 0 ) );
      }
   }
   return { x: xo, sigma: so, sectors: used };
}

/*
 * The lines of a data table Y (R39's measure on the analysis's grid, D198):
 * per zone, over the rings within the lines' reach of the edge (in groups
 * of about 4 px), "ring" the rms of the detrended sectors' mean and
 * "oneSided" the rms of their first harmonic (only when every sector is
 * used), in % of the reflection's brightness. Returns { outer: { ring,
 * oneSided }, hole (where the frame has one), power (their sum of squares)
 * }.
 */
function MLRReflEdgeLines( fr, layout, Y )
{
   const out = { power: 0 };
   for ( const L of layout )
   {
      const z = L.zone;
      const per = [];
      for ( let s = 0; s < fr.S; ++s )
      {
         const q = L.sectors[s];
         if ( !q.ok )
         {
            per.push( null );
            continue;
         }
         const y = MLRReflEdgeDetrend( q.idx.map( k => Y[k] ), q.u );
         const ring = new Float64Array( z.nr ).fill( NaN );
         for ( let i = 0; i < y.length; ++i )
            ring[q.idx[i] - (z.base + s*z.nr)] = y[i];
         per.push( ring );
      }
      const full = per.every( v => v !== null );
      const group = Math.max( 1, Math.round( MLR_REFL_EDGES_LINE_PX/fr.drPx ) );
      let r2 = 0;
      let e2 = 0;
      let n = 0;
      for ( let r = 0; r + group <= z.nr; r += group )
      {
         const rc = z.lo + (r + 0.5*group)*fr.dr;
         if ( Math.abs( rc - z.edge ) > fr.lineReach )
            continue;
         let m0 = 0;
         let c1 = 0;
         let s1 = 0;
         let cn = 0;
         for ( let s = 0; s < fr.S; ++s )
         {
            if ( per[s] === null )
               continue;
            let a = 0;
            let an = 0;
            for ( let g = 0; g < group; ++g )
               if ( per[s][r + g] === per[s][r + g] )
               {
                  a += per[s][r + g];
                  ++an;
               }
            if ( an === 0 )
               continue;
            a /= an;
            const th = (s + 0.5)/fr.S*2*Math.PI;
            m0 += a;
            c1 += a*Math.cos( th );
            s1 += a*Math.sin( th );
            ++cn;
         }
         if ( cn === 0 )
            continue;
         m0 /= cn;
         c1 *= 2/cn;
         s1 *= 2/cn;
         r2 += m0*m0;
         e2 += c1*c1 + s1*s1;
         ++n;
      }
      const ring = (n > 0 && L.used >= 1) ? 100*Math.sqrt( r2/n )/fr.height : NaN;
      const oneSided = (n > 0 && full) ? 100*Math.sqrt( e2/n )/fr.height : NaN;
      out[z.name] = { ring, oneSided };
      if ( ring === ring )
         out.power += ring*ring;
      if ( oneSided === oneSided )
         out.power += oneSided*oneSided;
   }
   return out;
}

/*
 * The values of x held to the controls' ranges (D197): Rim +/-1, Outer
 * edge +/-5 %, Soft edge 0.10, Hole moved 60 px and half the annulus, the
 * place 0.05 R. A new vector.
 */
function MLRReflEdgeClamp( fr, x )
{
   const o = x.slice();
   const rim = MLR_REFLECTION_FIELDS.rim[1];
   const edge = MLR_REFL_EDGE_MOST;
   const soft = MLR_REFLECTION_FIELDS.soft[1];
   o[0] = Math.max( -rim, Math.min( rim, o[0] ) );
   o[1] = Math.max( -edge, Math.min( edge, o[1] ) );
   o[2] = Math.max( 0, Math.min( soft*soft, o[2] ) );
   const most = Math.min( MLR_REFLECTION_HOLE_MAX, 0.5*(1 - fr.eps)*fr.R );
   const len = Math.hypot( o[3], o[4] );
   if ( len > most )
   {
      o[3] *= most/len;
      o[4] *= most/len;
   }
   const ml = Math.hypot( o[6], o[7] );
   if ( ml > MLR_REFL_MAX_NUDGE*fr.R )
   {
      o[6] *= MLR_REFL_MAX_NUDGE*fr.R/ml;
      o[7] *= MLR_REFL_MAX_NUDGE*fr.R/ml;
   }
   return o;
}

/*
 * The edge measure of one reflection (D195, D196). c: { tile, usable }; rr:
 * the analysis's item (its row and lit cells); rd: the same reflection as
 * Analyse leaves it (its twin, D200); rz: rd with no edge value of its own;
 * drawn: rd draws edge values; y: the leftover with rd drawn; open: its
 * place may be set (D199). The leftover is taken as it would be with no
 * edge value (y + M(rd) - M(rz)), so the totals are measured whatever is
 * set. M11p (design 7.33, D206): with c.fine true, c.tile is the box on the
 * full image, y and c.usable are the box's, the frame is
 * MLRReflFineFrame()'s and c.beat() is called once per render. Returns a record: { state ("measured", "few", "clipped"), can (the
 * indices fitted), x, sigma, nulls, floor (over MLR_REFL_EDGES_NAMES; the
 * soft edge as its square), promising, rounds, sectors { outer, hole },
 * screened, open, renders, and what the rule and the check need (fr,
 * layout, B, at, Yat, before) }.
 */
function MLRReflEdgeMeasure( c, rr, rd, rz, drawn, y, open )
{
   const tile = c.tile;
   const rec = { state: "clipped", renders: 0, open: false, can: [], sectors: { outer: 0, hole: 0 }, screened: 0, rounds: 0,
                 promising: false, keep: [], why: {} };
   if ( rr.row.verdict === "clipped" || !(rr.cellsLit >= MLR_REFL_MIN_CELLS) )
      return rec;
   const fr = (c.fine === true) ? MLRReflFineFrame( tile, c.usable, rz, c.beat ) : MLRReflEdgeFrame( tile, c.usable, rz );
   rec.fr = fr;
   ++rec.renders;
   const Md = drawn ? MLRReflModel( tile, rd, [ 0, 0 ], 1, false ).values : fr.m0.values;
   if ( drawn )
      ++rec.renders;
   // the data from no edge value, the screen, the layout
   const Y0 = MLRReflEdgeData( fr, y, drawn ? Md : null, drawn ? fr.m0.values : null );
   rec.screened = MLRReflEdgeScreen( fr, Y0 );
   const layout = MLRReflEdgeLayout( fr, 0 );
   rec.layout = layout;
   const outer = layout[0];
   const hole = (layout.length > 1) ? layout[1] : null;
   rec.sectors = { outer: outer.used, hole: (hole !== null) ? hole.used : 0 };
   if ( outer.used < MLR_REFL_EDGES_MIN_SECTORS && (hole === null || hole.used < MLR_REFL_EDGES_MIN_SECTORS) )
   {
      rec.state = "few";
      return rec;
   }
   // what this frame can carry: Rim and Outer edge with the outer zone, the
   // soft edge always, Hole moved with 12 sectors of the hole's zone, and
   // the amount and the place beside them
   const can = [];
   if ( outer.used >= MLR_REFL_EDGES_MIN_SECTORS )
      can.push( 0, 1 );
   can.push( 2 );
   if ( hole !== null && hole.used >= MLR_REFL_EDGES_HOLE_SECTORS )
      can.push( 3, 4 );
   can.push( 5, 6, 7 );
   rec.can = can;
   rec.open = open === true;
   const Render = x =>
   {
      ++rec.renders;
      if ( c.beat !== undefined )
         c.beat();
      return MLRReflModel( tile, MLRReflEdgeItem( rz, MLRReflEdgeNamed( x ) ), [ 0, 0 ], 1, false ).values;
   };
   // the change of each number, by a stepped render about x (its model Mx)
   const Bases = ( x, Mx ) =>
   {
      const B = [];
      for ( let k = 0; k < MLR_REFL_EDGES_NAMES.length; ++k )
      {
         if ( can.indexOf( k ) < 0 )
            B.push( null );
         else if ( k === 5 )
            B.push( MLRReflEdgeChange( fr, Mx, null, 1 ) );
         else
         {
            const xs = x.slice();
            let step = MLR_REFL_EDGES_STEPS[k];
            if ( k === 0 && xs[0] + step > MLR_REFLECTION_FIELDS.rim[1] )
               step = -step;
            xs[k] += step;
            B.push( MLRReflEdgeChange( fr, Render( xs ), Mx, step ) );
         }
      }
      return B;
   };
   // round 1, from no edge value
   rec.before = MLRReflEdgeLines( fr, layout, Y0 );
   const zero = [ 0, 0, 0, 0, 0, 0, 0, 0 ];
   const B0 = Bases( zero, fr.m0.values );
   const f1 = MLRReflEdgeFit( fr, layout, Y0, B0, can );
   if ( f1 === null )
   {
      rec.state = "few";
      return rec;
   }
   rec.state = "measured";
   rec.rounds = 1;
   rec.x = f1.x.slice();
   rec.sigma = f1.sigma.slice();
   rec.promising = can.some( k => k !== 5 && Math.abs( f1.x[k] )/f1.sigma[k] >= MLR_REFL_EDGES_PROMISE );
   rec.B = B0;
   rec.at = zero;
   rec.Yat = Y0;
   if ( rec.promising )
   {
      // round 2, about the first round's values (held to the ranges; the
      // amount and, where it may not be set, the place at 0)
      const x1 = MLRReflEdgeClamp( fr, f1.x );
      x1[5] = 0;
      if ( !rec.open )
         x1[6] = x1[7] = 0;
      const M1 = Render( x1 );
      const Y1 = MLRReflEdgeData( fr, y, Md, M1 );
      const B1 = Bases( x1, M1 );
      const f2 = MLRReflEdgeFit( fr, layout, Y1, B1, can );
      if ( f2 !== null )
      {
         rec.rounds = 2;
         rec.x = MLRReflEdgeClamp( fr, x1.map( ( v, k ) => (k === 5) ? f2.x[k] : v + f2.x[k] ) );
         rec.x[5] = f2.x[5];
         rec.sigma = f2.sigma.slice();
         rec.B = B1;
         rec.at = x1;
         rec.Yat = Y1;
      }
   }
   // the null (D196): the same fit with the data taken off the edges, on the
   // last round's tables
   const nulls = MLR_REFL_EDGES_NAMES.map( () => [] );
   for ( const lag of MLR_REFL_EDGES_NULL_SHIFTS )
   {
      const lay = MLRReflEdgeLayout( fr, lag );
      if ( lay[0].used < MLR_REFL_EDGES_MIN_SECTORS && (lay.length < 2 || lay[1].used < MLR_REFL_EDGES_MIN_SECTORS) )
         continue;
      const act = can.filter( k => (k < 2) ? lay[0].used >= MLR_REFL_EDGES_MIN_SECTORS :
                                    ((k === 2 || k >= 5) ? true : (lay.length > 1 && lay[1].used >= MLR_REFL_EDGES_HOLE_SECTORS)) );
      const fn = MLRReflEdgeFit( fr, lay, rec.Yat, rec.B, act );
      if ( fn === null )
         continue;
      for ( const k of act )
         nulls[k].push( fn.x[k] );
   }
   rec.nulls = nulls.map( v => (v.length >= 2) ? Math.sqrt( v.reduce( ( s, q ) => s + q*q, 0 )/v.length ) : NaN );
   rec.floor = MLR_REFL_EDGES_NAMES.map( ( nm, k ) => Math.max( rec.sigma[k], (rec.nulls[k] === rec.nulls[k]) ? rec.nulls[k] : 0 ) );
   return rec;
}

/*
 * The rule (D197) over the measured reflections of one group (the discs of
 * one lattice; a ghost alone, D201): a value's floor is the larger of its
 * error and its own null, and no smaller than the median of the other
 * measured reflections' own nulls (two or more others). One number (Rim,
 * Outer edge, the square of Soft edge) needs 3 floors, a pair (Hole moved,
 * the place) 4 on its length; then its least value and the control's
 * range. Sets on each record ruleFloor, why (per value: "kept", "within",
 * "step", "range", "uncertain") and keep (the indices kept). M11p (design
 * 7.33, D208): a record of the full image (rec.fine) is judged by
 * MLRReflFineRule().
 */
function MLRReflEdgeRule( recs )
{
   const measured = recs.filter( r => r.state === "measured" );
   for ( const r of measured )
   {
      const others = measured.filter( o => o !== r );
      r.ruleFloor = r.floor.map( ( fl, k ) =>
      {
         // a reflection on bright nebula has a huge null of its own, which
         // says nothing of the others: the median, not the rms
         const list = others.map( o => o.nulls[k] ).filter( v => v === v );
         return (list.length >= 2) ? Math.max( fl, MLRMedian( list ) ) : fl;
      } );
      r.keep = [];
      r.why = {};
      if ( r.fine === true )
      {
         MLRReflFineRule( r );
         continue;
      }
      const Can = k => r.can.indexOf( k ) >= 0;
      if ( !r.promising )
      {
         if ( Can( 0 ) )
            r.why.rim = r.why.edge = "within";
         r.why.soft = "within";
         if ( Can( 3 ) )
            r.why.hole = "within";
         continue;
      }
      const x = r.x;
      const fl = r.ruleFloor;
      const Test = ( pair, value, floor, least, most ) =>
      {
         const sg = pair ? MLR_REFL_EDGES_PAIR_SIGMA : MLR_REFL_SIGMA;
         if ( !(floor < Infinity) )
            return "uncertain";
         if ( Math.abs( value ) > most + sg*floor )
            return "range";
         if ( Math.abs( value ) < sg*floor )
            return "within";
         if ( Math.abs( value ) < least )
            return "step";
         return "kept";
      };
      if ( Can( 0 ) )
      {
         r.why.rim = Test( false, x[0], fl[0], MLR_REFL_MIN_RIM, MLR_REFLECTION_FIELDS.rim[1] );
         r.why.edge = Test( false, x[1], fl[1], MLR_REFL_MIN_EDGE, MLR_REFL_EDGE_MOST );
      }
      // the soft edge: its square against its floor, its root against the
      // least value
      r.why.soft = !(fl[2] < Infinity) ? "uncertain" : ((x[2] < MLR_REFL_SIGMA*fl[2]) ? "within" :
                   ((Math.sqrt( Math.max( 0, x[2] ) ) < MLR_REFL_MIN_SOFT) ? "step" : "kept"));
      if ( Can( 3 ) )
         r.why.hole = Test( true, Math.hypot( x[3], x[4] ), Math.max( fl[3], fl[4] ), MLR_REFL_MIN_HOLE, MLR_REFLECTION_HOLE_MAX );
      if ( r.why.rim === "kept" )
         r.keep.push( 0 );
      if ( r.why.edge === "kept" )
         r.keep.push( 1 );
      if ( r.why.soft === "kept" )
         r.keep.push( 2 );
      if ( r.why.hole === "kept" )
         r.keep.push( 3, 4 );
      // D199: the place, where it may be set
      if ( r.open )
      {
         r.why.place = Test( true, Math.hypot( x[6], x[7] ), Math.max( fl[6], fl[7] ), MLR_REFL_MIN_NUDGE, MLR_REFL_MAX_NUDGE*r.fr.R );
         if ( r.why.place === "kept" )
            r.keep.push( 6, 7 );
      }
   }
   return recs;
}

/*
 * The values of a kept set (D197): the values not kept returned to 0 and
 * the kept ones fitted again on the last round's tables (no new render),
 * the amount and (where it may not be set) the place still fitted beside
 * them. M11p (design 7.33, D208): on a record of the full image (rec.fine)
 * the amount and the place are each fitted beside the set whenever the set
 * does not hold them, and a kept amount is the fit's share. A vector, or
 * null.
 */
function MLRReflEdgeRefit( rec, keep )
{
   if ( keep.length === 0 )
      return [ 0, 0, 0, 0, 0, 0, 0, 0 ];
   // the data with every value of the round's point but the kept ones put back
   const at = rec.at;
   const Y = Float64Array.from( rec.Yat );
   for ( let k = 0; k < MLR_REFL_EDGES_NAMES.length; ++k )
      if ( k !== 5 && keep.indexOf( k ) < 0 && at[k] !== 0 && rec.B[k] !== null && (k < 6 || rec.open) )
         for ( let i = 0; i < Y.length; ++i )
            Y[i] += at[k]*rec.B[k][i];
   const extra = [];
   if ( rec.fine === true )
   {
      for ( const k of [ 5, 6, 7 ] )
         if ( rec.can.indexOf( k ) >= 0 && keep.indexOf( k ) < 0 )
            extra.push( k );
   }
   else
   {
      if ( rec.can.indexOf( 5 ) >= 0 )
         extra.push( 5 );
      if ( rec.can.indexOf( 6 ) >= 0 && !rec.open )
         extra.push( 6, 7 );
   }
   const f = MLRReflEdgeFit( rec.fr, rec.layout, Y, rec.B, keep.concat( extra ) );
   if ( f === null )
      return null;
   const x = at.map( ( v, k ) => (extra.indexOf( k ) < 0 && keep.indexOf( k ) >= 0) ? v + f.x[k] : 0 );
   x[2] = Math.max( 0, x[2] );
   return x;
}

/*
 * The values v ({ rim, edge, soft, hx, hy, mx, my }) rounded to the
 * controls' steps (D197): Rim 0.01, Outer edge 0.1 %, Soft edge 0.001,
 * Hole moved and the place 0.1 px.
 */
function MLRReflEdgeRounded( v )
{
   const Q = ( x, s, d ) => +(Math.round( x/s )*s + 0).toFixed( d );
   return { rim: Q( v.rim, 0.01, 4 ), edge: Q( v.edge, 0.001, 5 ), soft: Q( v.soft, 0.001, 5 ), hx: Q( v.hx, 0.1, 3 ),
            hy: Q( v.hy, 0.1, 3 ), mx: Q( v.mx, 0.1, 3 ), my: Q( v.my, 0.1, 3 ) };
}

/*
 * The check as drawn (D198) of a measured reflection whose rule kept
 * values: the kept set fitted again and rounded, the reflection drawn with
 * it by the renderer (MLRReflModel(), what Apply draws, on the analysis's
 * grid), the other edge values at 0, and the leftover's lines and scores
 * against those now: the lines' power must fall by 15 %, no line rise by
 * more than 1 point, and the body, edge and vane scores not by more than
 * 1 point (D63). On a failure with three or more kept values each is left
 * out in turn, then each is tried alone; the passing set of the least
 * power is taken. c: { tile, usable, floor, ys (a copy of the leftover y,
 * used as scratch and left equal to it), debug }. Sets on rec: suggested
 * ({ rim, edge, soft, hx, hy, mx, my }, the values under their least at 0,
 * or null), asked (the full kept set, rounded), now, after (lines), gain,
 * tried, refused (no set passed).
 */
function MLRReflEdgeCheck( c, rr, rd, rz, y, rec )
{
   rec.suggested = null;
   rec.refused = false;
   rec.tried = [];
   if ( rec.state !== "measured" || rec.keep.length === 0 )
      return rec;
   const tile = c.tile;
   const W = tile.width;
   const fr = rec.fr;
   const ys = c.ys;
   const Mnow = MLRReflModel( tile, rd, [ 0, 0 ], 1, false );
   ++rec.renders;
   const Scores = ( item, model, yv ) =>
   {
      const cells = MLRReflCells( tile, item, model, 0 );
      const z = MLRReflZoneScores( item, cells, yv, c.usable, c.floor, rr.meanM );
      z.vane = (item.kind === "disc") ? MLRReflVaneZoneScore( item, cells, yv, c.usable, c.floor, rr.meanM ) : NaN;
      return z;
   };
   const linesNow = MLRReflEdgeLines( fr, rec.layout, MLRReflEdgeData( fr, y, null, null ) );
   const scoresNow = Scores( rd, Mnow, y );
   rec.now = linesNow;
   const Rise = ( a, b ) => (a === a && b === b) ? b - a : 0;
   const Try = keep =>
   {
      const x = MLRReflEdgeRefit( rec, keep );
      if ( x === null )
         return null;
      let v = MLRReflEdgeRounded( MLRReflEdgeNamed( x ) );
      // (tests: options.debug.edgeValues( key, names, v ) replaces the values
      // the check is given)
      if ( c.debug !== null && c.debug !== undefined && typeof c.debug.edgeValues === "function" )
         v = c.debug.edgeValues( rr.key, keep.map( k => MLR_REFL_EDGES_NAMES[k] ), v );
      const item = MLRReflEdgeItem( rz, v );
      const M = MLRReflModel( tile, item, [ 0, 0 ], 1, false );
      ++rec.renders;
      // the leftover with this drawing in place of the one now, written
      // about the reflection only (the ranges the two renders scanned)
      const ranges = M.ranges.concat( Mnow.ranges );
      for ( const r of ranges )
         for ( let j = r.j0; j <= r.j1; ++j )
            for ( let i = r.i0; i <= r.i1; ++i )
            {
               const q = j*W + i;
               ys[q] = y[q] + (Mnow.values[q] - M.values[q]);
            }
      const lines = MLRReflEdgeLines( fr, rec.layout, MLRReflEdgeData( fr, y, Mnow.values, M.values ) );
      const scores = Scores( item, M, ys );
      for ( const r of ranges )
         for ( let j = r.j0; j <= r.j1; ++j )
            for ( let i = r.i0; i <= r.i1; ++i )
               ys[j*W + i] = y[j*W + i];
      const lineRise = Math.max( Rise( linesNow.outer.ring, lines.outer.ring ), Rise( linesNow.outer.oneSided, lines.outer.oneSided ),
                                 (lines.hole !== undefined) ? Rise( linesNow.hole.ring, lines.hole.ring ) : 0,
                                 (lines.hole !== undefined) ? Rise( linesNow.hole.oneSided, lines.hole.oneSided ) : 0 );
      const scoreRise = Math.max( Rise( scoresNow.body, scores.body ), Rise( scoresNow.edge, scores.edge ),
                                  Rise( scoresNow.vane, scores.vane ) );
      const gain = (linesNow.power > 0) ? 1 - lines.power/linesNow.power : 0;
      const t = { keep, v, lines, lineRise, scoreRise, gain,
                  pass: gain >= MLR_REFL_EDGES_LINE_GAIN && lineRise <= MLR_REFL_EDGES_LINE_RISE && scoreRise <= MLR_REFL_CHECK_RISE };
      rec.tried.push( { keep: keep.filter( k => k !== 4 && k !== 7 ).map( k => MLR_REFL_EDGES_NAMES[k].replace( /X$/, "" ) ),
                        gain, lineRise, scoreRise, pass: t.pass } );
      return t;
   };
   // the sets: the values as groups (Hole moved and the place each one)
   const Groups = keep =>
   {
      const g = [];
      for ( const k of [ 0, 1, 2 ] )
         if ( keep.indexOf( k ) >= 0 )
            g.push( [ k ] );
      if ( keep.indexOf( 3 ) >= 0 )
         g.push( [ 3, 4 ] );
      if ( keep.indexOf( 6 ) >= 0 )
         g.push( [ 6, 7 ] );
      return g;
   };
   const first = Try( rec.keep );
   rec.asked = (first !== null) ? first.v : null;
   let best = (first !== null && first.pass) ? first : null;
   if ( best === null )
   {
      const groups = Groups( rec.keep );
      const sets = [];
      if ( groups.length > 2 )
         for ( const g of groups )
            sets.push( rec.keep.filter( k => g.indexOf( k ) < 0 ) );
      if ( groups.length > 1 )
         for ( const g of groups )
            sets.push( g );
      for ( const keep of sets )
      {
         const t = Try( keep );
         if ( t !== null && t.pass && (best === null || t.lines.power < best.lines.power) )
            best = t;
      }
   }
   if ( best === null )
   {
      rec.refused = true;
      for ( const k of Object.keys( rec.why ) )
         if ( rec.why[k] === "kept" )
            rec.why[k] = "drawn";
      return rec;
   }
   // the least values once more, on the values as fitted for the set taken
   const v = best.v;
   const Has = k => best.keep.indexOf( k ) >= 0;
   const hole = Has( 3 ) && Math.hypot( v.hx, v.hy ) >= MLR_REFL_MIN_HOLE;
   const place = Has( 6 ) && Math.hypot( v.mx, v.my ) >= MLR_REFL_MIN_NUDGE;
   const out = { rim: (Has( 0 ) && Math.abs( v.rim ) >= MLR_REFL_MIN_RIM) ? v.rim : 0,
                 edge: (Has( 1 ) && Math.abs( v.edge ) >= MLR_REFL_MIN_EDGE) ? v.edge : 0,
                 soft: (Has( 2 ) && v.soft >= MLR_REFL_MIN_SOFT) ? v.soft : 0,
                 hx: hole ? v.hx : 0, hy: hole ? v.hy : 0, mx: place ? v.mx : 0, my: place ? v.my : 0 };
   // a place alone is not this step's to suggest
   if ( out.rim === 0 && out.edge === 0 && out.soft === 0 && out.hx === 0 && out.hy === 0 )
   {
      for ( const k of Object.keys( rec.why ) )
         if ( rec.why[k] === "kept" )
            rec.why[k] = "step";
      return rec;
   }
   rec.suggested = out;
   rec.after = best.lines;
   rec.gain = best.gain;
   return rec;
}

/*
 * The record of a reflection's edge measure for its row (D202): { state,
 * can (names), values, errors, nulls, floors (over MLR_REFL_EDGES_NAMES;
 * the soft edge as its square), why, sectors, screened, rounds, current
 * (the four as drawn now), asked (what the rule kept, rounded), suggested
 * ({ rim, edge, soft, hole }, or null), place (the place's change taken
 * with them, or null), refused (no set passed the check), same (the values
 * are those drawn now), lines { before (from no edge value), now, after },
 * gain, tried, renders }. M11p (design 7.33, D211): a record of the full
 * image (rec.fine) adds fine (true), box ([ width, height ]), onNebula,
 * amount ({ value (the change as a share of the amount drawn), error,
 * null, floor, reason (the rule's, or why it was closed: "contrast", "by
 * hand", "edges by hand", "suggested"), now, suggested (the new amount, or
 * null), edges ([ [ value, error ] ] on the outer edge and the hole's
 * alone, or null) }) and placeMeasured ({ value, error, null, floor ([ x, y
 * ] each), reason, suggested (the move, or null) }); its suggested is the
 * four only, null when none is set.
 */
function MLRReflEdgeRecord( rec, current )
{
   const Set = v => (v !== null && v !== undefined) ? { rim: v.rim, edge: v.edge, soft: v.soft, hole: [ v.hx, v.hy ] } : null;
   const sug = (rec.suggested !== undefined) ? rec.suggested : null;
   const em = { state: rec.state, can: rec.can.map( k => MLR_REFL_EDGES_NAMES[k] ), values: null, errors: null, nulls: null,
                floors: null, why: rec.why, sectors: rec.sectors, screened: rec.screened, rounds: rec.rounds, current: Set( current ),
                asked: Set( rec.asked ), suggested: Set( sug ),
                place: (sug !== null && (sug.mx !== 0 || sug.my !== 0)) ? [ sug.mx, sug.my ] : null,
                refused: rec.refused === true, same: rec.same === true,
                lines: { before: rec.before || null, now: rec.now || null, after: rec.after || null },
                gain: (rec.gain !== undefined) ? rec.gain : NaN, tried: rec.tried || [], renders: rec.renders };
   if ( rec.state === "measured" )
   {
      em.values = rec.x.slice();
      em.errors = rec.sigma.slice();
      em.nulls = rec.nulls.slice();
      em.floors = (rec.ruleFloor !== undefined) ? rec.ruleFloor.slice() : rec.floor.slice();
   }
   if ( rec.fine === true )
   {
      const four = sug !== null && (sug.rim !== 0 || sug.edge !== 0 || sug.soft !== 0 || sug.hx !== 0 || sug.hy !== 0);
      const m = em.values !== null;
      const Pair = v => m ? [ v[6], v[7] ] : null;
      em.suggested = four ? Set( sug ) : null;
      em.fine = true;
      em.box = (rec.box !== undefined) ? [ rec.box.w, rec.box.h ] : null;
      em.onNebula = rec.onNebula === true;
      em.amount = { value: m ? em.values[5] : null, error: m ? em.errors[5] : null, null: m ? em.nulls[5] : null,
                    floor: m ? em.floors[5] : null,
                    reason: (rec.amountClosed !== null && rec.amountClosed !== undefined) ? rec.amountClosed : (rec.why.amount || null),
                    now: rec.amountNow, suggested: (rec.suggestedAmount !== undefined) ? rec.suggestedAmount : null,
                    edges: (rec.amountBy !== undefined) ? rec.amountBy : null };
      em.placeMeasured = { value: Pair( em.values || [] ), error: Pair( em.errors || [] ), null: Pair( em.nulls || [] ),
                           floor: Pair( em.floors || [] ),
                           reason: (rec.placeClosed !== null && rec.placeClosed !== undefined) ? rec.placeClosed : (rec.why.place || null),
                           suggested: em.place };
   }
   return em;
}

/*
 * The measured values of an edge record (a row's edgesMeasured or the
 * table's) in words, with the rule's floors: "rim +0.36 ± 0.28, outer edge
 * +1.1 ± 0.4 %, soft 0.033, hole moved (+3.5, -4.6) ± 3.2 px".
 */
function MLRReflEdgeMeasuredText( em )
{
   if ( em.values === null || em.values === undefined )
      return "";
   const Ok = x => typeof x === "number" && isFinite( x );
   const F = ( x, d ) => Ok( x ) ? x.toFixed( d ) : "-";
   const Signed = ( x, d ) => Ok( x ) ? ((x >= 0) ? "+" : "-") + Math.abs( x ).toFixed( d ) : "-";
   const v = em.values;
   const fl = em.floors;
   const Has = name => em.can.indexOf( name ) >= 0;
   const parts = [];
   if ( Has( "rim" ) )
   {
      parts.push( "rim " + Signed( v[0], 2 ) + " ± " + F( fl[0], 2 ) );
      parts.push( "outer edge " + Signed( 100*v[1], 1 ) + " ± " + F( Ok( fl[1] ) ? 100*fl[1] : NaN, 1 ) + " %" );
   }
   parts.push( "soft " + F( Ok( v[2] ) ? Math.sqrt( Math.max( 0, v[2] ) ) : NaN, 3 ) );
   if ( Has( "holeX" ) )
      parts.push( "hole moved (" + Signed( v[3], 1 ) + ", " + Signed( v[4], 1 ) + ") ± " +
                  F( (Ok( fl[3] ) && Ok( fl[4] )) ? Math.max( fl[3], fl[4] ) : NaN, 1 ) + " px" );
   // M11p (design 7.33, D211): on the full image, the amount and the place
   if ( em.fine === true )
   {
      if ( Ok( v[5] ) )
         parts.push( "amount " + ((Math.round( 100*v[5] ) === 0) ? "0" : Signed( 100*v[5], 0 )) + " ± " +
                     F( Ok( fl[5] ) ? 100*fl[5] : NaN, 0 ) + " %" );
      if ( Ok( v[6] ) )
         parts.push( "place (" + Signed( v[6], 1 ) + ", " + Signed( v[7], 1 ) + ") ± (" + F( fl[6], 1 ) + ", " + F( fl[7], 1 ) + ") px" );
   }
   return parts.join( ", " );
}

/*
 * What the info box says of a reflection's edge measure (design 7.32,
 * D202): em a row's edgesMeasured, entry its adjust entry now
 * (MLRAdjustReflection(), or null). "" when there is nothing to say (not
 * measured: clipped).
 */
function MLRReflEdgeSentence( em, entry )
{
   if ( em === null || em === undefined || em.state === "clipped" )
      return "";
   if ( em.fine === true )
      return MLRReflFineSentence( em, entry );
   if ( em.state !== "measured" )
      return "Its edges could not be measured: too little of them can be used here.";
   const Signed = x => ((x >= 0) ? "+" : "-") + Math.abs( x ).toFixed( 1 );
   if ( em.suggested !== null )
   {
      const s = em.suggested;
      const text = MLRAdjustEdgesText( s );
      const e = (entry !== null && entry !== undefined) ? entry : null;
      const mine = e !== null && MLRReflByHand( e, "edges" ) &&
                   !(e.rim === s.rim && e.edge === s.edge && e.soft === s.soft && e.hole[0] === s.hole[0] && e.hole[1] === s.hole[1]);
      if ( mine )
         return "Analyse measured its edges and would set: " + text + "; your edge values are kept. Suggested takes Analyse's.";
      return "Analyse measured its edges and set: " + text + "." +
             ((em.place !== null) ? " Its hole is off-centre, so its place was corrected by (" + Signed( em.place[0] ) + ", " +
                                    Signed( em.place[1] ) + ") px." : "");
   }
   if ( em.same && em.current !== null && MLRAdjustEdgesText( em.current ).length > 0 )
      return "Its edges measure as they are drawn now (" + MLRAdjustEdgesText( em.current ) + "): nothing new is suggested.";
   if ( em.refused && em.asked !== null && MLRAdjustEdgesText( em.asked ).length > 0 )
      return "Its edges seem to ask for " + MLRAdjustEdgesText( em.asked ) + ", but drawn that way its edge lines would not get " +
             "cleaner: nothing is suggested.";
   return "Its edges show no clear difference from the pattern's (" + MLRReflEdgeMeasuredText( em ) + ").";
}

/*
 * A ghost drawn with edge values of its own, as the edge step measures it
 * (D195): its geometry without them. ctx: the edge step's (left made).
 * Returns ZeroGhost( rr ): that item, or the reflection as Analyse leaves
 * it when there is none.
 */
function MLRReflZeroGhosts( ctx )
{
   const left = ctx.left;
   const applied = left.applied.adjust;
   let zeroGhosts = null;
   return rr =>
   {
      if ( zeroGhosts === null )
      {
         const a0 = MLRAdjustWithoutEdges( applied );
         const plan0 = MLRRemovalPlan( ctx.result.lattices, ctx.maps.fullWidth, ctx.maps.fullHeight, ctx.maps.mean.length,
                                       { sources: ctx.result.sources, adjust: a0 } );
         zeroGhosts = MLRReflItems( plan0, ctx.result, a0, ctx.ref ).filter( q => q.kind === "ghost" );
      }
      const g = zeroGhosts.find( q => q.sourceId === rr.sourceId && q.key === rr.key );
      return (g !== undefined) ? g : (left.twins.has( rr ) ? left.twins.get( rr ) : rr);
   };
}

/*
 * What the info box says of a reflection's edge measure on the full image
 * (design 7.33, D211): "Measured on the full image.", then D202's sentence,
 * then what it set on nebula ("On nebula: amount 0.74 (was 1.00) and moved
 * by (3.2, -1.4) px, from its edges.") or, where the amount or the place
 * was open and nothing was set, what they read ("Its edges give an amount
 * of +21 % ± 39 % and a move of (11, 3) ± (5, 5) px: within the
 * uncertainty."), and where the two edges' amounts differ by 2 errors
 * "Its two edges ask for different amounts; try Slope." em: a row's
 * edgesMeasured (or the table's) with fine true; entry as
 * MLRReflEdgeSentence()'s.
 */
function MLRReflFineSentence( em, entry )
{
   const parts = [ "Measured on the full image." ];
   // (the place above the limit is told below, not as the hole's)
   parts.push( MLRReflEdgeSentence( Object.assign( {}, em, { fine: false, place: em.onNebula ? null : em.place } ), entry ) );
   if ( em.state !== "measured" || em.amount === undefined || em.amount === null )
      return parts.join( " " );
   const Ok = x => typeof x === "number" && isFinite( x );
   const Signed = ( x, d ) => ((x >= 0) ? "+" : "-") + Math.abs( x ).toFixed( d );
   const A = em.amount;
   const P = em.placeMeasured;
   const move = em.onNebula && em.place !== null && em.place !== undefined;
   if ( A.suggested !== null || move )
   {
      const set = [];
      if ( A.suggested !== null )
         set.push( "amount " + A.suggested.toFixed( 2 ) + " (was " + A.now.toFixed( 2 ) + ")" );
      if ( move )
         set.push( "moved by (" + Signed( em.place[0], 1 ) + ", " + Signed( em.place[1], 1 ) + ") px" );
      parts.push( "On nebula: " + set.join( " and " ) + ", from its edges." );
   }
   else
   {
      const Read = r => r !== null && r !== undefined && [ "within", "uncertain", "step", "range", "drawn" ].indexOf( r ) >= 0;
      // (no "-0"; a move to 0.1 px where its floor is under 1 px)
      const Fixed = ( x, d ) => { const s = x.toFixed( d ); return (+s === 0) ? (0).toFixed( d ) : s; };
      const read = [];
      if ( Read( A.reason ) && Ok( A.value ) && Ok( A.floor ) )
      {
         const pc = Math.round( 100*A.value );
         read.push( "an amount of " + ((pc === 0) ? "0" : Signed( pc, 0 )) + " % ± " + Math.round( 100*A.floor ) + " %" );
      }
      if ( P !== undefined && P !== null && Read( P.reason ) && P.value !== null && Ok( P.value[0] ) && Ok( P.floor[0] ) )
      {
         const d = (Math.max( P.floor[0], P.floor[1] ) < 1) ? 1 : 0;
         read.push( "a move of (" + Fixed( P.value[0], d ) + ", " + Fixed( P.value[1], d ) + ") ± (" + Fixed( P.floor[0], d ) +
                    ", " + Fixed( P.floor[1], d ) + ") px" );
      }
      if ( read.length > 0 )
         parts.push( "Its edges give " + read.join( " and " ) +
                     ((A.reason === "drawn" || (P !== null && P !== undefined && P.reason === "drawn")) ?
                      ", but drawn that way its edge lines would not get cleaner." : ": within the uncertainty.") );
   }
   const by = A.edges;
   if ( by !== null && by !== undefined && by.length === 2 && by[0] !== null && by[1] !== null && Ok( by[0][1] ) && Ok( by[1][1] ) &&
        Math.abs( by[0][0] - by[1][0] ) > MLR_REFL_FINE_DIFFER*Math.hypot( by[0][1], by[1][1] ) )
      parts.push( "Its two edges ask for different amounts; try Slope." );
   return parts.join( " " );
}

/*
 * The edge values of an analysis (design 7.32; D194 to D204), run by
 * MLRAnalyseReflections() after the place, amount, slope and shape are
 * final and before the vane amount. ctx: { tile, maps, result, a, ref,
 * items, y, usable, floor, buf, debug, analysis, Verdict, State, left
 * (MLRReflAsLeft(): the reflections as Analyse leaves them, D200) }. Every
 * lattice disc with its lit cells and every removed ghost is measured on
 * the reflection as Analyse leaves it, the rule is applied per lattice (a
 * ghost alone), each kept set is checked as drawn, and each row gets its
 * edgesMeasured and, where a set passed, the four as its suggestion and
 * mark (its suggested place revised where the hole is off-centre, D199);
 * the summary gets its line. Returns true when a row's suggestion changed.
 */
function MLRReflEdgeAnalysis( ctx )
{
   const tile = ctx.tile;
   const items = ctx.items;
   const left = ctx.left;
   const applied = left.applied.adjust;
   const Twin = rr => left.twins.has( rr ) ? left.twins.get( rr ) : rr;
   const c = { tile, usable: ctx.usable, floor: ctx.floor, ys: null, debug: ctx.debug };
   const Current = e => (e !== null) ? { rim: e.rim, edge: e.edge, soft: e.soft, hx: e.hole[0], hy: e.hole[1] } :
                                       { rim: 0, edge: 0, soft: 0, hx: 0, hy: 0 };
   // a ghost drawn with edge values of its own: its geometry without them
   const ZeroGhost = MLRReflZeroGhosts( ctx );
   const recs = new Map();
   const parts = new Map();
   for ( const rr of items )
   {
      MLRHeartbeat( "analyse" );
      const rd = Twin( rr );
      const entry = MLRAdjustReflection( applied, rr.sourceId, rr.key );
      const terms = MLRAdjustReflectionTerms( entry );
      const drawn = terms !== null && terms !== undefined && terms.edges === true;
      let rz = rd;
      if ( rd.kind === "disc" )
      {
         // (the pupil coordinates do not depend on the edge values: shared)
         if ( rd.coords === undefined )
            rd.coords = {};
         rz = Object.assign( {}, rd, { edges: MLRReflEdgesByHand( rd.edges ) } );
      }
      else if ( drawn )
         rz = ZeroGhost( rr );
      // D199: the place may be set where Analyse suggested it in this run,
      // and neither the place nor the edges are set by hand
      const e0 = MLRAdjustReflection( ctx.a, rr.sourceId, rr.key );
      const open = rr.row.suggestion !== null && rr.row.suggestion.nudge !== undefined &&
                   !MLRReflByHand( e0, "nudge" ) && !MLRReflByHand( e0, "edges" );
      recs.set( rr, MLRReflEdgeMeasure( c, rr, rd, rz, drawn, left.y2, open ) );
      parts.set( rr, { rd, rz, current: Current( entry ) } );
   }
   // D197: the rule, per lattice; a ghost alone (D201)
   const groups = new Map();
   for ( const rr of items )
   {
      const key = (rr.kind === "disc") ? rr.lattice : rr;
      if ( !groups.has( key ) )
         groups.set( key, [] );
      groups.get( key ).push( recs.get( rr ) );
   }
   for ( const list of groups.values() )
      MLRReflEdgeRule( list );
   // D198: the check as drawn
   let measured = 0;
   let suggested = 0;
   let changed = false;
   for ( const rr of items )
   {
      const rec = recs.get( rr );
      const p = parts.get( rr );
      if ( rec.state === "measured" )
         ++measured;
      if ( rec.state === "measured" && rec.keep.length > 0 )
      {
         MLRHeartbeat( "analyse" );
         if ( c.ys === null )
            c.ys = Float64Array.from( left.y2 );
         MLRReflEdgeCheck( c, rr, p.rd, p.rz, left.y2, rec );
      }
      // D197: a change is needed (a second Analyse leaves a value it set
      // alone)
      if ( rec.suggested !== null && rec.suggested !== undefined )
      {
         const s = rec.suggested;
         const d = p.current;
         if ( Math.abs( s.rim - d.rim ) < MLR_REFL_MIN_RIM && Math.abs( s.edge - d.edge ) < MLR_REFL_MIN_EDGE &&
              Math.abs( s.soft - d.soft ) < MLR_REFL_MIN_SOFT && Math.hypot( s.hx - d.hx, s.hy - d.hy ) < MLR_REFL_MIN_HOLE )
         {
            rec.suggested = null;
            rec.same = true;
         }
      }
      const row = rr.row;
      row.edgesMeasured = MLRReflEdgeRecord( rec, p.current );
      if ( rec.suggested === null || rec.suggested === undefined )
         continue;
      // D202: the four as one group, those not asked for at 0
      const s = rec.suggested;
      const sug = { rim: s.rim, edge: s.edge, soft: s.soft, hole: [ s.hx, s.hy ] };
      row.suggestion = Object.assign( (row.suggestion !== null) ? row.suggestion : {}, sug );
      row.marks.edges = "edge lines";
      const st = ctx.State( rr );
      Object.assign( st.sug, sug );
      // D199: the place suggested in this run, corrected for an off-centre hole
      if ( rec.open && (s.mx !== 0 || s.my !== 0) )
      {
         const nudge = [ +(row.suggestion.nudge[0] + s.mx).toFixed( 3 ), +(row.suggestion.nudge[1] + s.my).toFixed( 3 ) ];
         row.suggestion.nudge = nudge;
         st.sug.nudge = nudge;
      }
      ctx.Verdict( rr, st );
      ++suggested;
      changed = true;
   }
   ctx.analysis.summary.push( "Edges: measured on " + measured + " of " + items.length + " reflections, " +
                              ((suggested > 0) ? suggested + " suggested." : "none suggested.") );
   return changed;
}

// ----------------------------------------------------------------------------
// M11p (design 7.33, "The finer measurement"; D205 to D212): the edge step
// on the full-resolution image, with the amount and the place of a
// reflection above the background-contrast limit
// ----------------------------------------------------------------------------

/*
 * The box of a reflection on the full image (D206): its centres +/- ((1 +
 * 0.32) R + 4 px), cut by the frame of W x H px. Returns { x0, y0, w, h },
 * or null when it is narrower or lower than 16 px.
 */
function MLRReflFineRect( rd, W, H )
{
   const half = (1 + MLR_REFL_FINE_PAD)*rd.R + MLR_REFL_FINE_PAD_PX;
   let x0 = Infinity;
   let y0 = Infinity;
   let x1 = -Infinity;
   let y1 = -Infinity;
   for ( const c of rd.centres )
   {
      x0 = Math.min( x0, c.x - half );
      y0 = Math.min( y0, c.y - half );
      x1 = Math.max( x1, c.x + half );
      y1 = Math.max( y1, c.y + half );
   }
   x0 = Math.max( 0, Math.floor( x0 ) );
   y0 = Math.max( 0, Math.floor( y0 ) );
   x1 = Math.min( W, Math.ceil( x1 ) );
   y1 = Math.min( H, Math.ceil( y1 ) );
   const w = x1 - x0;
   const h = y1 - y0;
   return (w >= MLR_REFL_FINE_MIN_BOX && h >= MLR_REFL_FINE_MIN_BOX) ? { x0, y0, w, h } : null;
}

/*
 * One reflection's box on the full image (D206): the tile of scale 1 over
 * rect (MLRReflFineRect()), the leftover there and its usable pixels. The
 * leftover is the reference channel less the correction as Analyse leaves
 * it (env.plan, the removal plan with the suggestions so far, drawn on the
 * tile with the two overall amounts: every reflection that reaches the
 * box), less the analysis's background (the halo and the ring background on
 * the grid, env.B) interpolated bilinearly; a pixel is usable when it is
 * not 0, is finite and lies in a usable grid cell. Made in row strips of
 * about 1 Mpx, a heartbeat each. env: { data (the reference channel),
 * width, plan, ref, latticeAmount, ghostAmount, grid (the analysis's tile),
 * B, usable (the grid's) }. Returns { tile, y (Float64Array), usable
 * (Uint8Array) }.
 */
function MLRReflFineBox( env, rect, beat )
{
   const x0 = rect.x0;
   const y0 = rect.y0;
   const w = rect.w;
   const h = rect.h;
   const tile = MLRNewTile( x0, y0, w, h, 1 );
   const y = new Float64Array( w*h );
   const usable = new Uint8Array( w*h );
   const g = env.grid;
   const Wg = g.width;
   const f = g.scale;
   const W = env.width;
   const data = env.data;
   const B = env.B;
   const gu = env.usable;
   // the background's weights per column and per row (grid cell i is
   // centred at i f + (f - 1)/2), and the grid cell a pixel lies in
   const Weights = ( origin, n, cells ) =>
   {
      const k0 = new Int32Array( n );
      const k1 = new Int32Array( n );
      const a = new Float64Array( n );
      const cell = new Int32Array( n );
      for ( let i = 0; i < n; ++i )
      {
         const X = origin + i;
         const u = Math.max( 0, Math.min( cells - 1, (X - (f - 1)/2)/f ) );
         const k = Math.max( 0, Math.min( cells - 2, Math.floor( u ) ) );
         k0[i] = k;
         k1[i] = Math.min( cells - 1, k + 1 );
         a[i] = u - k;
         cell[i] = Math.min( cells - 1, Math.floor( X/f ) );
      }
      return { k0, k1, a, cell };
   };
   const cx = Weights( x0, w, Wg );
   const cy = Weights( y0, h, g.height );
   const rows = Math.max( 1, Math.floor( MLR_REFL_FINE_STRIP_PX/w ) );
   for ( let s0 = 0; s0 < h; s0 += rows )
   {
      beat();
      const sh = Math.min( rows, h - s0 );
      const strip = MLRNewTile( x0, y0 + s0, w, sh, 1 );
      const lat = MLRRenderLatticeLayer( env.plan, strip )[env.ref];
      const ghosts = MLRRenderGhostLayer( env.plan, strip );
      const gho = (ghosts !== null) ? ghosts[env.ref] : null;
      for ( let jj = 0; jj < sh; ++jj )
      {
         const j = s0 + jj;
         const b = cy.a[j];
         const r0 = cy.k0[j]*Wg;
         const r1 = cy.k1[j]*Wg;
         const ru = cy.cell[j]*Wg;
         const row = (y0 + j)*W + x0;
         for ( let i = 0; i < w; ++i )
         {
            const q = j*w + i;
            const qs = jj*w + i;
            const v = data[row + i];
            const a = cx.a[i];
            const i0 = cx.k0[i];
            const i1 = cx.k1[i];
            const bg = (1 - b)*((1 - a)*B[r0 + i0] + a*B[r0 + i1]) + b*((1 - a)*B[r1 + i0] + a*B[r1 + i1]);
            usable[q] = (v !== 0 && isFinite( v ) && gu[ru + cx.cell[i]]) ? 1 : 0;
            y[q] = v - env.latticeAmount*lat[qs] - ((gho !== null) ? env.ghostAmount*gho[qs] : 0) - bg;
         }
      }
   }
   return { tile, y, usable };
}

/*
 * The pupil coordinates of a reflection's pixels on a box of scale 1 (D206;
 * design 7.33, "For the build: memory"): MLRReflPupilCoords()'s, in typed
 * arrays over row strips of about 1 Mpx, never a Map of cells. A lattice
 * disc's come from the renderer in capture mode on a filled disc of reach x
 * its radius (per pixel the copy it lies deepest in); a ghost's are about
 * its nearest centre. Calls fn( s0, rows, rho, phi ) per strip (rho
 * Infinity where the disc does not reach; the arrays are reused).
 */
function MLRReflFineCoords( tile, rz, reach, beat, fn )
{
   const w = tile.width;
   const h = tile.height;
   const rows = Math.max( 1, Math.min( h, Math.floor( MLR_REFL_FINE_STRIP_PX/w ) ) );
   const rho = new Float64Array( rows*w );
   const phi = new Float64Array( rows*w );
   const disc = rz.kind === "disc";
   let cap = null;
   let k = 1;
   let al = null;
   let align = null;
   let buf = null;
   if ( disc )
   {
      const L = rz.lattice;
      cap = MLRLatticeGeometry( Object.assign( {}, L, {
         discRadius: L.discRadius*reach, epsilon: 0, vanes: null, interior: null, edgeWidth: 1, holeEdgeWidth: -1, edgeTail: 0,
         edgeTailLength: 0, gradient: 0, gradients: null } ) );
      k = cap.latticeNA/rz.geometry.latticeNA;
      al = MLRAlignOf( rz.geometry, rz.m, rz.n );
      align = (al !== null) ? { outer: al.outer, hole: al.hole, eps: rz.geometry.epsilon } : null;
      buf = MLRNewCaptureBuffers( rows*w );
   }
   for ( let s0 = 0; s0 < h; s0 += rows )
   {
      beat();
      const sh = Math.min( rows, h - s0 );
      rho.fill( Infinity, 0, sh*w );
      if ( disc )
      {
         const strip = MLRNewTile( tile.x0, tile.y0 + s0, w, sh, 1 );
         for ( const cp of rz.copies )
         {
            const star = Object.assign( {}, cp.star, { x: cp.star.x + rz.dx + ((al !== null) ? al.tx : 0),
                                                       y: cp.star.y + rz.dy + ((al !== null) ? al.ty : 0) } );
            const cells = MLRInteriorOrderCells( strip, { geometry: cap, star }, rz.m, rz.n, buf );
            for ( let t = 0; t < cells.q.length; ++t )
            {
               const c = cells.ct[t]*rz.dirX - cells.st[t]*rz.dirY;
               const s = cells.st[t]*rz.dirX + cells.ct[t]*rz.dirY;
               let r = cells.rho[t]*k;
               if ( align !== null )
                  r *= MLRAlignFactor( align, r*c, r*s, 1 );
               const q = cells.q[t];
               if ( r < rho[q] )
               {
                  rho[q] = r;
                  phi[q] = Math.atan2( s, c );
               }
            }
         }
      }
      else
      {
         const R = rz.R;
         const centres = rz.centres;
         for ( let jj = 0; jj < sh; ++jj )
         {
            const yy = tile.y0 + s0 + jj;
            for ( let i = 0; i < w; ++i )
            {
               const xx = tile.x0 + i;
               let best = Infinity;
               let bc = centres[0];
               for ( const c of centres )
               {
                  const d = Math.hypot( xx - c.x, yy - c.y );
                  if ( d < best )
                  {
                     best = d;
                     bc = c;
                  }
               }
               rho[jj*w + i] = best/R;
               phi[jj*w + i] = Math.atan2( yy - bc.y, xx - bc.x );
            }
         }
      }
      fn( s0, sh, rho, phi );
   }
}

/*
 * The frame of one reflection's edge measure on its box (D206):
 * MLRReflEdgeFrame()'s zones, sectors and rings (2 px at scale 1) over the
 * pupil coordinates of MLRReflFineCoords(), the pixels of every bin held in
 * one Int32Array, a bin needing 30 usable pixels. tile: the box; usable:
 * its usable pixels; rz: the reflection with no edge value of its own;
 * beat: the heartbeat. Returns MLRReflEdgeFrame()'s record, with fine true.
 */
function MLRReflFineFrame( tile, usable, rz, beat )
{
   const w = tile.width;
   const N = w*tile.height;
   const L = MLRReflEdgeZones( rz, tile.scale );
   const R = L.R;
   const dr = L.dr;
   const S = L.S;
   const zones = L.zones;
   const nb = L.nb;
   const m0 = MLRReflModel( tile, rz, [ 0, 0 ], 1, false );
   beat();
   const M0 = m0.values;
   const bin = new Int32Array( N ).fill( -1 );
   const count = new Int32Array( nb );
   const body = [];
   // the pixels of MLRReflCells( tile, rz, m0, 0.3 ): out to 1.4 R, those
   // lit or within 1.3 R
   MLRReflFineCoords( tile, rz, 1.4, beat, ( s0, sh, rho, phi ) =>
   {
      const base = s0*w;
      for ( let t = 0; t < sh*w; ++t )
      {
         const p = rho[t];
         if ( !(p < Infinity) )
            continue;
         const Q = base + t;
         if ( !(M0[Q] > 0) && p > 1.3 )
            continue;
         if ( p > 0.8 && p < 0.9 )
            body.push( M0[Q] );
         if ( !usable[Q] )
            continue;
         for ( const z of zones )
            if ( p >= z.lo && p < z.hi )
            {
               let th = phi[t];
               if ( th < 0 )
                  th += 2*Math.PI;
               const s = Math.min( S - 1, Math.floor( th/(2*Math.PI)*S ) );
               const r = Math.min( z.nr - 1, Math.floor( (p - z.lo)/dr ) );
               bin[Q] = z.base + s*z.nr + r;
            }
         if ( bin[Q] >= 0 )
            ++count[bin[Q]];
      }
   } );
   const start = new Int32Array( nb + 1 );
   let most = 0;
   for ( let k = 0; k < nb; ++k )
   {
      start[k + 1] = start[k] + count[k];
      most = Math.max( most, count[k] );
   }
   const flat = new Int32Array( start[nb] );
   const fill = Int32Array.from( start.subarray( 0, nb ) );
   for ( let Q = 0; Q < N; ++Q )
      if ( bin[Q] >= 0 )
         flat[fill[bin[Q]]++] = Q;
   const ew = (rz.edgeWidth > 0) ? rz.edgeWidth : 0;
   return { R, eps: L.eps, Z: L.Z, dr, drPx: L.drPx, S, zones, nb, start, flat, bad: new Uint8Array( nb ), m0,
            height: (body.length > 0) ? MLRMedian( body ) : NaN,
            lineReach: Math.max( MLR_REFL_EDGES_LINE_WIDTHS*Math.hypot( ew, tile.scale )/R, 1.5*dr ),
            scratch: new Float64Array( Math.max( 1, most ) ), binMin: MLR_REFL_FINE_BIN_PX, fine: true };
}

/*
 * The data's table of a frame on the full image (D195, D206) from yFlat,
 * the leftover at the frame's pixels in the frame's own order (fr.flat), so
 * that the box's leftover need not be held: each bin's median of y + (P -
 * M) (P and M models on the box, or both null).
 */
function MLRReflFineData( fr, yFlat, P, M )
{
   const out = new Float64Array( fr.nb );
   for ( let k = 0; k < fr.nb; ++k )
   {
      const a = fr.start[k];
      const n = fr.start[k + 1] - a;
      if ( n < fr.binMin )
         continue;
      const v = fr.scratch.subarray( 0, n );
      for ( let i = 0; i < n; ++i )
         v[i] = (P !== null) ? yFlat[a + i] + (P[fr.flat[a + i]] - M[fr.flat[a + i]]) : yFlat[a + i];
      out[k] = MLRMedianInPlace( v );
   }
   return out;
}

/*
 * The edge measure of one reflection on its box (D206 to D208): the box
 * and its leftover (MLRReflFineBox()), MLRReflEdgeMeasure() on it with the
 * place carried into the second round, and what the rule needs besides:
 * the amount drawn now; whether the amount and the place are open (above
 * the contrast limit, neither they nor the edge group set by hand, the
 * amount not suggested in this run; below it the place only where Analyse
 * suggested it in the run, D199); the amount fitted on each edge alone.
 * Only the frame's pixels and their leftover are kept (yFlat). env:
 * MLRReflFineAnalysis()'s; rd, rz, drawn, entry: as MLRReflEdgeAnalysis()
 * has them; label: the heartbeat's. Returns the record (fine true).
 */
function MLRReflFineMeasure( env, rr, rd, rz, drawn, entry, label )
{
   const ctx = env.ctx;
   const beat = () => MLRHeartbeat( label );
   const e0 = MLRAdjustReflection( ctx.a, rr.sourceId, rr.key );
   const Hand = g => MLRReflByHand( e0, g );
   const onNebula = rr.row.scores.contrast > env.contrastMax;
   const rect = (rr.row.verdict === "clipped" || !(rr.cellsLit >= MLR_REFL_MIN_CELLS)) ? null :
                MLRReflFineRect( rd, env.width, env.height );
   let rec;
   if ( rect === null )
      rec = { state: "clipped", renders: 0, open: false, can: [], sectors: { outer: 0, hole: 0 }, screened: 0, rounds: 0,
              promising: false, keep: [], why: {} };
   else
   {
      const box = MLRReflFineBox( env, rect, beat );
      // (tests: options.debug.fineBoxes, an array, receives each box, the
      // grid's background and the adjust the leftover was made with)
      if ( env.debug !== null && Array.isArray( env.debug.fineBoxes ) )
         env.debug.fineBoxes.push( { key: rr.key, rect, y: box.y, usable: box.usable, B: env.B, grid: env.grid, gridUsable: env.usable,
                                     adjust: ctx.left.applied.adjust } );
      rec = MLRReflEdgeMeasure( { tile: box.tile, usable: box.usable, fine: true, beat }, rr, rd, rz, drawn, box.y, true );
      rec.box = { x0: rect.x0, y0: rect.y0, w: rect.w, h: rect.h, tile: box.tile };
      if ( rec.fr !== undefined )
      {
         if ( rec.state === "measured" )
         {
            const fr = rec.fr;
            rec.yFlat = new Float64Array( fr.flat.length );
            for ( let i = 0; i < fr.flat.length; ++i )
               rec.yFlat[i] = box.y[fr.flat[i]];
            fr.m0 = null;
         }
         else
            rec.fr = null;
      }
   }
   rec.fine = true;
   rec.onNebula = onNebula;
   rec.amountNow = (entry !== null && entry !== undefined && typeof entry.amount === "number") ? entry.amount : 1;
   const row = rr.row;
   const builtPlace = row.suggestion !== null && row.suggestion.nudge !== undefined;
   const builtAmount = row.suggestion !== null && row.suggestion.amount !== undefined;
   rec.amountClosed = Hand( "edges" ) ? "edges by hand" : (Hand( "amount" ) ? "by hand" :
                      (!onNebula ? "contrast" : (builtAmount ? "suggested" : null)));
   rec.placeClosed = Hand( "edges" ) ? "edges by hand" : (Hand( "nudge" ) ? "by hand" : ((!onNebula && !builtPlace) ? "contrast" : null));
   rec.amountOpen = rec.amountClosed === null;
   rec.placeOpen = rec.placeClosed === null;
   // the amount on each edge alone (D211: where the two differ, a slope
   // across the annulus)
   if ( rec.state === "measured" && rec.layout.length > 1 && rec.can.indexOf( 5 ) >= 0 )
   {
      rec.amountBy = [];
      for ( let z = 0; z < 2; ++z )
      {
         const act = rec.can.filter( k => (z === 0) ? (k !== 3 && k !== 4) : (k >= 2) );
         const lay = [ rec.layout[z] ];
         const fz = (lay[0].used >= MLR_REFL_EDGES_MIN_SECTORS) ? MLRReflEdgeFit( rec.fr, lay, rec.Yat, rec.B, act ) : null;
         rec.amountBy.push( (fz !== null) ? [ fz.x[5], fz.sigma[5] ] : null );
      }
   }
   return rec;
}

/*
 * The rule (D197, D208) for a record of the full image, its ruleFloor
 * made: the four edge values as D197 (3 floors, a pair 4); the place where
 * it is open, at 5 floors on its length above the contrast limit and 4
 * below (D199), 0.5 px, at most 0.05 R; the amount where it is open, at 4
 * floors and a change of 0.10, whether or not another value is promising.
 * Sets r.why and r.keep.
 */
function MLRReflFineRule( r )
{
   const Can = k => r.can.indexOf( k ) >= 0;
   const x = r.x;
   const fl = r.ruleFloor;
   const Test = ( sg, value, floor, least, most ) =>
   {
      if ( !(floor < Infinity) )
         return "uncertain";
      if ( Math.abs( value ) > most + sg*floor )
         return "range";
      if ( Math.abs( value ) < sg*floor )
         return "within";
      if ( Math.abs( value ) < least )
         return "step";
      return "kept";
   };
   if ( r.promising )
   {
      if ( Can( 0 ) )
      {
         r.why.rim = Test( MLR_REFL_SIGMA, x[0], fl[0], MLR_REFL_MIN_RIM, MLR_REFLECTION_FIELDS.rim[1] );
         r.why.edge = Test( MLR_REFL_SIGMA, x[1], fl[1], MLR_REFL_MIN_EDGE, MLR_REFL_EDGE_MOST );
      }
      r.why.soft = !(fl[2] < Infinity) ? "uncertain" : ((x[2] < MLR_REFL_SIGMA*fl[2]) ? "within" :
                   ((Math.sqrt( Math.max( 0, x[2] ) ) < MLR_REFL_MIN_SOFT) ? "step" : "kept"));
      if ( Can( 3 ) )
         r.why.hole = Test( MLR_REFL_EDGES_PAIR_SIGMA, Math.hypot( x[3], x[4] ), Math.max( fl[3], fl[4] ), MLR_REFL_MIN_HOLE,
                            MLR_REFLECTION_HOLE_MAX );
      if ( r.placeOpen && Can( 6 ) )
         r.why.place = Test( r.onNebula ? MLR_REFL_FINE_PLACE_SIGMA : MLR_REFL_EDGES_PAIR_SIGMA, Math.hypot( x[6], x[7] ),
                             Math.max( fl[6], fl[7] ), MLR_REFL_MIN_NUDGE, MLR_REFL_MAX_NUDGE*r.fr.R );
   }
   else
   {
      if ( Can( 0 ) )
         r.why.rim = r.why.edge = "within";
      r.why.soft = "within";
      if ( Can( 3 ) )
         r.why.hole = "within";
      if ( r.placeOpen && Can( 6 ) )
         r.why.place = "within";
   }
   // the amount: x[5] is the change as a share of the amount drawn
   if ( r.amountOpen && Can( 5 ) )
      r.why.amount = !(fl[5] < Infinity) ? "uncertain" : ((Math.abs( x[5] ) < MLR_REFL_FINE_AMOUNT_SIGMA*fl[5]) ? "within" :
                     ((Math.abs( r.amountNow*x[5] ) < MLR_REFL_MIN_AMOUNT) ? "step" : "kept"));
   if ( r.why.rim === "kept" )
      r.keep.push( 0 );
   if ( r.why.edge === "kept" )
      r.keep.push( 1 );
   if ( r.why.soft === "kept" )
      r.keep.push( 2 );
   if ( r.why.hole === "kept" )
      r.keep.push( 3, 4 );
   if ( r.why.amount === "kept" )
      r.keep.push( 5 );
   if ( r.why.place === "kept" )
      r.keep.push( 6, 7 );
}

/*
 * The check as drawn on the full image (D209) of a record whose rule kept
 * values: the kept set fitted again and rounded (the amount to 0.01 within
 * its control's range), the reflection drawn with it by the renderer on the
 * box, and the box's lines against those now: their power must fall by 15
 * % and no line rise by more than 1 point; at a contrast of at most 1 the
 * body, edge and vane scores on the grid, with the reflection drawn there
 * too, not by more than 1 point; above it the lines decide alone (question
 * 102; options.debug.fineNebulaScores reads them there too). On a failure
 * each value (the amount and the place each one) is left out in turn, then
 * each is tried alone, and the passing set of the least power is taken.
 * Sets on rec: suggested ({ rim, edge, soft, hx, hy, mx, my }, the values
 * under their least at 0; a place alone is dropped at a contrast of at
 * most 1, D199), suggestedAmount (or null), asked, askedAmount, now,
 * after, gain, tried, refused.
 */
function MLRReflFineCheck( env, rr, rec, p )
{
   rec.suggested = null;
   rec.suggestedAmount = null;
   rec.refused = false;
   rec.tried = [];
   if ( rec.state !== "measured" || rec.keep.length === 0 )
      return rec;
   const ctx = env.ctx;
   const beat = () => MLRHeartbeat( p.label );
   const g = ctx.tile;
   const Wg = g.width;
   const fr = rec.fr;
   const box = rec.box.tile;
   const y2 = ctx.left.y2;
   const debug = env.debug;
   beat();
   const Mnow = MLRReflModel( box, p.rd, [ 0, 0 ], 1, false );
   ++rec.renders;
   const scores = !rec.onNebula || env.nebulaScores;
   const Scores = ( item, model, yv ) =>
   {
      const cells = MLRReflCells( g, item, model, 0 );
      const z = MLRReflZoneScores( item, cells, yv, ctx.usable, ctx.floor, rr.meanM );
      z.vane = (item.kind === "disc") ? MLRReflVaneZoneScore( item, cells, yv, ctx.usable, ctx.floor, rr.meanM ) : NaN;
      return z;
   };
   let MnowG = null;
   let scoresNow = null;
   if ( scores )
   {
      MnowG = MLRReflModel( g, p.rd, [ 0, 0 ], 1, false );
      ++rec.renders;
      scoresNow = Scores( p.rd, MnowG, y2 );
      if ( env.ys === null )
         env.ys = Float64Array.from( y2 );
   }
   const linesNow = MLRReflEdgeLines( fr, rec.layout, MLRReflFineData( fr, rec.yFlat, null, null ) );
   rec.now = linesNow;
   const Rise = ( a, b ) => (a === a && b === b) ? b - a : 0;
   const Try = keep =>
   {
      beat();
      const x = MLRReflEdgeRefit( rec, keep );
      if ( x === null )
         return null;
      let v = MLRReflEdgeRounded( MLRReflEdgeNamed( x ) );
      // (tests: options.debug.edgeValues( key, names, v ), as the grid's)
      if ( debug !== null && typeof debug.edgeValues === "function" )
         v = debug.edgeValues( rr.key, keep.map( k => MLR_REFL_EDGES_NAMES[k] ), v );
      let amount = rec.amountNow;
      if ( keep.indexOf( 5 ) >= 0 )
         amount = Math.max( MLR_REFLECTION_FIELDS.amount[0], Math.min( MLR_REFLECTION_FIELDS.amount[1],
                                                                        +(Math.round( 100*rec.amountNow*(1 + x[5]) )/100).toFixed( 2 ) ) );
      const item = MLRReflEdgeItem( p.rz, v );
      if ( amount !== rec.amountNow && rec.amountNow > 0 )
         item.weight = p.rz.weight*amount/rec.amountNow;
      const M = MLRReflModel( box, item, [ 0, 0 ], 1, false );
      ++rec.renders;
      const lines = MLRReflEdgeLines( fr, rec.layout, MLRReflFineData( fr, rec.yFlat, Mnow.values, M.values ) );
      let scoreRise = NaN;
      if ( scores )
      {
         const MG = MLRReflModel( g, item, [ 0, 0 ], 1, false );
         ++rec.renders;
         const ys = env.ys;
         const ranges = MG.ranges.concat( MnowG.ranges );
         for ( const r of ranges )
            for ( let j = r.j0; j <= r.j1; ++j )
               for ( let i = r.i0; i <= r.i1; ++i )
               {
                  const q = j*Wg + i;
                  ys[q] = y2[q] + (MnowG.values[q] - MG.values[q]);
               }
         const sc = Scores( item, MG, ys );
         for ( const r of ranges )
            for ( let j = r.j0; j <= r.j1; ++j )
               for ( let i = r.i0; i <= r.i1; ++i )
                  ys[j*Wg + i] = y2[j*Wg + i];
         scoreRise = Math.max( Rise( scoresNow.body, sc.body ), Rise( scoresNow.edge, sc.edge ), Rise( scoresNow.vane, sc.vane ) );
      }
      const lineRise = Math.max( Rise( linesNow.outer.ring, lines.outer.ring ), Rise( linesNow.outer.oneSided, lines.outer.oneSided ),
                                 (lines.hole !== undefined) ? Rise( linesNow.hole.ring, lines.hole.ring ) : 0,
                                 (lines.hole !== undefined) ? Rise( linesNow.hole.oneSided, lines.hole.oneSided ) : 0 );
      const gain = (linesNow.power > 0) ? 1 - lines.power/linesNow.power : 0;
      const t = { keep, v, amount, lines, lineRise, scoreRise, gain,
                  pass: gain >= MLR_REFL_EDGES_LINE_GAIN && lineRise <= MLR_REFL_EDGES_LINE_RISE &&
                        (!scores || scoreRise <= MLR_REFL_CHECK_RISE) };
      rec.tried.push( { keep: keep.filter( k => k !== 4 && k !== 7 ).map( k => MLR_REFL_EDGES_NAMES[k].replace( /X$/, "" ) ),
                        gain, lineRise, scoreRise, pass: t.pass } );
      return t;
   };
   // the sets: the values as groups (Hole moved, the amount and the place
   // each one)
   const Groups = keep =>
   {
      const out = [];
      for ( const k of [ 0, 1, 2 ] )
         if ( keep.indexOf( k ) >= 0 )
            out.push( [ k ] );
      if ( keep.indexOf( 3 ) >= 0 )
         out.push( [ 3, 4 ] );
      if ( keep.indexOf( 5 ) >= 0 )
         out.push( [ 5 ] );
      if ( keep.indexOf( 6 ) >= 0 )
         out.push( [ 6, 7 ] );
      return out;
   };
   const first = Try( rec.keep );
   rec.asked = (first !== null) ? first.v : null;
   rec.askedAmount = (first !== null && rec.keep.indexOf( 5 ) >= 0) ? first.amount : null;
   let best = (first !== null && first.pass) ? first : null;
   if ( best === null )
   {
      const groups = Groups( rec.keep );
      const sets = [];
      if ( groups.length > 2 )
         for ( const q of groups )
            sets.push( rec.keep.filter( k => q.indexOf( k ) < 0 ) );
      if ( groups.length > 1 )
         for ( const q of groups )
            sets.push( q );
      for ( const keep of sets )
      {
         const t = Try( keep );
         if ( t !== null && t.pass && (best === null || t.lines.power < best.lines.power) )
            best = t;
      }
   }
   const Name = k => [ "rim", "edge", "soft", "hole", "hole", "amount", "place", "place" ][k];
   if ( best === null )
   {
      rec.refused = true;
      for ( const k of Object.keys( rec.why ) )
         if ( rec.why[k] === "kept" )
            rec.why[k] = "drawn";
      return rec;
   }
   // a value the rule kept that the set taken does not hold
   for ( const k of rec.keep )
      if ( best.keep.indexOf( k ) < 0 && rec.why[Name( k )] === "kept" )
         rec.why[Name( k )] = "drawn";
   // the least values once more, on the values as fitted for the set taken
   const v = best.v;
   const Has = k => best.keep.indexOf( k ) >= 0;
   const hole = Has( 3 ) && Math.hypot( v.hx, v.hy ) >= MLR_REFL_MIN_HOLE;
   let place = Has( 6 ) && Math.hypot( v.mx, v.my ) >= MLR_REFL_MIN_NUDGE;
   const out = { rim: (Has( 0 ) && Math.abs( v.rim ) >= MLR_REFL_MIN_RIM) ? v.rim : 0,
                 edge: (Has( 1 ) && Math.abs( v.edge ) >= MLR_REFL_MIN_EDGE) ? v.edge : 0,
                 soft: (Has( 2 ) && v.soft >= MLR_REFL_MIN_SOFT) ? v.soft : 0,
                 hx: hole ? v.hx : 0, hy: hole ? v.hy : 0, mx: place ? v.mx : 0, my: place ? v.my : 0 };
   const four = out.rim !== 0 || out.edge !== 0 || out.soft !== 0 || out.hx !== 0 || out.hy !== 0;
   // D199: at a contrast of at most 1 the place is revised with the edge
   // values only
   if ( place && !four && !rec.onNebula )
   {
      out.mx = out.my = 0;
      place = false;
   }
   const amount = (Has( 5 ) && Math.abs( best.amount - rec.amountNow ) >= MLR_REFL_MIN_AMOUNT) ? best.amount : null;
   for ( const [ k, set ] of [ [ 0, out.rim !== 0 ], [ 1, out.edge !== 0 ], [ 2, out.soft !== 0 ], [ 3, hole ], [ 5, amount !== null ],
                               [ 6, place ] ] )
      if ( Has( k ) && !set && rec.why[Name( k )] === "kept" )
         rec.why[Name( k )] = "step";
   if ( !four && !place && amount === null )
      return rec;
   rec.suggested = out;
   rec.suggestedAmount = amount;
   rec.after = best.lines;
   rec.gain = best.gain;
   return rec;
}

/*
 * The estimate of the fine pass (D210): the boxes' pixels of the
 * reflections it would measure (not clipped, with their lit cells), times
 * rate (seconds per megapixel). Returns { seconds, mpx, reflections }.
 */
function MLRReflFineEstimate( ctx, image, rate )
{
   const left = ctx.left;
   let px = 0;
   let count = 0;
   for ( const rr of ctx.items )
   {
      if ( rr.row.verdict === "clipped" || !(rr.cellsLit >= MLR_REFL_MIN_CELLS) )
         continue;
      const rect = MLRReflFineRect( left.twins.has( rr ) ? left.twins.get( rr ) : rr, image.width, image.height );
      if ( rect === null )
         continue;
      px += rect.w*rect.h;
      ++count;
   }
   return { seconds: px/1e6*rate, mpx: px/1e6, reflections: count };
}

/*
 * Whether the edge step runs on the full image (D210): null when it cannot
 * or may not (options.fineEdges false; no image handed over, or not the
 * size of the pipeline's); else { run (fineEdges true, or "auto" with the
 * estimate at most 60 s; never with "offer", the dialog's since question
 * 100's answer, D226: the grid's step runs and Analyse finely is offered),
 * image, rate (options.fineSecondsPerMpx, else 0.9),
 * estimate (MLRReflFineEstimate()), clock (options.clock, a function giving
 * seconds, for the summary's time; or null) }.
 */
function MLRReflFineChoice( ctx, options )
{
   const mode = MLROption( options, "fineEdges", "auto" );
   const image = MLROption( options, "image", null );
   if ( mode === false || image === null || !Array.isArray( image.channels ) || image.channels[ctx.ref] === undefined ||
        image.width !== ctx.maps.fullWidth || image.height !== ctx.maps.fullHeight )
      return null;
   const rate = MLROption( options, "fineSecondsPerMpx", MLR_REFL_FINE_S_PER_MPX );
   const estimate = MLRReflFineEstimate( ctx, image, rate );
   const clock = MLROption( options, "clock", null );
   return { run: mode === true || (mode !== "offer" && estimate.seconds <= MLR_REFL_FINE_AUTO_S), image, rate, estimate,
            clock: (typeof clock === "function") ? clock : null };
}

/*
 * The fine pass not run ("auto" above 60 s, D210; "offer", D226): the
 * analysis's fine record and the summary's line that offers it.
 */
function MLRReflFineOffer( analysis, fine )
{
   analysis.fine = { ran: false, estimate: fine.estimate.seconds, mpx: fine.estimate.mpx, reflections: fine.estimate.reflections,
                     rate: fine.rate };
   if ( fine.estimate.reflections > 0 )
      analysis.summary.push( "The finer measurement would take about " + Math.round( fine.estimate.seconds ) + " s: Analyse finely." );
}

/*
 * The edge values of an analysis measured on the full image (design 7.33;
 * D205 to D212), in MLRReflEdgeAnalysis()'s place: every lattice disc with
 * its lit cells and every removed ghost measured on its box (D206), one box
 * held at a time; the rule per lattice (a ghost alone) with the amount and
 * the place (D208); each kept set checked as drawn on the box (D209); each
 * row given its edgesMeasured and, where a set passed, the four as its
 * edges suggestion, the amount as its amount and the place as its nudge,
 * each marked "edge lines" (D211; a nudge suggested before keeps its
 * mark). The summary gets its line and the analysis its fine record. ctx:
 * MLRReflEdgeAnalysis()'s; fine: MLRReflFineChoice()'s; B: the analysis's
 * background on the grid. Returns true when a row's suggestion changed.
 */
function MLRReflFineAnalysis( ctx, fine, B )
{
   const t0 = (fine.clock !== null) ? fine.clock() : 0;
   const items = ctx.items;
   const left = ctx.left;
   const applied = left.applied.adjust;
   const debug = (ctx.debug !== undefined) ? ctx.debug : null;
   const Twin = rr => left.twins.has( rr ) ? left.twins.get( rr ) : rr;
   const plan = MLRRemovalPlan( ctx.result.lattices, ctx.maps.fullWidth, ctx.maps.fullHeight, ctx.maps.mean.length,
                                { sources: ctx.result.sources, adjust: applied, measuring: true } );
   const env = { ctx, debug, data: fine.image.channels[ctx.ref], width: fine.image.width, height: fine.image.height, plan,
                 ref: ctx.ref, latticeAmount: applied.latticeAmount, ghostAmount: applied.ghostAmount, grid: ctx.tile, B,
                 usable: ctx.usable, ys: null,
                 // (tests: options.debug.fineContrastMax moves the limit, and
                 // options.debug.fineNebulaScores reads the scores above it)
                 contrastMax: (debug !== null && typeof debug.fineContrastMax === "number") ? debug.fineContrastMax :
                              MLR_REFL_CONTRAST_MAX,
                 nebulaScores: debug !== null && debug.fineNebulaScores === true };
   const Current = e => (e !== null) ? { rim: e.rim, edge: e.edge, soft: e.soft, hx: e.hole[0], hy: e.hole[1] } :
                                       { rim: 0, edge: 0, soft: 0, hx: 0, hy: 0 };
   const ZeroGhost = MLRReflZeroGhosts( ctx );
   const Measurable = rr => rr.row.verdict !== "clipped" && rr.cellsLit >= MLR_REFL_MIN_CELLS;
   const measurable = items.filter( Measurable ).length;
   const recs = new Map();
   const parts = new Map();
   let k = 0;
   for ( const rr of items )
   {
      if ( Measurable( rr ) )
         ++k;
      const label = "Measuring edges on the full image: reflection " + Math.max( 1, k ) + " of " + measurable;
      MLRHeartbeat( label );
      const rd = Twin( rr );
      const entry = MLRAdjustReflection( applied, rr.sourceId, rr.key );
      const terms = MLRAdjustReflectionTerms( entry );
      const drawn = terms !== null && terms !== undefined && terms.edges === true;
      let rz = rd;
      if ( rd.kind === "disc" )
      {
         // (the grid's pupil coordinates, for the scores: shared)
         if ( rd.coords === undefined )
            rd.coords = {};
         rz = Object.assign( {}, rd, { edges: MLRReflEdgesByHand( rd.edges ) } );
      }
      else if ( drawn )
         rz = ZeroGhost( rr );
      recs.set( rr, MLRReflFineMeasure( env, rr, rd, rz, drawn, entry, label ) );
      parts.set( rr, { rd, rz, entry, label, current: Current( entry ) } );
   }
   // D197, D208: the rule, per lattice; a ghost alone (D201)
   const groups = new Map();
   for ( const rr of items )
   {
      const key = (rr.kind === "disc") ? rr.lattice : rr;
      if ( !groups.has( key ) )
         groups.set( key, [] );
      groups.get( key ).push( recs.get( rr ) );
   }
   for ( const list of groups.values() )
      MLRReflEdgeRule( list );
   // D209: the check as drawn; D211: the books
   let measured = 0;
   let suggested = 0;
   let changed = false;
   for ( const rr of items )
   {
      const rec = recs.get( rr );
      const p = parts.get( rr );
      if ( rec.state === "measured" )
         ++measured;
      MLRReflFineCheck( env, rr, rec, p );
      const s = rec.suggested;
      if ( s !== null )
      {
         // D197: the four as drawn now are not suggested again; the amount
         // and the place stay (a place alone only above the contrast limit)
         const d = p.current;
         const four = s.rim !== 0 || s.edge !== 0 || s.soft !== 0 || s.hx !== 0 || s.hy !== 0;
         if ( four && Math.abs( s.rim - d.rim ) < MLR_REFL_MIN_RIM && Math.abs( s.edge - d.edge ) < MLR_REFL_MIN_EDGE &&
              Math.abs( s.soft - d.soft ) < MLR_REFL_MIN_SOFT && Math.hypot( s.hx - d.hx, s.hy - d.hy ) < MLR_REFL_MIN_HOLE )
         {
            rec.same = true;
            s.rim = s.edge = s.soft = s.hx = s.hy = 0;
            if ( !rec.onNebula )
               s.mx = s.my = 0;
            if ( s.mx === 0 && s.my === 0 && rec.suggestedAmount === null )
               rec.suggested = null;
         }
      }
      const row = rr.row;
      row.edgesMeasured = MLRReflEdgeRecord( rec, p.current );
      // one box at a time: what the check needed is let go
      rec.fr = rec.yFlat = rec.B = rec.Yat = rec.layout = null;
      if ( rec.suggested === null )
         continue;
      const st = ctx.State( rr );
      const four = s.rim !== 0 || s.edge !== 0 || s.soft !== 0 || s.hx !== 0 || s.hy !== 0;
      if ( four )
      {
         // D202: the four as one group, those not asked for at 0
         const sug = { rim: s.rim, edge: s.edge, soft: s.soft, hole: [ s.hx, s.hy ] };
         row.suggestion = Object.assign( (row.suggestion !== null) ? row.suggestion : {}, sug );
         row.marks.edges = "edge lines";
         Object.assign( st.sug, sug );
      }
      if ( rec.suggestedAmount !== null )
      {
         row.suggestion = Object.assign( (row.suggestion !== null) ? row.suggestion : {}, { amount: rec.suggestedAmount } );
         row.marks.amount = "edge lines";
         st.sug.amount = rec.suggestedAmount;
      }
      if ( s.mx !== 0 || s.my !== 0 )
      {
         // the place as Analyse leaves it, moved
         const base = (p.entry !== null && p.entry !== undefined) ? p.entry.nudge : [ 0, 0 ];
         const nudge = [ +(base[0] + s.mx).toFixed( 3 ), +(base[1] + s.my).toFixed( 3 ) ];
         row.suggestion = Object.assign( (row.suggestion !== null) ? row.suggestion : {}, { nudge } );
         if ( row.marks.nudge === undefined )
            row.marks.nudge = "edge lines";
         st.sug.nudge = nudge;
      }
      if ( rec.onNebula && (rec.suggestedAmount !== null || s.mx !== 0 || s.my !== 0) )
         st.fineNebula = true;
      ctx.Verdict( rr, st );
      ++suggested;
      changed = true;
   }
   const seconds = (fine.clock !== null) ? fine.clock() - t0 : null;
   ctx.analysis.summary.push( "Edges: measured on the full image on " + measured + " of " + items.length + " reflections" +
                              ((seconds !== null) ? " in " + seconds.toFixed( 1 ) + " s" : "") + ", " +
                              ((suggested > 0) ? suggested + " suggested." : "none suggested.") );
   ctx.analysis.fine = { ran: true, estimate: fine.estimate.seconds, mpx: fine.estimate.mpx, reflections: fine.estimate.reflections,
                         rate: fine.rate, seconds, measured, suggested };
   return changed;
}

/*
 * The reflections the removal draws, as analysis items: lattice orders of
 * the plan (classes with an amplitude) and removed ghosts.
 */
function MLRReflItems( plan, result, adjust, ref )
{
   const items = [];
   const latticeAmount = (adjust !== null && adjust !== undefined) ? adjust.latticeAmount : 1;
   const ghostAmount = (adjust !== null && adjust !== undefined) ? adjust.ghostAmount : 1;
   for ( const item of plan.items )
   {
      const L = item.lattice;
      const sourceId = L.sourceId;
      for ( let j = 0; j < item.classes.length; ++j )
      {
         const amp = item.amplitudes[ref][j];
         if ( !(amp > 0) )
            continue;
         for ( const [ m, n ] of item.classes[j].orders )
         {
            const key = MLRAdjustReflectionKey( L, m, n );
            const t = (item.reflections !== null && item.reflections !== undefined) ? item.reflections[m + "," + n] : undefined;
            // D368: one that is disabled is measured by nothing
            if ( t !== undefined && t.off === true )
               continue;
            // D296: a reflection drawn as a stack's donuts, with their lattice
            const stack = MLRItemStackOf( item, m, n );
            const geometry = (stack !== null) ? stack.geometry : item.geometry;
            const LD = (stack !== null) ? stack.lattice : L;
            const list = (stack !== null) ? stack.copies : item.copies;
            const copies = (list !== null && list !== undefined) ?
                           list.map( c => Object.assign( { star: c.star, weight: c.weight }, (c.geometry !== undefined) ? { geometry: c.geometry } : {} ) ) :
                           [ { star: item.star, weight: 1 } ];
            const u = MLROrderDirection( m, n, 1, 0, 0, item.geometry.phi );
            const len = Math.hypot( u.a, u.b );
            const centres = copies.map( c =>
            {
               const o = MLROrderDirection( m, n, item.geometry.s, c.star.a0 || 0, c.star.b0 || 0, (c.geometry !== undefined) ? c.geometry.phi : item.geometry.phi );
               const z = Math.sqrt( Math.max( 1e-9, 1 - o.a*o.a - o.b*o.b ) );
               return { x: c.star.x + item.geometry.K*o.a/z + ((t !== undefined) ? t.dx : 0),
                        y: c.star.y + item.geometry.K*o.b/z + ((t !== undefined) ? t.dy : 0) };
            } );
            items.push( { kind: "disc", sourceId, key, m, n, classKey: L.id + ":" + MLRInteriorTurnKey( m, n ), lattice: LD,
                          label: sourceId + " " + ((L.surface === 2) ? "b" : "") + "(" + m + "," + n + ")",
                          geometry, copies, stacked: stack !== null, R: LD.discRadius, eps: (LD.epsilon > 0) ? LD.epsilon : 0,
                          edgeWidth: (geometry.edgeWidth > 0) ? geometry.edgeWidth : 0, dirX: u.a/len, dirY: u.b/len,
                          weight: amp*latticeAmount*((t !== undefined) ? t.amount : 1),
                          // design 7.22 (D61): the disc as fitted, amount 1 and slope 0
                          weight0: amp*latticeAmount,
                          own0: (t !== undefined && (t.bowl !== 0 || t.axx !== 0 || t.axy !== 0)) ?
                                { sx: 0, sy: 0, bowl: t.bowl, axx: t.axx, axy: t.axy, epsilon: LD.epsilon || 0 } : null,
                          dx: (t !== undefined) ? t.dx : 0, dy: (t !== undefined) ? t.dy : 0,
                          own: (t !== undefined && t.shaped) ? { sx: t.sx, sy: t.sy, bowl: t.bowl, axx: t.axx, axy: t.axy,
                                                                 epsilon: LD.epsilon || 0 } : null,
                          // M11j (design 7.30, D161): its own vane value
                          vane: (t !== undefined && t.vane !== undefined) ? t.vane : 1,
                          // M11n (design 7.31): its edge values (the terms), or null
                          edges: (t !== undefined && t.edges === true) ? t : null,
                          centres } );
         }
      }
   }
   for ( const g of (plan.ghosts || []) )
   {
      const pc = g.perChannel[ref];
      if ( pc === undefined || pc.geometry === null || !(pc.amplitude > 0) )
         continue;
      const geo = pc.geometry;
      items.push( { kind: "ghost", sourceId: g.sourceId, key: MLRAdjustGhostKey( g.ghost ), classKey: null,
                    label: MLRAdjustGhostName( g.sourceId, MLRAdjustGhostKey( g.ghost ) ), geometry: geo, R: geo.R,
                    eps: (geo.epsilon > 0) ? geo.epsilon : 0, edgeWidth: geo.edgeWidth || 0, dirX: 1, dirY: 0,
                    weight: pc.amplitude*ghostAmount, dx: 0, dy: 0, own: null, copies: [], centres: [ { x: geo.cx, y: geo.cy } ] } );
   }
   return items;
}

/*
 * The analysis (design 7.20, D39; R18; the owner's ruling of 2026-11-30).
 * maps: the pipeline's maps; result: the pipeline result (sources,
 * lattices, located.skyModels); adjust: the controls as the preview shows
 * them; options: ref (the reference channel, 0). Pure: measures and
 * proposes, changes nothing. Returns an analysis (see the file header).
 */
function MLRAnalyseReflections( maps, result, adjust, options )
{
   const ref = MLROption( options, "ref", 0 );
   const positionAmount = MLROption( options, "positionAmount", "sector" );
   // options.debug (an object): per reflection, the cells counted (tests)
   const debug = MLROption( options, "debug", null );
   const debugRows = (debug !== null) ? (debug.rows = []) : null;
   const f = maps.factor;
   const W = maps.width;
   const H = maps.height;
   const n = W*H;
   const tile = MLRNewTile( 0, 0, W, H, f );
   const nc = maps.mean.length;
   const a = (adjust !== null && adjust !== undefined) ? adjust : MLRNewAdjust( {} );
   const analysis = { adjustKey: MLRAdjustToJSON( MLRAdjustWithoutFloor( a ) ), rows: [], summary: [] };
   if ( !(a.latticeAmount > 0) && !(a.ghostAmount > 0) )
   {
      analysis.summary.push( "The overall amounts are at 0 or below: there is no model to scale." );
      return analysis;
   }
   MLRHeartbeat( "analyse" );
   // D369: a ghost that Ghost correction leaves is measured round, not in
   const plan = MLRRemovalPlan( result.lattices, maps.fullWidth, maps.fullHeight, nc, { sources: result.sources, adjust: a, measuring: true } );
   const data = maps.mean[ref];
   // the current correction C, as the preview draws it
   const C = new Float64Array( n );
   const lat = MLRRenderLatticeLayer( plan, tile );
   const gho = MLRRenderGhostLayer( plan, tile );
   for ( let q = 0; q < n; ++q )
      C[q] = a.latticeAmount*lat[ref][q] + ((gho !== null) ? a.ghostAmount*gho[ref][q] : 0);
   // the background B, once, on I - C between the discs (R18: subtracted
   // before the sector fits)
   const usable = new Uint8Array( n );
   for ( let q = 0; q < n; ++q )
      usable[q] = (data[q] !== 0 && data[q] === data[q]) ? 1 : 0;
   // a registered image (R21 7.1): the cells within MLR_INTERIOR_BORDER_PX
   // of the frame or of the registration's zero fill hold part zeros, and
   // the interior fit leaves them out (on the OIII master they read body
   // scores of 59 to 173 % that are 11 to 21 % without them). With the
   // self-check below every suggestion it then gives lowers its reflection's
   // leftover; options.registrationBorder false keeps commit 6a5232c
   const flags = (result.imageFlags !== undefined && result.imageFlags !== null) ? result.imageFlags :
                 MLROption( options, "imageFlags", null );
   if ( MLROption( options, "registrationBorder", true ) === true && flags !== null &&
        (flags.registered === true || flags.warped === true) )
   {
      const g = Math.ceil( MLR_INTERIOR_BORDER_PX/f );
      const zero = new Uint8Array( n );
      for ( let q = 0; q < n; ++q )
         zero[q] = usable[q] ? 0 : 1;
      const near = MLRInteriorGrow( zero, W, H, g );
      for ( let j = 0; j < H; ++j )
         for ( let i = 0; i < W; ++i )
            if ( near[j*W + i] || i < g || j < g || i >= W - g || j >= H - g )
               usable[j*W + i] = 0;
   }
   const R0 = plan.items.reduce( ( m, it ) => Math.max( m, it.geometry.R0 || it.lattice.discRadius || 0 ), 0 );
   const foot = MLRInteriorGrow( C, W, H, Math.ceil( MLR_INTERIOR_FOOTPRINT_RADII*Math.max( R0, f )/f ) );
   // the star's halo of the ghost stage (its spline, not its polynomial)
   // first, so that the rings carry a small remainder (R18, as M10b's fit)
   const halo = new Float64Array( n );
   const halos = plan.halos.filter( h => h.halo !== null );
   if ( halos.length > 0 )
      for ( let j = 0; j < H; ++j )
      {
         const yy = MLRTileCentre( 0, j, f );
         for ( let i = 0; i < W; ++i )
         {
            const xx = MLRTileCentre( 0, i, f );
            let best = halos[0];
            let bestD = Infinity;
            for ( const h of halos )
            {
               const d = (xx - h.x)*(xx - h.x) + (yy - h.y)*(yy - h.y);
               if ( d < bestD )
               {
                  bestD = d;
                  best = h;
               }
            }
            halo[j*W + i] = MLRGhostHaloValue( best.halo, ref, xx, yy, false );
         }
      }
   const between = new Uint8Array( n );
   const residual = new Float64Array( n );
   for ( let q = 0; q < n; ++q )
   {
      between[q] = (usable[q] && !foot[q]) ? 1 : 0;
      residual[q] = data[q] - C[q] - halo[q];
   }
   const src = (plan.items.length > 0) ? plan.items[0].source :
               ((result.sources.length > 0) ? { x: result.sources[0].x, y: result.sources[0].y } :
                                              { x: maps.fullWidth/2, y: maps.fullHeight/2 } );
   const bg = MLRInteriorRingBackground( tile, residual, between, src, maps.fullWidth, maps.fullHeight );
   const B = new Float64Array( n );
   for ( let q = 0; q < n; ++q )
      B[q] = halo[q] + ((bg !== null) ? bg.values[q] : 0);
   const y = new Float64Array( n );
   for ( let q = 0; q < n; ++q )
      y[q] = data[q] - C[q] - B[q];
   // the noise floor: scatter of y between the discs
   const between2 = [];
   for ( let q = 0; q < n; q += 3 )
      if ( between[q] )
         between2.push( y[q] );
   const floor = (between2.length > 20) ? MLRMADSigma( between2 ) : 0;

   const every = MLRReflItems( plan, result, a, ref );
   const items = MLRAdjustGhostsLeft( a ) ? every.filter( q => q.kind !== "ghost" || !MLRAdjustReflectionOff( a, q.sourceId, q.key ) ) : every;
   // the capture buffers of MLRReflPupilCoords(), shared
   const buf = { E: new Float64Array( n ), R: new Float64Array( n ), C: new Float64Array( n ), S: new Float64Array( n ),
                 scratch: new Float32Array( n ) };
   for ( const rr of items )
      rr.buf = buf;
   // the self-check of every suggestion (owner's plan, 2026-12-01; R21
   // found suggestions that made their reflection worse): options.selfCheck
   // false keeps the analysis of commit 6a5232c
   const selfCheck = MLROption( options, "selfCheck", true ) !== false;
   // design 7.22 (D61, D64): the fine-structure estimator and the scores
   // against the reflection as fitted; "drawn" and false keep 6a5232c
   const fineStructure = MLROption( options, "fineStructure", true ) !== false;
   const scoreBase = MLROption( options, "scoreBase", "fitted" );
   const fineAgree = MLROption( options, "fineAgree", MLR_REFL_FINE_AGREE );
   const fineBox = MLROption( options, "fineBox", MLR_REFL_FINE_BOX_PX );
   // design 7.26 (D112): a class of exactly two measured discs judged as one
   // measurement; false keeps commit 609378a
   const pairRule = MLROption( options, "pairRule", true ) !== false;
   const SelfCheck = ( rr, suggestion ) => MLRReflSelfCheck( tile, maps, result, a, ref, rr, suggestion, y, usable, floor, buf );
   // per reflection: cells, scores, contrast, position, terms, nulls
   for ( const rr of items )
   {
      MLRHeartbeat( "analyse" );
      const model = MLRReflModel( tile, rr, [ 0, 0 ], 1, false );
      const cells = MLRReflCells( tile, rr, model, 0 );
      // D64: the brightness the scores are of is the disc as fitted (its own
      // amount at 1, slope at 0); at the defaults that is the disc as drawn
      let Mz = null;
      if ( scoreBase === "fitted" && rr.kind === "disc" && (rr.weight0 !== rr.weight || rr.own !== rr.own0) )
         Mz = MLRReflModel( tile, Object.assign( {}, rr, { weight: rr.weight0, own: rr.own0 } ), [ 0, 0 ], 1, false ).values;
      const MofT = t => (Mz !== null) ? Mz[cells.q[t]] : cells.M[t];
      const row = { sourceId: rr.sourceId, key: rr.key, kind: rr.kind, label: rr.label, classKey: rr.classKey, verdict: "ok",
                    sentence: "", scores: {}, suggestion: null, marks: {}, stale: false, measure: {} };
      analysis.rows.push( row );
      rr.row = row;
      // zones
      let nLit = 0;
      let sM = 0;
      let sB = 0;
      let sB2 = 0;
      const body = [];
      const edge = [];
      const vane = [];
      const eps = rr.eps;
      // (at most a quarter of the annulus: on IC2220 two edge widths are 0.6
      // radii, and the body would be empty)
      const ze = Math.min( Math.max( 0.05, 2*rr.edgeWidth/rr.R ), MLR_REFL_EDGE_ZONE_MAX*(1 - eps) );
      const vanes = (rr.kind === "disc") ? MLRReflVaneStripLines( rr.geometry.vanes ) : [];
      const vaneHalf = (rr.kind === "disc" && rr.geometry.vanes) ? (rr.geometry.vanes.width || 0.025) : 0;
      let peakM = 0;
      for ( let t = 0; t < cells.q.length; ++t )
         if ( usable[cells.q[t]] && MofT( t ) > peakM )
            peakM = MofT( t );
      for ( let t = 0; t < cells.q.length; ++t )
      {
         const q = cells.q[t];
         if ( !usable[q] || !(cells.M[t] > 0) )
            continue;
         // the mean brightness and the contrast over the half-height
         // footprint (R18), not the faint edge tail
         if ( MofT( t ) >= 0.5*peakM )
         {
            ++nLit;
            sM += MofT( t );
            sB += B[q];
            sB2 += B[q]*B[q];
         }
         const p = cells.rho[t];
         let inVane = false;
         for ( const v of vanes )
         {
            const d = Math.abs( Math.sin( cells.phi[t] - v.a )*p - v.p );
            if ( d < 3*vaneHalf )
               inVane = true;
         }
         const cell = { q, M: cells.M[t], r: y[q], rho: p, phi: cells.phi[t] };
         if ( inVane )
            vane.push( cell );
         else if ( Math.abs( p - 1 ) < ze || (eps > 0 && Math.abs( p - eps ) < ze) )
            edge.push( cell );
         else if ( p >= eps + 0.05 && p <= 0.95 )
            body.push( cell );
      }
      const meanM = (nLit > 0) ? sM/nLit : 0;
      if ( debugRows !== null )
         debugRows.push( { label: rr.label, cells: cells.q.length, nLit, peakM, meanM: (nLit > 0) ? sM/nLit : 0, body: body.length, edge: edge.length,
                           vane: vane.length, R: rr.R, eps } );
      const Rms = list =>
      {
         if ( list.length < 4 || !(meanM > 0) )
            return NaN;
         let s = 0;
         for ( const c of list )
            s += c.r*c.r;
         return 100*Math.sqrt( Math.max( 0, s/list.length - floor*floor ) )/meanM;
      };
      row.scores.body = Rms( body );
      row.scores.edge = Rms( edge );
      row.scores.vane = Rms( vane );
      row.scores.left = Rms( body.concat( edge ) );
      if ( body.length > 3 && meanM > 0 )
      {
         let s = 0;
         let s2 = 0;
         for ( const c of body )
         {
            s += c.r;
            s2 += c.r*c.r;
         }
         const m = s/body.length;
         row.scores.level = 100*m/meanM;
         row.scores.levelSigma = 100*Math.sqrt( Math.max( 0, s2/body.length - m*m )/body.length )/meanM;
         // structure: after the body's own mean and plane
         const fit = MLRReflLSQ( body.map( c => [ 1, c.rho*Math.cos( c.phi ), c.rho*Math.sin( c.phi ) ] ), body.map( c => c.r ), null );
         row.scores.structure = (fit !== null) ? 100*Math.sqrt( Math.max( 0, fit.rss/body.length - floor*floor ) )/meanM : NaN;
      }
      const varB = (nLit > 1) ? Math.max( 0, sB2/nLit - (sB/nLit)*(sB/nLit) ) : 0;
      row.scores.contrast = (meanM > 0) ? Math.sqrt( varB )/meanM : Infinity;
      rr.body = body;
      rr.cellsLit = nLit;
      rr.meanM = meanM;
   }

   // the measurements: position first, then the brightness terms, then the
   // null rings (outer band, the model scaled)
   for ( const rr of items )
   {
      MLRHeartbeat( "analyse" );
      const row = rr.row;
      if ( rr.cellsLit < MLR_REFL_MIN_CELLS )
      {
         row.verdict = "clipped";
         row.sentence = "Too little of this reflection is in the frame to judge it.";
         continue;
      }
      const pos = MLRReflPosition( tile, rr, y, usable, 1, false, positionAmount );
      row.measure.position = pos;
      // the brightness terms at the position the edges support (R18: its
      // effect taken out first)
      const moved = Object.assign( {}, rr, { dx: rr.dx + (pos.converged ? pos.dx : 0), dy: rr.dy + (pos.converged ? pos.dy : 0),
                                             geometry: (rr.kind === "ghost") ?
                                                       Object.assign( {}, rr.geometry, { cx: rr.geometry.cx + (pos.converged ? pos.dx : 0),
                                                                                         cy: rr.geometry.cy + (pos.converged ? pos.dy : 0) } ) :
                                                       rr.geometry } );
      // the data as the moved reflection leaves it: its model put back where
      // it was and taken out where the edges put it (R18); the cells keep
      // their coordinates about the fitted position, as in the rounds
      let yAt = y;
      if ( pos.converged && (pos.dx !== 0 || pos.dy !== 0) )
      {
         const M0 = MLRReflModel( tile, rr, [ 0, 0 ], 1, false );
         const m0 = M0.values;
         const m1 = MLRReflModel( tile, moved, [ 0, 0 ], 1, false ).values;
         yAt = Float64Array.from( y );
         for ( let q = 0; q < n; ++q )
            yAt[q] += m0[q] - m1[q];
         // the edges confirm the move: what is left in the edge bands falls
         // (a disc whose edge residual is not a shift can converge on one
         // that makes it worse)
         const cells = MLRReflCells( tile, rr, M0, 0.3 );
         const bands = MLRReflBands( rr );
         let before = 0;
         let after = 0;
         for ( let t = 0; t < cells.q.length; ++t )
         {
            const q = cells.q[t];
            if ( !usable[q] || !bands.some( b => cells.rho[t] >= b.lo && cells.rho[t] <= b.hi ) )
               continue;
            before += y[q]*y[q];
            after += yAt[q]*yAt[q];
         }
         pos.confirm = { before, after };
      }
      row.measure.surface = MLRReflSurface( tile, moved, yAt, usable, 1 );
      if ( row.measure.surface.sectors < MLR_REFL_MIN_SECTORS )
      {
         // in the frame, but its sectors could not be measured: edges too
         // soft to give a place or a brightness (IC2220: two pier sides in
         // one master); else too little of it is in the frame
         const d = row.measure.surface.dropped;
         const soft = rr.cellsLit >= MLR_REFL_MIN_CELLS && d.loose > d.few;
         // under a halo that varies more than the reflection itself, that is
         // the reason it cannot be judged (its scores mean nothing there)
         const haloFirst = soft && row.scores.contrast > MLR_REFL_CONTRAST_MAX;
         row.verdict = haloFirst ? "halo" : (soft ? "soft" : "clipped");
         row.measure.unmeasured = true;
         row.sentence = haloFirst ?
            "The background varies across this reflection by " + row.scores.contrast.toFixed( 1 ) +
            " times its own brightness: it cannot be judged." :
            (soft ? "Its edges are too soft to measure its place or brightness from them (blurred edges, for example a " +
                    "master that mixes pier sides), so nothing is suggested: judge it by eye. Left shows what remains." :
                    "Too little of this reflection is in the frame to judge it.");
         continue;
      }
      const nulls = [];
      for ( const k of MLR_REFL_NULL_RINGS )
      {
         const s = MLRReflSurface( tile, rr, y, between, k );
         const p = MLRReflPosition( tile, rr, y, between, k, true, positionAmount );
         nulls.push( { delta: s.delta, F: p.F } );
      }
      row.measure.nulls = nulls;
      // design 7.22 (D61): the fine-structure fit of a disc drawn with its
      // fitted pattern (gate 1), at the place the edges support; M11d (D110,
      // question 44): a radial table counts as a pattern, a feet table does
      // not (the disc is on the ramp)
      const fineTpl = (rr.kind === "disc") ? MLRInteriorTemplateOf( rr.geometry, rr.m, rr.n ) : null;
      if ( fineStructure && rr.kind === "disc" && fineTpl !== null && fineTpl.feet !== true )
      {
         rr.fineTemplate = true;
         const mv = Object.assign( {}, moved, { weight: rr.weight0, own: rr.own0, coords: undefined } );
         const M0 = MLRReflModel( tile, mv, [ 0, 0 ], 1, false ).values;
         const Md = MLRReflModel( tile, rr, [ 0, 0 ], 1, false ).values;
         const star = rr.copies[0].star;
         const spikeDirs = (rr.geometry.vanes !== null && rr.geometry.vanes !== undefined && rr.geometry.vanes.anglesDeg !== undefined) ?
                           rr.geometry.vanes.anglesDeg.map( d => [ Math.cos( d*Math.PI/180 ), Math.sin( d*Math.PI/180 ) ] ) : [];
         const half = MLR_INTERIOR_SPIKE_HALF_PX + f/2;
         const Spike = ( xx, yy ) => spikeDirs.some( u => Math.abs( (xx - star.x)*u[1] - (yy - star.y)*u[0] ) < half );
         row.measure.fine = MLRReflFineFit( tile, mv, M0, Md, y, usable, between, Spike, rr.meanM, fineBox );
      }
   }

   // design 7.22 (D62): the classes of the fine-structure fit, gates 2 to 4
   const fineClasses = new Map();
   if ( fineStructure )
   {
      const UnresolvedOf = rr =>
      {
         const P = rr.row.measure.position;
         if ( P === undefined )
            return false;
         const mates = items.filter( o => o !== rr && o.classKey === rr.classKey && o.row.measure.nulls !== undefined );
         const nullF = Math.max( 0, ...(mates.length > 0 ? mates : [ rr ]).flatMap( o => (o.row.measure.nulls || []).map( v => v.F ) ) );
         return !P.converged && P.F >= Math.max( MLR_REFL_NUDGE_F, 3*nullF );
      };
      for ( const rr of items )
      {
         const F = rr.row.measure.fine;
         if ( rr.fineTemplate !== true || F === undefined || F === null || rr.row.verdict === "clipped" ||
              rr.row.measure.unmeasured === true || F.sectors < MLR_REFL_MIN_SECTORS || UnresolvedOf( rr ) )
            continue;
         if ( !fineClasses.has( rr.classKey ) )
            fineClasses.set( rr.classKey, { key: rr.classKey, label: rr.label, members: [] } );
         fineClasses.get( rr.classKey ).members.push( rr );
      }
      for ( const ci of fineClasses.values() )
      {
         const ms = ci.members;
         ci.discs = items.filter( o => o.classKey === ci.key ).length;
         ci.measured = ms.length;
         ci.means = [ 0, 1, 2 ].map( c => ms.reduce( ( s2, o ) => s2 + [ o.row.measure.fine.alpha, o.row.measure.fine.bu,
                                                                           o.row.measure.fine.bv ][c], 0 )/Math.max( 1, ms.length ) );
         const pairs = [];
         for ( const o of ms )
            for ( let k = 0; k < MLR_REFL_FINE_SECTORS; ++k )
            {
               const af = o.row.measure.fine.aK[k];
               const bb = o.row.measure.fine.bK[k];
               if ( af === af && bb === bb )
                  pairs.push( [ bb, af ] );
            }
         ci.pairs = pairs.length;
         ci.r = NaN;
         ci.slope = NaN;
         if ( pairs.length >= 2 )
         {
            const mb = pairs.reduce( ( s2, v ) => s2 + v[0], 0 )/pairs.length;
            const ma = pairs.reduce( ( s2, v ) => s2 + v[1], 0 )/pairs.length;
            let sbb = 0;
            let saa = 0;
            let sab = 0;
            for ( const v of pairs )
            {
               sbb += (v[0] - mb)*(v[0] - mb);
               saa += (v[1] - ma)*(v[1] - ma);
               sab += (v[0] - mb)*(v[1] - ma);
            }
            ci.r = (sbb > 0 && saa > 0) ? sab/Math.sqrt( sbb*saa ) : NaN;
            ci.slope = (sbb > 0) ? sab/sbb : NaN;
         }
         ci.passed = ms.length >= 2 && (!(fineAgree > 0) || (pairs.length >= MLR_REFL_FINE_PAIRS && ci.r >= fineAgree));
      }
   }

   // the class cross-check and the rules
   const byClass = new Map();
   for ( const rr of items )
      if ( rr.classKey !== null && rr.row.measure.surface !== undefined && rr.row.verdict !== "clipped" &&
           rr.row.measure.unmeasured !== true )
      {
         if ( !byClass.has( rr.classKey ) )
            byClass.set( rr.classKey, [] );
         byClass.get( rr.classKey ).push( rr );
      }
   const Median = v => (v.length > 0) ? MLRMedian( v ) : NaN;
   // a vector term turned into the disc's own frame (along, across) and back
   const ToOwn = ( rr, v, harmonic ) =>
   {
      const t = harmonic*Math.atan2( rr.dirY, rr.dirX );
      return [ v[0]*Math.cos( t ) + v[1]*Math.sin( t ), -v[0]*Math.sin( t ) + v[1]*Math.cos( t ) ];
   };
   const FromOwn = ( rr, v, harmonic ) =>
   {
      const t = harmonic*Math.atan2( rr.dirY, rr.dirX );
      return [ v[0]*Math.cos( t ) - v[1]*Math.sin( t ), v[0]*Math.sin( t ) + v[1]*Math.cos( t ) ];
   };
   const CurrentOf = rr => MLRAdjustReflection( a, rr.sourceId, rr.key ) ||
                           { amount: 1, slope: 0, slopeAngle: 0, bowl: 0, saddle: 0, saddleAngle: 0, nudge: [ 0, 0 ] };
   const PAIR = "fine structure (pair)";
   // design 7.26 (D112): a class of exactly two measured discs is one
   // measurement. Its two departures are D and -D (and E, -E), with the
   // errors 0.5 hypot( sigma_a, sigma_b ); confident when the three
   // together reach chi2 >= MLR_REFL_PAIR_CHI2 and, on each disc, the body's
   // sum of squares falls by MLR_REFL_PAIR_BODY with the new amount and the
   // new slope both set (the body was not used by the fine structure; alone
   // the slope can raise it, R29). Gates 5 and 7 are then not applied to
   // these two terms; a pair that is not confident reads as built
   if ( fineStructure && pairRule )
      for ( const ci of fineClasses.values() )
      {
         if ( !ci.passed || ci.members.length !== 2 )
            continue;
         const ms = ci.members;
         const fa = ms[0].row.measure.fine;
         const fb = ms[1].row.measure.fine;
         const sigma = [ 0, 1, 2 ].map( c => 0.5*Math.hypot( fa.sigma[c], fb.sigma[c] ) );
         const D0 = fa.alpha - ci.means[0];
         const E0 = [ fa.bu - ci.means[1], fa.bv - ci.means[2] ];
         const chi2 = (D0/sigma[0])*(D0/sigma[0]) + (E0[0]/sigma[1])*(E0[0]/sigma[1]) + (E0[1]/sigma[2])*(E0[1]/sigma[2]);
         const discs = new Map();
         for ( const rr of ms )
         {
            const F = rr.row.measure.fine;
            const D = F.alpha - ci.means[0];
            const E = [ F.bu - ci.means[1], F.bv - ci.means[2] ];
            const amount = 1 + D;
            let sv = [ 0, 0 ];
            let sz = 0;
            if ( amount > 0 )
            {
               sv = FromOwn( rr, [ E[0]/amount, E[1]/amount ], 1 );
               sz = Math.hypot( sv[0], sv[1] );
               if ( sz > MLR_REFL_SLOPE_MAX )
               {
                  sv = [ sv[0]*MLR_REFL_SLOPE_MAX/sz, sv[1]*MLR_REFL_SLOPE_MAX/sz ];
                  sz = MLR_REFL_SLOPE_MAX;
               }
            }
            // the body with both set: the model as fitted (the current
            // amount and slope taken out of the drawn one) times the new
            // amount and slope, less the model as drawn
            const cur = CurrentOf( rr );
            const cs = [ cur.slope*Math.cos( cur.slopeAngle*Math.PI/180 ), cur.slope*Math.sin( cur.slopeAngle*Math.PI/180 ) ];
            let sse0 = 0;
            let sse1 = 0;
            for ( const c of rr.body )
            {
               const cp = Math.cos( c.phi );
               const sp = Math.sin( c.phi );
               const was = cur.amount*(1 + c.rho*(cs[0]*cp + cs[1]*sp));
               const base = (was > 1e-9) ? c.M/was : 0;
               const r = c.r - (base*amount*(1 + c.rho*(sv[0]*cp + sv[1]*sp)) - c.M);
               sse0 += c.r*c.r;
               sse1 += r*r;
            }
            const body = (rr.body.length >= 4 && sse0 > 0) ? sse1/sse0 : Infinity;
            discs.set( rr, { D, E, amount, sv, sz, body } );
         }
         const ratios = ms.map( rr => discs.get( rr ).body );
         ci.pair = { sigma, chi2, discs, body: ratios,
                     confident: chi2 >= MLR_REFL_PAIR_CHI2 && ratios.every( v => v <= 1 - MLR_REFL_PAIR_BODY ),
                     edges: ms.some( rr => !(discs.get( rr ).amount >= 0.5 && discs.get( rr ).amount <= 2) ) };
      }
   // a row's verdict and sentence from what its rules left: st = { sug,
   // halo, fineSet, fineEdges, noGain, unresolved, pairSet, pairDropped,
   // fineNebula (M11p, D208: the finer measurement set an amount or a place
   // above the contrast limit) }
   const Verdict = ( rr, st ) =>
   {
      const row = rr.row;
      const sug = st.sug;
      const halo = st.halo;
      const fineKept = st.fineSet && (sug.amount !== undefined || sug.slope !== undefined);
      // M11l (D179): a vane value is suggested whatever the background;
      // M11o (D197, question 92): so are the edge values
      if ( halo && !(rr.kind === "ghost" && sug.amount !== undefined) && !fineKept && sug.vane === undefined &&
           sug.hole === undefined && st.fineNebula !== true )
      {
         row.verdict = "halo";
         row.sentence = "The background varies across this reflection by " + row.scores.contrast.toFixed( 1 ) +
                        " times its own brightness: it cannot be judged.";
      }
      else if ( row.suggestion !== null )
      {
         row.verdict = "suggested";
         const parts = [];
         if ( sug.amount !== undefined )
            parts.push( "amount " + sug.amount.toFixed( 2 ) );
         if ( sug.slope !== undefined )
            parts.push( "slope " + sug.slope.toFixed( 2 ) + " towards " + Math.round( sug.slopeAngle ) + " deg" );
         if ( sug.bowl !== undefined || sug.saddle !== undefined )
            parts.push( "shape" );
         if ( sug.nudge !== undefined )
            parts.push( "moved (" + sug.nudge[0].toFixed( 1 ) + ", " + sug.nudge[1].toFixed( 1 ) + ") px" );
         // M11l (design 7.30, D179): the vane amount, from its own strips
         const vanePart = (sug.vane !== undefined) ? "vane shadows " + sug.vane.toFixed( 2 ) : "";
         // M11o (design 7.32, D202): the edge values, from its edge lines
         const edgePart = (sug.hole !== undefined) ? MLRAdjustEdgesText( sug ) : "";
         // M11p (design 7.33, D211): the amount and the place from the edge
         // lines on the full image, above the contrast limit
         if ( st.fineNebula === true && parts.length > 0 )
            row.sentence = "Suggested from its own edge lines on the full image: " +
                           parts.concat( (edgePart !== "") ? [ edgePart ] : [] ).join( ", " ) + "." +
                           ((vanePart !== "") ? " From its own vane shadows: " + vanePart + "." : "");
         else if ( parts.length === 0 && edgePart !== "" )
            row.sentence = "Suggested from its own edge lines: " + edgePart + "." +
                           ((vanePart !== "") ? " From its own vane shadows: " + vanePart + "." : "");
         else
            row.sentence = (parts.length === 0) ? "Suggested from its own vane shadows: " + vanePart + "." :
                           ((fineKept && st.pairSet) ?
                            "Suggested from its fine structure, against the one other disc of its kind (fewer sectors than usual; " +
                            "the smooth light confirms it): " :
                            (fineKept ? "Suggested from its fine structure and edges, against the others of its kind: " :
                                        "Suggested from its own edges: ")) + parts.join( ", " ) + "." +
                           ((fineKept && halo) ? " (Under an uneven background.)" : "") +
                           ((edgePart !== "") ? " From its own edge lines: " + edgePart + "." : "") +
                           ((vanePart !== "") ? " From its own vane shadows: " + vanePart + "." : "");
      }
      else if ( st.fineEdges && !st.noGain )
      {
         row.verdict = "edges";
         row.sentence = "This reflection differs from the others of its kind by more than the amount control should take " +
                        "(below 0.5 or above 2): the edges or the disc size are a likelier cause. Disc size, Soften edges " +
                        "and Refit amplitudes act on every disc.";
      }
      else if ( st.noGain )
      {
         row.verdict = "no gain";
         row.sentence = st.pairDropped ?
                        "An amount and a slope were found against the one other disc of its kind, but set on that disc they " +
                        "did not lower what is left there, so neither disc was set." :
                        "A change was found from its edges, but set on this reflection it did not lower what is left, " +
                        "so nothing was set.";
      }
      else if ( st.unresolved )
      {
         row.verdict = "moved?";
         row.sentence = "Its edges show that this reflection sits off its place, but by how much could not be settled. " +
                        "Move it by hand (Moved x / y, or the arrow keys) while you watch its edges.";
      }
      else if ( row.scores.edge > 1.5*row.scores.body && row.scores.edge > MLR_REFL_IRREGULAR && !(sug.nudge !== undefined) )
      {
         row.verdict = "edges";
         row.sentence = "The edges do not line up, or this reflection differs from the others of its kind. Disc size, " +
                        "Soften edges, Refit amplitudes and Position act on every disc.";
      }
      else if ( Math.abs( row.scores.level ) >= Math.max( 5, MLR_REFL_SIGMA*row.scores.levelSigma ) )
      {
         row.verdict = "sky?";
         row.sentence = "Smooth light without an edge under this reflection: sky or halo. Left alone.";
      }
      else if ( row.scores.structure > MLR_REFL_IRREGULAR )
      {
         row.verdict = "irregular";
         row.sentence = "The pattern inside this reflection is irregular: these controls cannot follow it.";
      }
      else if ( row.scores.vane > MLR_REFL_IRREGULAR && row.scores.vane >= Math.max( row.scores.body, row.scores.edge ) )
      {
         row.verdict = "vanes";
         row.sentence = "What is left follows the vane shadows; they have no per-reflection control.";
      }
      else
      {
         row.verdict = "ok";
         row.sentence = "Nothing above the noise is left.";
      }
   };
   for ( const rr of items )
   {
      const row = rr.row;
      if ( row.verdict === "clipped" || row.measure.unmeasured === true || row.measure.surface === undefined )
         continue;
      const S = row.measure.surface;
      const nulls = row.measure.nulls;
      const others = (rr.classKey !== null && byClass.has( rr.classKey )) ? byClass.get( rr.classKey ).filter( o => o !== rr ) : [];
      const classNulls = (others.length > 0 ? others : [ rr ]).map( o => o.row.measure.nulls );
      const nullDelta = Math.sqrt( classNulls.flat().filter( v => v.delta !== null ).reduce( ( s, v ) => s + v.delta*v.delta, 0 )/
                                   Math.max( 1, classNulls.flat().filter( v => v.delta !== null ).length ) );
      const nullF = Math.max( 0, ...classNulls.flat().map( v => v.F ) );
      const halo = row.scores.contrast > MLR_REFL_CONTRAST_MAX;
      const sug = {};
      const current = MLRAdjustReflection( a, rr.sourceId, rr.key ) ||
                      { amount: 1, slope: 0, slopeAngle: 0, bowl: 0, saddle: 0, saddleAngle: 0, nudge: [ 0, 0 ] };
      // the position (own edges)
      const P = row.measure.position;
      const shift = Math.hypot( P.dx, P.dy );
      // the edges show a shift that the rounds did not settle: the brightness
      // terms were measured where the disc is not, so none is suggested
      const unresolved = !P.converged && P.F >= Math.max( MLR_REFL_NUDGE_F, 3*nullF );
      row.measure.unresolved = unresolved;
      if ( !halo && P.converged && P.F >= Math.max( MLR_REFL_NUDGE_F, 3*nullF ) && shift >= MLR_REFL_MIN_NUDGE &&
           shift <= MLR_REFL_MAX_NUDGE*rr.R && P.confirm !== undefined && P.confirm.after < P.confirm.before )
      {
         sug.nudge = [ current.nudge[0] + P.dx, current.nudge[1] + P.dy ];
         row.marks.nudge = "own edges";
      }
      // the brightness terms: departure from the class (R18)
      const Floor = ( own, list ) =>
      {
         const sc = (list.length >= 2) ? MLRMADSigma( list ) : 0;
         return Math.max( own, nullDelta, sc );
      };
      const body = rr.body;
      const BodySSE = dM =>
      {
         let s = 0;
         for ( let k = 0; k < body.length; ++k )
         {
            const r = body[k].r - dM( body[k] );
            s += r*r;
         }
         return s;
      };
      const sse0 = BodySSE( () => 0 );
      const Veto = dM => body.length >= 4 && BodySSE( dM ) <= (1 - MLR_REFL_VETO)*sse0;
      if ( S.delta !== null && (!halo || rr.kind === "ghost") && !unresolved && rr.fineTemplate !== true )
      {
         const list = others.map( o => o.row.measure.surface.delta ).filter( v => v !== null );
         const base = (list.length > 0) ? Median( list ) : 0;
         const d = S.delta - base;
         const fl = Floor( S.sigma.delta, list );
         const amount = current.amount*(1 + d);
         const margin = current.amount*S.sigma.delta;
         if ( Math.abs( d ) >= MLR_REFL_SIGMA*fl && Math.abs( d ) >= MLR_REFL_MIN_AMOUNT && amount - margin >= 0.5 &&
              amount + margin <= 2 &&
              Veto( c => d*c.M ) )
         {
            sug.amount = Math.round( amount*1000 )/1000;
            row.marks.amount = "own edges";
         }
         row.measure.amountDeparture = { d, floor: fl, classMedian: base };
      }
      if ( S.slope !== null && !halo && !unresolved && rr.fineTemplate !== true )
      {
         const list = others.filter( o => o.row.measure.surface.slope !== null ).map( o => ToOwn( o, o.row.measure.surface.slope, 1 ) );
         const own = ToOwn( rr, S.slope, 1 );
         const base = (list.length > 0) ? [ Median( list.map( v => v[0] ) ), Median( list.map( v => v[1] ) ) ] : [ 0, 0 ];
         const dOwn = [ own[0] - base[0], own[1] - base[1] ];
         const d = FromOwn( rr, dOwn, 1 );
         const size = Math.hypot( d[0], d[1] );
         const fl = Floor( S.sigma.slope, list.map( v => Math.hypot( v[0] - base[0], v[1] - base[1] ) ) );
         const cur = [ current.slope*Math.cos( current.slopeAngle*Math.PI/180 ), current.slope*Math.sin( current.slopeAngle*Math.PI/180 ) ];
         const nv = [ cur[0] + d[0], cur[1] + d[1] ];
         const nsize = Math.hypot( nv[0], nv[1] );
         if ( size >= MLR_REFL_SIGMA*fl && size >= MLR_REFL_MIN_SLOPE && nsize + S.sigma.slope <= 0.5 &&
              Veto( c => c.M*c.rho*(d[0]*Math.cos( c.phi ) + d[1]*Math.sin( c.phi )) ) )
         {
            sug.slope = Math.round( nsize*1000 )/1000;
            sug.slopeAngle = Math.round( ((Math.atan2( nv[1], nv[0] )*180/Math.PI + 360) % 360)*10 )/10 % 360;
            row.marks.slope = "own edges";
         }
      }
      if ( rr.kind === "disc" && !halo && !unresolved && (S.gamma !== null || S.saddle !== null) )
      {
         let dg = 0;
         let ds = [ 0, 0 ];
         let ok = false;
         if ( S.gamma !== null )
         {
            const list = others.map( o => o.row.measure.surface.gamma ).filter( v => v !== null );
            const base = (list.length > 0) ? Median( list ) : 0;
            dg = S.gamma - base;
            ok = Math.abs( dg ) >= MLR_REFL_SIGMA*Floor( S.sigma.gamma, list ) && Math.abs( dg ) >= MLR_REFL_MIN_SHAPE;
            if ( !ok )
               dg = 0;
         }
         if ( S.saddle !== null )
         {
            const list = others.filter( o => o.row.measure.surface.saddle !== null ).map( o => ToOwn( o, o.row.measure.surface.saddle, 2 ) );
            const own = ToOwn( rr, S.saddle, 2 );
            const base = (list.length > 0) ? [ Median( list.map( v => v[0] ) ), Median( list.map( v => v[1] ) ) ] : [ 0, 0 ];
            const d = FromOwn( rr, [ own[0] - base[0], own[1] - base[1] ], 2 );
            const size = Math.hypot( d[0], d[1] );
            if ( size >= MLR_REFL_SIGMA*Floor( S.sigma.saddle, list.map( v => Math.hypot( v[0] - base[0], v[1] - base[1] ) ) ) &&
                 size >= MLR_REFL_MIN_SHAPE )
            {
               ds = d;
               ok = true;
            }
         }
         if ( ok )
         {
            const e2 = rr.eps*rr.eps;
            const curS = [ current.saddle*Math.cos( 2*current.saddleAngle*Math.PI/180 ), current.saddle*Math.sin( 2*current.saddleAngle*Math.PI/180 ) ];
            const ns = [ curS[0] + ds[0], curS[1] + ds[1] ];
            const nb = current.bowl + dg;
            if ( Math.abs( nb ) <= 0.25 && Math.hypot( ns[0], ns[1] ) <= 0.25 &&
                 Veto( c => c.M*(dg*(2*c.rho*c.rho - 1 - e2)/(1 - e2) + c.rho*c.rho*(ds[0]*Math.cos( 2*c.phi ) + ds[1]*Math.sin( 2*c.phi ))) ) )
            {
               if ( dg !== 0 )
                  sug.bowl = Math.round( nb*1000 )/1000;
               if ( ds[0] !== 0 || ds[1] !== 0 )
               {
                  sug.saddle = Math.round( Math.hypot( ns[0], ns[1] )*1000 )/1000;
                  sug.saddleAngle = Math.round( ((Math.atan2( ns[1], ns[0] )*90/Math.PI + 180) % 180)*10 )/10 % 180;
               }
               row.marks.shape = "own edges";
            }
         }
      }
      // design 7.22 (D61, D62): amount and slope from the fine structure,
      // relative to the class; gates 5 to 8 (no background contrast gate)
      let fineSet = false;
      let fineEdges = false;
      let pairSet = false;
      const FI = row.measure.fine;
      const ci = (rr.fineTemplate === true && FI !== undefined && FI !== null) ? fineClasses.get( rr.classKey ) : undefined;
      const pair = (ci !== undefined && ci.pair !== undefined && ci.members.includes( rr )) ? ci.pair : null;
      if ( ci !== undefined && ci.passed && ci.members.includes( rr ) && !unresolved )
      {
         const D = FI.alpha - ci.means[0];
         const E = [ FI.bu - ci.means[1], FI.bv - ci.means[2] ];
         row.measure.fine.D = D;
         row.measure.fine.E = E;
         const amount = 1 + D;
         if ( pair !== null )
            row.measure.fine.pair = { sigma: pair.sigma.slice(), chi2: pair.chi2, body: pair.discs.get( rr ).body,
                                      confident: pair.confident };
         if ( pair !== null && pair.confident )
         {
            // D112: both terms of the pair, under gate 6's steps and bounds;
            // an amount outside 0.5 to 2 on either disc gives neither disc a
            // pair term
            const P = pair.discs.get( rr );
            if ( pair.edges )
               fineEdges = true;
            else
            {
               if ( Math.abs( P.amount - current.amount ) >= MLR_REFL_MIN_AMOUNT )
               {
                  sug.amount = Math.round( P.amount*1000 )/1000;
                  row.marks.amount = PAIR;
                  pairSet = true;
               }
               const cur = [ current.slope*Math.cos( current.slopeAngle*Math.PI/180 ), current.slope*Math.sin( current.slopeAngle*Math.PI/180 ) ];
               if ( P.amount > 0 && Math.hypot( P.sv[0] - cur[0], P.sv[1] - cur[1] ) >= MLR_REFL_MIN_SLOPE )
               {
                  sug.slope = Math.round( P.sz*1000 )/1000;
                  sug.slopeAngle = Math.round( ((Math.atan2( P.sv[1], P.sv[0] )*180/Math.PI + 360) % 360)*10 )/10 % 360;
                  row.marks.slope = PAIR;
                  pairSet = true;
               }
               fineSet = pairSet;
            }
         }
         else if ( Math.abs( D ) >= MLR_REFL_SIGMA*FI.sigma[0] && Math.abs( amount - current.amount ) >= MLR_REFL_MIN_AMOUNT )
         {
            if ( amount < 0.5 || amount > 2 )
               fineEdges = true;
            else if ( Veto( c => (amount - current.amount)*c.M/Math.max( current.amount, 1e-9 ) ) )
            {
               sug.amount = Math.round( amount*1000 )/1000;
               row.marks.amount = "fine structure";
               fineSet = true;
            }
         }
         const sizeE = Math.hypot( E[0], E[1] );
         if ( !(pair !== null && pair.confident) && amount > 0 && sizeE >= MLR_REFL_SIGMA*Math.max( FI.sigma[1], FI.sigma[2] ) )
         {
            let sv = FromOwn( rr, [ E[0]/amount, E[1]/amount ], 1 );
            let sz = Math.hypot( sv[0], sv[1] );
            if ( sz > MLR_REFL_SLOPE_MAX )
            {
               sv = [ sv[0]*MLR_REFL_SLOPE_MAX/sz, sv[1]*MLR_REFL_SLOPE_MAX/sz ];
               sz = MLR_REFL_SLOPE_MAX;
            }
            const cur = [ current.slope*Math.cos( current.slopeAngle*Math.PI/180 ), current.slope*Math.sin( current.slopeAngle*Math.PI/180 ) ];
            const d = [ sv[0] - cur[0], sv[1] - cur[1] ];
            if ( Math.hypot( d[0], d[1] ) >= MLR_REFL_MIN_SLOPE &&
                 Veto( c => c.M*c.rho*(d[0]*Math.cos( c.phi ) + d[1]*Math.sin( c.phi )) ) )
            {
               sug.slope = Math.round( sz*1000 )/1000;
               sug.slopeAngle = Math.round( ((Math.atan2( sv[1], sv[0] )*180/Math.PI + 360) % 360)*10 )/10 % 360;
               row.marks.slope = "fine structure";
               fineSet = true;
            }
         }
      }
      if ( Object.keys( sug ).length > 0 )
         row.suggestion = sug;
      // the self-check (owner's plan, 2026-12-01): the suggestion must lower
      // what this reflection leaves, measured on its own zones with it set
      let noGain = false;
      if ( row.suggestion !== null && selfCheck )
      {
         const kept = SelfCheck( rr, row.suggestion );
         row.measure.check = kept.report;
         if ( kept.suggestion === null )
         {
            row.suggestion = null;
            noGain = true;
            for ( const k of Object.keys( sug ) )
               delete sug[k];
         }
         else
         {
            row.suggestion = kept.suggestion;
            for ( const k of Object.keys( sug ) )
               if ( kept.suggestion[k] === undefined )
                  delete sug[k];
         }
      }
      // the verdict and its sentence
      const state = { sug, halo, fineSet, fineEdges, noGain, unresolved, pairSet, pairDropped: false };
      if ( pair !== null )
         rr.pairState = state;
      rr.verdictState = state;
      Verdict( rr, state );
   }
   // design 7.26 (D112): the self-check runs on each row of a pair as on any
   // row; if it took both pair terms from one disc, neither disc keeps one
   // (whatever else a row kept, a nudge for one, stays)
   for ( const ci of fineClasses.values() )
   {
      if ( ci.pair === undefined || !ci.pair.confident || ci.pair.edges )
         continue;
      const HasPair = rr => rr.row.suggestion !== null &&
                            ((rr.row.marks.amount === PAIR && rr.row.suggestion.amount !== undefined) ||
                             (rr.row.marks.slope === PAIR && rr.row.suggestion.slope !== undefined));
      const broken = ci.members.some( rr => rr.pairState !== undefined && rr.pairState.pairSet && !HasPair( rr ) );
      // a pair term the self-check took is not marked
      for ( const rr of ci.members )
         for ( const g of [ "amount", "slope" ] )
            if ( rr.row.marks[g] === PAIR && (rr.row.suggestion === null || rr.row.suggestion[g] === undefined) )
               delete rr.row.marks[g];
      if ( !broken )
         continue;
      for ( const rr of ci.members )
      {
         const row = rr.row;
         row.measure.fine.pair.dropped = true;
         if ( rr.pairState === undefined || !HasPair( rr ) )
            continue;
         const st = rr.pairState;
         for ( const [ g, mark ] of [ [ "amount", row.marks.amount ], [ "slope", row.marks.slope ] ] )
            if ( mark === PAIR )
            {
               for ( const k of MLR_SUGGESTION_GROUPS[g] )
               {
                  delete row.suggestion[k];
                  delete st.sug[k];
               }
               delete row.marks[g];
               if ( row.measure.check !== undefined )
                  row.measure.check.kept = row.measure.check.kept.filter( x => x !== g );
            }
         if ( Object.keys( row.suggestion ).length === 0 )
            row.suggestion = null;
         st.fineSet = false;
         st.pairDropped = true;
         st.noGain = row.suggestion === null;
         Verdict( rr, st );
      }
   }
   // design 7.22: one line per class of the fine-structure fit
   analysis.classes = [];
   for ( const ci of fineClasses.values() )
   {
      const name = "The " + ci.label.replace( /^\S+ /, "" ) + " discs";
      analysis.classes.push( { key: ci.key, discs: ci.discs, measured: ci.measured, r: ci.r, slope: ci.slope, pairs: ci.pairs,
                               means: ci.means, passed: ci.passed } );
      if ( ci.measured < 2 )
         continue;
      // design 7.26 (D112): a class of two measured discs
      if ( ci.pair !== undefined )
      {
         const P = ci.pair;
         analysis.classes[analysis.classes.length - 1].pair = { sigma: P.sigma.slice(), chi2: P.chi2, body: P.body.slice(),
                                                                 confident: P.confident, edges: P.edges };
         const chi = "χ² " + P.chi2.toFixed( 1 );
         const dropped = ci.members.some( rr => rr.row.measure.fine.pair !== undefined && rr.row.measure.fine.pair.dropped === true );
         analysis.summary.push( name + ": a pair; " + (P.confident ?
            "measured together (" + chi + "), the smooth light confirms it" +
            (P.edges ? ", but an amount would lie outside 0.5 to 2: the edges or the disc size are a likelier cause." :
             (dropped ? ", but set on one disc it did not lower what is left there, so neither disc is set." : ".")) :
            "not confident (" + chi + ((P.chi2 >= MLR_REFL_PAIR_CHI2) ? ", the smooth light does not confirm it" : "") +
            "): no amount or slope is suggested.") );
         continue;
      }
      analysis.summary.push( ci.passed ?
         name + ": fine structure and body agree (r " + ci.r.toFixed( 2 ) + ", slope " + ci.slope.toFixed( 2 ) + ", " + ci.pairs +
         " sectors); amount and slope measured per disc" + ((Math.abs( ci.means[0] ) >= 0.05) ?
         ", " + ((ci.means[0] > 0) ? "+" : "") + Math.round( 100*ci.means[0] ) + " % common to the class" : "") + "." :
         name + ": fine structure and body do not agree (r " + ((ci.r === ci.r) ? ci.r.toFixed( 2 ) : "-") + ", " + ci.pairs +
         " sectors): no amount or slope is suggested. A disc size that is a little off does this: check the focal ratio." );
   }
   // the summary: what a global control would do better
   for ( const [ key, list ] of byClass )
   {
      if ( list.length < 3 )
         continue;
      const d = list.map( o => o.row.measure.surface.delta ).filter( v => v !== null );
      if ( d.length < 3 )
         continue;
      const m = Median( d );
      const sp = MLRMADSigma( d );
      if ( Math.abs( m ) >= 0.08 && Math.abs( m ) >= 3*sp/Math.sqrt( d.length ) )
         analysis.summary.push( "The " + list.length + " " + list[0].label.replace( /^\S+ /, "" ).replace( /\(.*\)/, "" ) +
                                "discs of the kind of " + list[0].label + " all read about " + (m > 0 ? "+" : "") + Math.round( 100*m ) +
                                " % at their edges: a difference in the edge shape common to them. Soften edges or Refit amplitudes " +
                                "act on the whole class." );
   }
   // a row the rules above skipped (its edges too soft) has no state of its own
   const State = rr => (rr.verdictState !== undefined) ? rr.verdictState :
                       (rr.verdictState = { sug: {}, halo: rr.row.scores.contrast > MLR_REFL_CONTRAST_MAX, fineSet: false,
                                            fineEdges: false, noGain: false, unresolved: false, pairSet: false,
                                            pairDropped: false } );
   // M11o (design 7.32, "Analyse and the edge values"; D194 to D204): each
   // reflection's four edge values, after its place, amount, slope and
   // shape and before its vane amount; the two steps share the reflections
   // as Analyse leaves them (D200), made again for the vane amount when the
   // edge step suggested something. options.edgeSuggestions false keeps
   // M11n's analysis bit for bit. M11p (design 7.33, D210): the step on the
   // full image in the grid step's place, never both, when the image is
   // handed over and options.fineEdges ("auto", the default: when its
   // estimate is at most 60 s; true; "offer", the dialog's (D226): never,
   // Analyse finely is offered; false) asks for it; fineEdges false or no
   // image keeps M11o's analysis bit for bit
   let left = null;
   if ( MLROption( options, "edgeSuggestions", true ) !== false )
   {
      const ctx = { tile, maps, result, a, ref, items, y, usable, floor, buf, selfCheck, debug, analysis, Verdict, State };
      ctx.left = MLRReflAsLeft( ctx );
      const fine = MLRReflFineChoice( ctx, options );
      let changed = false;
      if ( fine !== null && fine.run )
         changed = MLRReflFineAnalysis( ctx, fine, B );
      else
      {
         changed = MLRReflEdgeAnalysis( ctx );
         if ( fine !== null )
            MLRReflFineOffer( analysis, fine );
      }
      left = changed ? null : ctx.left;
   }
   // M11l (design 7.30, "Analyse and the vane amount"; D175 to D181): each
   // lattice disc's vane amount, measured last; options.vaneAmount false
   // keeps M11i's analysis bit for bit
   if ( MLROption( options, "vaneAmount", true ) !== false )
      MLRReflVaneAnalysis( { tile, maps, result, a, ref, items, y, usable, floor, buf, selfCheck, debug, analysis, Verdict, State, left } );
   const counts = {};
   for ( const row of analysis.rows )
      counts[row.verdict] = (counts[row.verdict] || 0) + 1;
   analysis.summary.unshift( analysis.rows.length + " reflections: " +
                             Object.keys( counts ).map( k => counts[k] + " " + k ).join( ", " ) + "." );
   return analysis;
}

#endif   // __MLRReflections_js

// ----------------------------------------------------------------------------
// EOF MLRReflections.js - Released 2027-01-01
