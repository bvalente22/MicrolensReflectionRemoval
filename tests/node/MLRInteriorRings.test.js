// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js test tooling (not shipped)
// ----------------------------------------------------------------------------
// MLRInteriorRings.test.js - Released 2026-12-02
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
 * M11d phase B (design 7.26 "Each reflection's own rings", D113; 9.1
 * revision 8.12): ownRings and ownRingsSky, on the interior stage alone
 * (MLRSyntheticStageScene()) at grid factor 2. In a file of their own so
 * that the suite's jobs run them beside the other interior tests.
 *
 * The scene: R15's stepped interior in both classes; each disc but one
 * carries its own concentric ripple of 8 % with a period of 0.06 radii and
 * a phase of its own (the three rippled diagonals' phases a third of a turn
 * apart, so that the class pattern cross-fitted to the plain diagonal holds
 * none of them). At factor 4 a 45 degree sector's bin of 2 px holds fewer
 * than ringMinCells cells of one half inside 0.68 radii of this 300 px
 * disc; on the masters (8 px cells, 1150 px discs) about 32 rho, so the
 * test runs at factor 2.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const I = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRPipeline.js" ) ).context;
const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSynthetic.js" ) ).context;

function StepTemplate()
{
   const H = 8;
   const count = 25;
   const stride = 2*H + 1;
   const coef = new Float64Array( count*stride );
   for ( let k = 0; k < count; ++k )
   {
      coef[k*stride] = 0.9;
      for ( let h = 1; h <= H; h += 2 )
         coef[k*stride + 2*h - 1] = -1.2*(2/Math.PI)*((((h - 1)/2) % 2 === 0) ? 1 : -1)/h;
   }
   return { rho0: 0, step: 0.05, count, harmonics: H, coef, mirror: false };
}

const PHASE = { "1,0": 0.3, "0,1": 1.9, "-1,0": 3.4, "0,-1": 5.0, "1,1": 0.9, "-1,1": 0.9 + 2*Math.PI/3, "1,-1": 0.9 + 4*Math.PI/3,
                "-1,-1": null };
const KEYS = Object.keys( PHASE );

function RingsSpec( skyAt )
{
   const tpl = StepTemplate();
   const spec = { seed: 4, noise: 0.02, edgeWidth: 16, template: () => tpl, warped: false, gridFactor: 2,
                  factor: ( m, n, dx, dy ) =>
                  {
                     const ph = PHASE[m + "," + n];
                     return (ph === null || ph === undefined) ? 1 : 1 + 0.08*Math.sin( 2*Math.PI*Math.hypot( dx, dy )/(300*0.06) + ph );
                  } };
   if ( skyAt !== undefined )
      spec.skyAt = skyAt;
   return spec;
}

function StageFit( spec, options )
{
   const sc = S.MLRSyntheticStageScene( spec );
   I.MLRFitInterior( sc.maps, sc.sources, sc.lattices, null, sc.flags, Object.assign( { ref: 0 }, options || {} ) );
   return sc;
}

function Layer( sc, lattice, adjust )
{
   const plan = I.MLRRemovalPlan( [ lattice || sc.lattice ], sc.maps.fullWidth, sc.maps.fullHeight, 1,
                                  (adjust !== undefined) ? { adjust: I.MLRNewAdjust( adjust ) } : {} );
   return I.MLRRenderLatticeLayer( plan, sc.tile )[0];
}

/*
 * The held-out half's contour score per disc: the leftover's bin means in
 * 45 degree sectors and bins of max( 0.004 R, f/2 ) px, less their running
 * mean over +/- 0.064 radii, rms over the body (eps + 0.05 to 0.95), half 1.
 */
function Contour( sc, model )
{
   const plan = I.MLRRemovalPlan( [ sc.lattice ], sc.maps.fullWidth, sc.maps.fullHeight, 1, {} );
   const it = plan.items[0];
   const buf = I.MLRNewCaptureBuffers( sc.maps.width*sc.maps.height );
   const binR = Math.max( 1.2, sc.maps.factor/2 )/300;
   const run = Math.round( 0.064/binR );
   const nb = Math.ceil( 1.1/binR );
   const out = {};
   for ( const key of KEYS )
   {
      const [ m, n ] = key.split( "," ).map( Number );
      const ring = I.MLRInteriorRingCells( sc.tile, it, m, n, buf, 0.1 );
      const cnt = new Float64Array( 8*nb );
      const sum = new Float64Array( 8*nb );
      for ( let t = 0; t < ring.q.length; ++t )
      {
         const b = Math.floor( ring.rho[t]/binR );
         if ( ring.half[t] !== 1 || b >= nb )
            continue;
         let a = ring.phi[t];
         if ( a < 0 )
            a += 2*Math.PI;
         const s = Math.min( 7, Math.floor( a/(Math.PI/4) ) );
         cnt[s*nb + b] += 1;
         sum[s*nb + b] += sc.maps.mean[0][ring.q[t]] - sc.sky - model[ring.q[t]];
      }
      let ss = 0;
      let c = 0;
      for ( let s = 0; s < 8; ++s )
         for ( let b = 0; b < nb; ++b )
         {
            const rho = (b + 0.5)*binR;
            if ( rho < 0.35 || rho > 0.95 || cnt[s*nb + b] < 6 )
               continue;
            let sm = 0;
            let cm = 0;
            for ( let d = -run; d <= run; ++d )
               if ( b + d >= 0 && b + d < nb && cnt[s*nb + b + d] >= 6 )
               {
                  sm += sum[s*nb + b + d]/cnt[s*nb + b + d];
                  ++cm;
               }
            const v = sum[s*nb + b]/cnt[s*nb + b] - sm/cm;
            ss += v*v;
            ++c;
         }
      out[key] = Math.sqrt( ss/c );
   }
   return out;
}

let s_fit = null;
function RingsFit()
{
   if ( s_fit === null )
      s_fit = StageFit( RingsSpec() );
   return s_fit;
}

Test( "ownRings (hard): each rippled disc keeps a table, the plain one none; rings on lower the held-out contour by 40 %; 0 is bit for bit", () =>
{
   const sc = RingsFit();
   const L = sc.lattice;
   assert.ok( L.ownRings !== undefined && L.ownRings.report.length === 8, JSON.stringify( L.ownRings && L.ownRings.report ) );
   for ( const d of L.ownRings.report )
   {
      const rippled = PHASE[d.order] !== null;
      assert.equal( d.kept, rippled, d.order + ": " + (d.after/d.before).toFixed( 3 ) );
      assert.equal( L.ownRings.tables[d.order] !== undefined, rippled, d.order + " table" );
   }
   const off = Layer( sc, L, { ownRings: 0 } );
   const on = Layer( sc, L, { ownRings: 1 } );
   const c0 = Contour( sc, off );
   const c1 = Contour( sc, on );
   const ratios = KEYS.filter( k => PHASE[k] !== null ).map( k => c1[k]/c0[k] );
   console.log( "      contour on/off, rippled discs: " + ratios.map( r => r.toFixed( 2 ) ).join( " " ) + "; plain " +
                (c1["-1,-1"]/c0["-1,-1"]).toFixed( 3 ) );
   assert.ok( ratios.every( r => r <= 0.6 ), "rings on: " + ratios.join( ", " ) );
   // 0 (and no adjust): bit for bit the layer of the same lattice without ownRings
   const bare = Object.assign( {}, L );
   delete bare.ownRings;
   const ref = Layer( sc, bare );
   const none = Layer( sc, L );
   for ( let q = 0; q < ref.length; ++q )
      if ( !Object.is( ref[q], off[q] ) || !Object.is( ref[q], none[q] ) )
         assert.fail( "rings off differs at cell " + q );
   // MLRRegressionOptions( "m11c" ): no rings measured
   const old = StageFit( RingsSpec(), I.MLRRegressionOptions( "m11c", { ref: 0 } ) );
   assert.equal( old.lattice.ownRings, undefined, "m11c: no ownRings" );
}, { slow: true } );

Test( "ownRingsSky: a concentric arc is the documented risk (0.15 to 0.55 absorbed), a blob and a filament lose little; rings off none", () =>
{
   const sc0 = RingsFit();
   const g = I.MLRLatticeGeometry( sc0.lattice );
   const C = ( m, n ) => I.MLRInteriorDiscCentre( sc0.star, g, m, n );
   const level = 0.45;                      // half the discs' brightness (the stepped interior's mean 0.9)
   const w = 0.035*300/2.355;               // 0.035 radii wide (full width at half height)
   const arcC = C( 1, 0 );
   const blobC = C( 0, 1 );
   const filC = C( -1, 0 );
   const blobAt = { x: blobC.x + 0.6*300*Math.cos( 0.4 ), y: blobC.y + 0.6*300*Math.sin( 0.4 ) };
   const Features = ( x, y ) =>
   {
      const a = Math.hypot( x - arcC.x, y - arcC.y );
      const t = Math.atan2( y - arcC.y, x - arcC.x );
      const dt = Math.abs( ((t - 3.5 + 3*Math.PI) % (2*Math.PI)) - Math.PI );
      const arc = (dt <= Math.PI/6) ? level*Math.exp( -0.5*Math.pow( (a - 0.65*300)/w, 2 ) ) : 0;
      const blob = level*Math.exp( -0.5*(Math.pow( x - blobAt.x, 2 ) + Math.pow( y - blobAt.y, 2 ))/Math.pow( 0.25*300, 2 ) );
      // a straight filament 0.5 radii from the (-1,0) disc's centre, at 20 degrees
      const along = Math.hypot( x - filC.x, y - filC.y ) < 1.1*300;
      const dist = (x - filC.x)*Math.sin( 0.35 ) - (y - filC.y)*Math.cos( 0.35 ) - 0.5*300;
      const fil = along ? level*Math.exp( -0.5*dist*dist/(w*w) ) : 0;
      return { arc, blob, fil };
   };
   const All = ( x, y ) =>
   {
      const f = Features( x, y );
      return f.arc + f.blob + f.fil;
   };
   const sc1 = StageFit( RingsSpec( All ) );
   const absorbed = {};
   for ( const rings of [ 0, 1 ] )
   {
      const d0 = Layer( sc0, sc0.lattice, { ownRings: rings } );
      const d1 = Layer( sc1, sc1.lattice, { ownRings: rings } );
      const num = { arc: 0, blob: 0, fil: 0 };
      const den = { arc: 0, blob: 0, fil: 0 };
      for ( let j = 0; j < sc1.maps.height; ++j )
         for ( let i = 0; i < sc1.maps.width; ++i )
         {
            const q = j*sc1.maps.width + i;
            const f = Features( I.MLRTileCentre( 0, i, 2 ), I.MLRTileCentre( 0, j, 2 ) );
            for ( const k of [ "arc", "blob", "fil" ] )
            {
               num[k] += (d1[q] - d0[q])*f[k];
               den[k] += f[k]*f[k];
            }
         }
      absorbed[rings] = { arc: num.arc/den.arc, blob: num.blob/den.blob, fil: num.fil/den.fil };
   }
   console.log( "      absorbed, rings on: " + JSON.stringify( absorbed[1], ( k, v ) => (typeof v === "number") ? Number( v.toFixed( 3 ) ) : v ) +
                "; off: " + JSON.stringify( absorbed[0], ( k, v ) => (typeof v === "number") ? Number( v.toFixed( 3 ) ) : v ) );
   assert.ok( absorbed[1].arc >= 0.15 && absorbed[1].arc <= 0.55, "the arc: " + absorbed[1].arc );
   assert.ok( Math.abs( absorbed[1].blob ) <= 0.03, "the blob: " + absorbed[1].blob );
   assert.ok( Math.abs( absorbed[1].fil ) <= 0.12, "the filament: " + absorbed[1].fil );
   for ( const k of [ "arc", "blob", "fil" ] )
      assert.ok( Math.abs( absorbed[0][k] ) <= 0.02, "rings off, " + k + ": " + absorbed[0][k] );
}, { slow: true } );

// ----------------------------------------------------------------------------
// EOF MLRInteriorRings.test.js - Released 2026-12-02
