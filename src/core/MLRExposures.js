// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRExposures.js - Released 2027-01-01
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
 * The exposures of a master, apart (D431, design 7.92; R84). A master of many
 * nights holds the pattern at several places: a meridian flip turns the camera,
 * and between two seasons the pattern can shift. In the master they lie on each
 * other and on the nebula. The exposures themselves tell them apart: each has
 * the pattern at one place, and the sky is the same in all of them. So the
 * difference of two groups of exposures holds no nebula at all, only the
 * reflections, once bright and once dark.
 *
 *    MLRExposureSplat()    an exposure's pixels laid on the image's cells by
 *                          the matrix of its registration
 *    MLRExposureMatch()    its brightness and its sky made the image's
 *    MLRExposuresPlaces()  where the pattern is in each of them
 *    MLRExposuresGroups()  the two or three places they fall into
 *    MLRExposuresParts()   and how far they spread there: the pattern drifts and
 *                          turns a little during a night and from night to night
 *    MLRExposuresStacks()  a stack for each place, and the differences
 *    MLRFindExposures()    the last three in one call, for MLRFitEdges()
 *
 * An exposure here is { cells (Float32Array on the maps' cells, NaN where it
 * has nothing), turn (0 or 180), rotation (the camera's angle past it, degrees),
 * weight (of the integration), time (ms, or 0: not known) }. Its file's name and
 * path never come here.
 *
 * Core code: ES2020, typed arrays and plain objects only; no PJSR.
 */

#ifndef __MLRExposures_js
#define __MLRExposures_js

#include "MLRStack.js"

var MLR_EXPOSURES_OPTIONS = {
   least:        8,        // so many exposures at least
   join:         2,        // the places are measured on cells so many times as wide
   patch:        1.3,      // a reflection's cells reach so many radii
   steps:        6,        // the pattern is drawn at so many places to either side,
   step:         0.0467,   // so many radii apart
   edge:         0.06,     // with edges so wide (radii): the image's own are blurred by the places it holds
   rounds:       6,
   wider:        [ 0.8, 0.9, 1, 1.1, 1.25, 1.5 ],   // all places so many times as far apart are tried in each
   alike:        0.3,      // a reflection's strength is held to that of all of them, by this share of their mean weight
   sure:         0.035,    // how well a place must be known (radii); else exposures are taken together
   together:     [ 1, 2, 4, 8, 16 ],
   gapHours:     8,        // but not over such a gap
   apart:        0.07,     // places closer than this are one (radii)
   minShare:     0.04,     // and one with less of the light than this is left out
   part:         0.012,    // a place's exposures are drawn in parts that spread by so much at most (radii, root mean square)
   parts:        3,        // so many parts of a place at most
   clip:         3.2,      // a cell of an exposure this many times its noise off the others' median is left out
   clipBright:   0.12,     // (more where the image is bright: the stars differ from night to night)
   refused:      0.25      // more exposures than this that do not fit the image: another image's
};

// ----------------------------------------------------------------------------
// One exposure
// ----------------------------------------------------------------------------

/*
 * The inverse of a 3 x 3 matrix (nine numbers by rows), or null.
 */
function MLRExposureInverse( m )
{
   const a = m[4]*m[8] - m[5]*m[7];
   const b = m[5]*m[6] - m[3]*m[8];
   const c = m[3]*m[7] - m[4]*m[6];
   const d = m[0]*a + m[1]*b + m[2]*c;
   if ( !(Math.abs( d ) > 1e-12) )
      return null;
   return [ a, m[2]*m[7] - m[1]*m[8], m[1]*m[5] - m[2]*m[4],
            b, m[0]*m[8] - m[2]*m[6], m[2]*m[3] - m[0]*m[5],
            c, m[1]*m[6] - m[0]*m[7], m[0]*m[4] - m[1]*m[3] ].map( v => v/d );
}

/*
 * The pixels data of an exposure (w x h) as means over the cells (factor
 * pixels) of an image of width x height; matrix: from the image's coordinates
 * to the exposure's, as WBPP's log has it (null: the exposure is registered).
 * Cells with less than half of their pixels are NaN.
 */
function MLRExposureSplat( data, w, h, matrix, width, height, factor )
{
   const W = MLRReducedSize( width, factor );
   const H = MLRReducedSize( height, factor );
   const sum = new Float64Array( W*H );
   const count = new Uint32Array( W*H );
   const M = (matrix === null) ? [ 1, 0, 0, 0, 1, 0, 0, 0, 1 ] : MLRExposureInverse( matrix );
   const out = new Float32Array( W*H ).fill( NaN );
   if ( M === null )
      return out;
   const per = 1/factor;
   for ( let y = 0; y < h; ++y )
   {
      const row = y*w;
      const x0 = M[1]*y + M[2];
      const y0 = M[4]*y + M[5];
      const z0 = M[7]*y + M[8];
      for ( let x = 0; x < w; ++x )
      {
         const v = data[row + x];
         // nothing there (a registered frame's border), or not a number
         if ( !(v !== 0) || v !== v )
            continue;
         const z = 1/(M[6]*x + z0);
         const X = Math.floor( (M[0]*x + x0)*z + 0.5 );
         const Y = Math.floor( (M[3]*x + y0)*z + 0.5 );
         if ( X < 0 || Y < 0 || X >= width || Y >= height )
            continue;
         const q = Math.floor( Y*per )*W + Math.floor( X*per );
         sum[q] += v;
         ++count[q];
      }
   }
   const half = 0.5*factor*factor;
   for ( let j = 0, q = 0; j < H; ++j )
   {
      const high = Math.min( factor, height - j*factor );
      for ( let i = 0; i < W; ++i, ++q )
         if ( count[q] >= half*(high*Math.min( factor, width - i*factor ))/(factor*factor) )
            out[q] = sum[q]/count[q];
   }
   return out;
}

/*
 * The cells of an exposure made comparable with the image's (cells and master,
 * W x H): cells = a*master + a surface of the third degree (each night has its
 * own gradient), found from the cells of the sky, the nebula and the wings of
 * the stars, those that differ left out. cells is changed to what the image
 * would have been. Returns { ok, scale, noise (of a cell), alike (how much of the
 * image's own structure is in it, 0 to 1) }.
 */
function MLRExposureMatch( cells, master, W, H )
{
   const out = { ok: false, scale: NaN, noise: NaN, alike: 0 };
   const has = [];
   for ( let q = 0; q < W*H; ++q )
      if ( cells[q] === cells[q] && master[q] === master[q] && master[q] !== 0 )
         has.push( q );
   if ( has.length < 0.2*W*H || has.length < 1000 )
      return out;
   // at most so many cells, evenly
   const every = Math.max( 1, Math.floor( has.length/40000 ) );
   const levels = Float64Array.from( has.filter( ( q, k ) => k % every === 0 ), q => master[q] ).sort();
   const sky = levels[Math.floor( 0.5*levels.length )];
   const top = levels[Math.floor( 0.999*(levels.length - 1) )];
   const unit = Math.max( levels[Math.floor( 0.98*levels.length )] - sky, 1e-9 );
   const use = has.filter( ( q, k ) => k % every === 0 && master[q] <= top );
   const n = use.length;
   const B = 11;
   const A = new Float64Array( n*B );
   const y = new Float64Array( n );
   const Terms = ( i, j ) =>
   {
      const u = 2*(i + 0.5)/W - 1;
      const v = 2*(j + 0.5)/H - 1;
      return [ 1, u, v, u*u, u*v, v*v, u*u*u, u*u*v, u*v*v, v*v*v ];
   };
   for ( let t = 0; t < n; ++t )
   {
      const q = use[t];
      const i = q % W;
      A[t*B] = (master[q] - sky)/unit;
      Terms( i, (q - i)/W ).forEach( ( e, k ) => { A[t*B + 1 + k] = e; } );
      y[t] = cells[q]/unit;
   }
   const keep = new Uint8Array( n ).fill( 1 );
   const d = new Float64Array( n );
   let x = null;
   let s = NaN;
   for ( let round = 0; round < 8; ++round )
   {
      const N = new Float64Array( B*B );
      const b = new Float64Array( B );
      for ( let t = 0; t < n; ++t )
         if ( keep[t] )
            for ( let i = 0; i < B; ++i )
            {
               const e = A[t*B + i];
               b[i] += e*y[t];
               for ( let j = 0; j <= i; ++j )
                  N[i*B + j] += e*A[t*B + j];
            }
      for ( let i = 0; i < B; ++i )
         for ( let j = 0; j < i; ++j )
            N[j*B + i] = N[i*B + j];
      const L = MLRCholesky( N, B );
      if ( L === null )
         return out;
      x = MLRCholeskySolve( L, B, b );
      const list = [];
      for ( let t = 0; t < n; ++t )
      {
         let m = 0;
         for ( let i = 0; i < B; ++i )
            m += x[i]*A[t*B + i];
         d[t] = y[t] - m;
         if ( keep[t] )
            list.push( d[t] );
      }
      s = MLRMADSigma( list );
      for ( let t = 0; t < n; ++t )
         keep[t] = (Math.abs( d[t] ) < 3*s + 0.03*Math.max( 0, A[t*B] )) ? 1 : 0;
   }
   if ( !(x[0] > 0) || !(s > 0) )
      return out;
   // the image's own structure in it: of all cells, so that one that was cropped
   // or belongs to another field shows
   let sm = 0;
   let sd = 0;
   for ( let t = 0; t < n; ++t )
   {
      const m = x[0]*Math.min( A[t*B], 3 );
      sm += m*m;
      sd += Math.min( d[t]*d[t], 9*x[0]*x[0] );
   }
   out.alike = sm/(sm + sd);
   out.scale = x[0];
   out.noise = s*unit/x[0];
   out.ok = true;
   for ( let j = 0, q = 0; j < H; ++j )
      for ( let i = 0; i < W; ++i, ++q )
         if ( cells[q] === cells[q] )
         {
            const e = Terms( i, j );
            let m = 0;
            for ( let k = 0; k < 10; ++k )
               m += x[1 + k]*e[k];
            cells[q] = sky + (cells[q] - m*unit)/x[0];
         }
   return out;
}

// ----------------------------------------------------------------------------
// Where the pattern is in each
// ----------------------------------------------------------------------------

/*
 * Where the pattern of a scene (MLRStackScene()) is in each of the exposures,
 * against where it is in the image. master: the image's cells; mask: those that
 * count. The pattern, in the light the correction draws it in now (adjust, no stack
 * for the pattern key) but with sharp edges, is laid at places all around; what an exposure has more than the image, and the pattern the image
 * has, is compared with it. Then the image's own is made of those found, and all
 * is done again. Where the camera was turned a little between two nights (an
 * exposure's rotation), the whole pattern is turned about its star by as much, the
 * outer reflections move across; that is known and allowed for. Two halves of the reflections say how well a place is known:
 * where they do not agree, exposures of one night are taken together.
 *
 * Returns { places: [ [ x, y ] (px) per exposure ], turns (degrees, x towards y,
 * per exposure), error (px), together, fit (how much of the exposures' chi-square
 * the pattern takes there) }, or
 * null when no place can be told.
 */
function MLRExposuresPlaces( maps, scene, adjust, key, exposures, master, mask, o )
{
   const f = maps.factor;
   const join = o.join;
   const F = f*join;
   const W = Math.floor( maps.width/join );
   const H = Math.floor( maps.height/join );
   const R = scene.lattice.discRadius;
   const ctx = { lattice: scene.lattice, star: scene.item.star };
   const all = new Uint8Array( W*H );
   for ( let j = 0; j < H; ++j )
      for ( let i = 0; i < W; ++i )
      {
         let good = 1;
         for ( let b = 0; b < join; ++b )
            for ( let a = 0; a < join; ++a )
               good &= mask[(j*join + b)*maps.width + i*join + a];
         all[j*W + i] = good;
      }
   // the reflections as one sharp donut each, on a patch of the maps' cells
   const eps = (scene.lattice.epsilon > 0) ? scene.lattice.epsilon : 0;
   const sharp = MLRAdjustSetStack( adjust, key, { copies: [ [ 0, 0, 0.5 ], [ 0, 0, 0.5 ] ], hole: [ eps, (eps > 0) ? o.edge : 0, 0, 0 ], outer: [ 1, o.edge ],
                                                   orders: scene.discs.map( q => q.m + "," + q.n ) } );
   const discs = [];
   for ( const rr of scene.Discs( scene.Plan( sharp ), sharp ) )
   {
      let x = 0;
      let y = 0;
      rr.centres.forEach( ( c, k ) =>
      {
         x += rr.copies[k].weight*c.x;
         y += rr.copies[k].weight*c.y;
      } );
      const half = Math.ceil( 1.35*R/f ) + 2;
      const w = 2*half + 1;
      const tile = MLRNewTile( Math.round( MLRToReduced( x, f ) ) - half, Math.round( MLRToReduced( y, f ) ) - half, w, w, f );
      const v = MLRReflModel( tile, rr, [ 0, 0 ], 1, false ).values;
      // as means over the joined cells, whose middles may lie anywhere
      const m = new Float64Array( w*w );
      for ( let j = 0; j < w - 1; ++j )
         for ( let i = 0; i < w - 1; ++i )
         {
            const q = j*w + i;
            m[q] = (join === 1) ? v[q] : 0.25*(v[q] + v[q + 1] + v[q + w] + v[q + w + 1]);
         }
      const c = [];
      const reach = o.patch*R;
      for ( let j = Math.max( 0, Math.floor( (y - reach)/F ) ); j < Math.min( H, (y + reach)/F + 1 ); ++j )
         for ( let i = Math.max( 0, Math.floor( (x - reach)/F ) ); i < Math.min( W, (x + reach)/F + 1 ); ++i )
            if ( all[j*W + i] && Math.hypot( (i + 0.5)*F - 0.5 - x, (j + 0.5)*F - 0.5 - y ) < reach )
               c.push( j*W + i );
      discs.push( { x, y, w, m, x0: tile.x0, y0: tile.y0, idx: Int32Array.from( c ), motion: MLRStackMotion( ctx, rr.m, rr.n ),
                    off: { x: x - scene.item.star.x, y: y - scene.item.star.y }, area: Math.PI*reach*reach/(F*F) } );
   }
   const whole = discs.filter( d => d.idx.length > 0.4*d.area && d.idx.length > 60 );
   if ( whole.length < 2 )
      return null;
   whole.forEach( d =>
   {
      d.Q = MLRStackBackground( d.idx, W, H );
      d.peak = d.m.reduce( ( s, v ) => Math.max( s, v ), 0 );
   } );
   // the two halves: the brightest reflections shared out one by one
   const bright = whole.map( d => d.m.reduce( ( s, v ) => s + v*v, 0 ) );
   whole.map( ( d, k ) => k ).sort( ( a, b ) => bright[b] - bright[a] ).forEach( ( k, i ) => { whole[k].half = (i % 4 === 0 || i % 4 === 3) ? 0 : 1; } );
   // the pattern at the places
   const S = o.steps;
   const side = 2*S + 1;
   const N = side*side;
   const step = o.step*R;
   const At = ( d, x, y ) =>
   {
      // d's patch m, whose value q is the mean about its cells' common corner
      const u = MLRToReduced( x, f ) - d.x0 - (join - 1)/2;
      const v = MLRToReduced( y, f ) - d.y0 - (join - 1)/2;
      const i = Math.floor( u );
      const j = Math.floor( v );
      if ( i < 0 || j < 0 || i >= d.w - 2 || j >= d.w - 2 )
         return 0;
      const a = u - i;
      const b = v - j;
      const q = j*d.w + i;
      return (1 - b)*((1 - a)*d.m[q] + a*d.m[q + 1]) + b*((1 - a)*d.m[q + d.w] + a*d.m[q + d.w + 1]);
   };
   // reflections that reach into each other's cells
   const near = whole.map( d => discs.filter( e => Math.hypot( e.x - d.x, e.y - d.y ) < (1 + o.patch + 2*S*o.step)*R ) );
   const T = [];
   for ( let g = 0; g < N; ++g )
   {
      MLRHeartbeat( "exposures" );
      const cx = (g % side - S)*step;
      const cy = (Math.floor( g/side ) - S)*step;
      T.push( whole.map( ( d, k ) =>
      {
         const t = new Float64Array( d.idx.length );
         for ( const e of near[k] )
         {
            const mx = e.motion[0]*cx + e.motion[1]*cy;
            const my = e.motion[2]*cx + e.motion[3]*cy;
            for ( let p = 0; p < t.length; ++p )
            {
               const i = d.idx[p] % W;
               t[p] += At( e, (i + 0.5)*F - 0.5 - mx, ((d.idx[p] - i)/W + 0.5)*F - 0.5 - my );
            }
         }
         return MLRStackProject( d.Q, t );
      } ) );
   }
   const Dot = ( a, b ) =>
   {
      let s = 0;
      for ( let p = 0; p < a.length; ++p )
         s += a[p]*b[p];
      return s;
   };
   whole.forEach( ( d, k ) =>
   {
      d.G = new Float64Array( N*N );
      for ( let g = 0; g < N; ++g )
      {
         MLRHeartbeat( "exposures" );
         for ( let h = 0; h <= g; ++h )
            d.G[h*N + g] = d.G[g*N + h] = Dot( T[g][k], T[h][k] );
      }
      // px of the place for a turn of one radian
      const det = d.motion[0]*d.motion[3] - d.motion[1]*d.motion[2];
      d.across = [ (-d.motion[3]*d.off.y - d.motion[1]*d.off.x)/det, (d.motion[2]*d.off.y + d.motion[0]*d.off.x)/det ];
   } );
   // what each exposure has more than the image, against them
   const rows = exposures.map( e =>
   {
      MLRHeartbeat( "exposures" );
      return whole.map( ( d, k ) =>
      {
         const y = new Float64Array( d.idx.length );
         for ( let p = 0; p < y.length; ++p )
         {
            const i = d.idx[p] % W;
            const at = ((d.idx[p] - i)/W)*join*maps.width + i*join;
            let s = 0;
            let c = 0;
            for ( let b = 0; b < join; ++b )
               for ( let a = 0; a < join; ++a )
               {
                  const q = at + b*maps.width + a;
                  if ( e.cells[q] === e.cells[q] )
                  {
                     s += e.cells[q] - master[q];
                     ++c;
                  }
               }
            y[p] = (c > 0) ? s/c : 0;
         }
         // (what stands out more than noise and the pattern itself do is a star or a trail)
         const s = 4*MLRMADSigma( y ) + d.peak;
         for ( let p = 0; p < y.length; ++p )
            y[p] = Math.max( -s, Math.min( s, y[p] ) );
         MLRStackProject( d.Q, y );
         return Float64Array.from( T, t => Dot( t[k], y ) );
      } );
   } );
   // a place between the drawn ones: [ [ node, how much ] ]
   const Nodes = c =>
   {
      const u = Math.max( 0, Math.min( side - 1.000001, c[0]/step + S ) );
      const v = Math.max( 0, Math.min( side - 1.000001, c[1]/step + S ) );
      const i = Math.floor( u );
      const j = Math.floor( v );
      const g = j*side + i;
      return [ [ g, (1 - u + i)*(1 - v + j) ], [ g + 1, (u - i)*(1 - v + j) ], [ g + side, (1 - u + i)*(v - j) ], [ g + side + 1, (u - i)*(v - j) ] ];
   };
   // the best place by what the pattern takes of the chi-square at the drawn
   // ones: the top of the parabola about the best of them
   const Best = s =>
   {
      let best = 0;
      for ( let g = 1; g < N; ++g )
         if ( s[g] > s[best] )
            best = g;
      if ( !(s[best] > 0) )
         return null;
      const i = best % side;
      const j = (best - i)/side;
      if ( i === 0 || j === 0 || i === side - 1 || j === side - 1 )
         return null;
      const gx = 0.5*(s[best + 1] - s[best - 1]);
      const gy = 0.5*(s[best + side] - s[best - side]);
      const xx = s[best + 1] + s[best - 1] - 2*s[best];
      const yy = s[best + side] + s[best - side] - 2*s[best];
      const xy = 0.25*(s[best + side + 1] + s[best - side - 1] - s[best + side - 1] - s[best - side + 1]);
      const det = xx*yy - xy*xy;
      if ( !(det > 0) )
         return [ (i - S)*step, (j - S)*step ];
      const Hold = v => Math.max( -1, Math.min( 1, v ) );
      return [ (i - S + Hold( -(yy*gx - xy*gy)/det ))*step, (j - S + Hold( -(xx*gy - xy*gx)/det ))*step ];
   };
   const total = exposures.reduce( ( s, e ) => s + e.weight, 0 );
   // how far the pattern is turned in each, from the image's own (degrees)
   const angle = exposures.reduce( ( s, e ) => s + e.weight*(e.rotation || 0), 0 )/total;
   const turns = exposures.map( e => angle - (e.rotation || 0) );
   // a reflection's row a and matrix M, had it not been turned (t radians)
   const Unturned = ( d, a, M, t ) =>
   {
      const out = { a: new Float64Array( N ), m: new Float64Array( N ) };
      for ( let g = 0; g < N; ++g )
      {
         const at = Nodes( [ (g % side - S)*step + t*d.across[0], (Math.floor( g/side ) - S)*step + t*d.across[1] ] );
         for ( const [ q, e ] of at )
         {
            out.a[g] += e*a[q];
            for ( const [ r, f ] of at )
               out.m[g] += e*f*M[q*N + r];
         }
      }
      return out;
   };
   for ( const together of o.together )
   {
      const bunches = MLRExposuresBunches( exposures, together, o );
      const joined = bunches.map( b =>
      {
         const w = b.reduce( ( s, k ) => s + exposures[k].weight, 0 );
         return { b, w, t: b.reduce( ( s, k ) => s + turns[k]*exposures[k].weight, 0 )/w*Math.PI/180, A: whole.map( ( d, i ) =>
         {
            const a = new Float64Array( N );
            for ( const k of b )
               for ( let g = 0; g < N; ++g )
                  a[g] += rows[k][i][g]*exposures[k].weight/w;
            return a;
         } ) };
      } );
      // the drawn places next to where the pattern is in a reflection for each
      const Of = ( d, places ) => places.map( ( c, k ) => Nodes( [ c[0] + joined[k].t*d.across[0], c[1] + joined[k].t*d.across[1] ] ) );
      // the image's own pattern from the places, against the drawn ones; and how
      // the exposures, less the image, lie against what they have more than it:
      // b (together with it), m (it with itself)
      const Laid = places => whole.map( ( d, i ) =>
      {
         const at = Of( d, places );
         const image = new Float64Array( N );
         at.forEach( ( list, k ) =>
         {
            for ( const [ g, e ] of list )
               image[g] += e*joined[k].w/total;
         } );
         const a = new Float64Array( N );
         let own = 0;
         for ( let h = 0; h < N; ++h )
            if ( image[h] !== 0 )
               for ( let g = 0; g < N; ++g )
                  a[g] += d.G[g*N + h]*image[h];
         for ( let g = 0; g < N; ++g )
            own += a[g]*image[g];
         let b = 0;
         let m = own;
         at.forEach( ( list, k ) =>
         {
            const w = joined[k].w/total;
            const y = joined[k].A[i];
            for ( const [ g, e ] of list )
            {
               b += w*e*y[g];
               m -= 2*w*e*a[g];
               for ( const [ h, f ] of list )
                  m += w*e*f*d.G[g*N + h];
            }
            for ( let g = 0; g < N; ++g )
               if ( image[g] !== 0 )
                  b -= w*image[g]*y[g];
         } );
         return { a, b, m: Math.max( 0, m ) };
      } );
      // how strong every reflection is against the drawn one: by all of them, as
      // far as it does not say it itself; and what that takes of the chi-square
      const Strength = image =>
      {
         const b = image.reduce( ( s, q ) => s + q.b, 0 );
         const m = image.reduce( ( s, q ) => s + q.m, 0 );
         if ( !(b > 0) || !(m > 0) )
            return { each: image.map( () => 1 ), gain: 0 };
         const hold = o.alike*m/image.length;
         const each = image.map( q => Math.max( 0.2*b/m, Math.min( 5*b/m, (q.b + hold*b/m)/(q.m + hold) ) ) );
         return { each, gain: each.reduce( ( s, a, k ) => s + 2*a*image[k].b - a*a*image[k].m, 0 ) };
      };
      let places = joined.map( () => [ 0, 0 ] );
      let error = Infinity;
      let fit = 0;
      let strength = whole.map( () => 1 );
      for ( let round = 0; round < o.rounds; ++round )
      {
         MLRHeartbeat( "exposures" );
         const image = Laid( places );
         const apart = [];
         places = joined.map( q =>
         {
            const X = [ new Float64Array( N ), new Float64Array( N ) ];
            whole.forEach( ( d, k ) =>
            {
               const a = strength[k];
               const u = Unturned( d, q.A[k].map( ( v, g ) => v + a*image[k].a[g] ), d.G, q.t );
               for ( let g = 0; g < N; ++g )
                  X[d.half][g] += 2*a*u.a[g] - a*a*u.m[g];
            } );
            const c = Best( X[0].map( ( v, g ) => v + X[1][g] ) );
            const c0 = Best( X[0] );
            const c1 = Best( X[1] );
            // (of the mean of the two: half their distance, by axis)
            apart.push( (c0 === null || c1 === null) ? Infinity : Math.hypot( c0[0] - c1[0], c0[1] - c1[1] )/2/Math.SQRT2 );
            return c;
         } );
         const known = places.map( ( c, k ) => k ).filter( k => places[k] !== null );
         if ( known.length === 0 )
            break;
         const w = known.reduce( ( s, k ) => s + joined[k].w, 0 );
         const mean = [ 0, 1 ].map( i => known.reduce( ( s, k ) => s + joined[k].w*places[k][i], 0 )/w );
         places = places.map( c => (c === null) ? [ 0, 0 ] : [ c[0] - mean[0], c[1] - mean[1] ] );
         error = (known.length < 0.7*places.length) ? Infinity : MLRMedian( apart );
         // a pattern twice as strong at half the distances looks almost the same:
         // the rounds would take long to tell them apart
         let best = null;
         for ( const f of o.wider )
         {
            const wide = places.map( c => [ f*c[0], f*c[1] ] );
            const q = Strength( Laid( wide ) );
            if ( best === null || q.gain > best.gain )
               best = { gain: q.gain, each: q.each, wide };
         }
         places = best.wide;
         strength = best.each;
         fit = best.gain;
      }
      if ( error <= o.sure*R )
      {
         const out = exposures.map( () => null );
         joined.forEach( ( q, k ) => { q.b.forEach( e => { out[e] = places[k]; } ); } );
         return { places: out, turns, error, together, fit };
      }
   }
   return null;
}

/*
 * The exposures (their numbers) in bunches of so many, one after another in
 * time, of one orientation and without a longer gap between them.
 */
function MLRExposuresBunches( exposures, together, o )
{
   const out = [];
   for ( const turn of [ 0, 180 ] )
   {
      const list = exposures.map( ( e, k ) => k ).filter( k => exposures[k].turn === turn ).sort( ( a, b ) => (exposures[a].time - exposures[b].time) || (a - b) );
      let b = [];
      for ( const k of list )
      {
         if ( b.length >= together || (b.length > 0 && Math.abs( exposures[k].time - exposures[b[b.length - 1]].time ) > 3600000*o.gapHours) )
         {
            out.push( b );
            b = [];
         }
         b.push( k );
      }
      if ( b.length > 0 )
         out.push( b );
   }
   return out;
}

/*
 * The groups the exposures fall into by the pattern's places (px) and the
 * camera's orientation: [ { x, y, share, list (the exposures' numbers), turn (null: both) } ],
 * the heaviest first, MLR_STACK_MAX_COPIES at most; their shares sum to 1 and
 * their middle is at 0. Groups with little light are left out.
 */
function MLRExposuresGroups( exposures, places, R, o )
{
   let groups = exposures.map( ( e, k ) => ( { x: places[k][0], y: places[k][1], w: e.weight, list: [ k ], turn: e.turn } ) ).filter( g => g.w > 0 );
   const total = groups.reduce( ( s, g ) => s + g.w, 0 );
   const Merge = ( a, b ) => ( { x: (a.w*a.x + b.w*b.x)/(a.w + b.w), y: (a.w*a.y + b.w*b.y)/(a.w + b.w), w: a.w + b.w,
                                 list: a.list.concat( b.list ), turn: (a.turn === b.turn) ? a.turn : null } );
   // the two that lie nearest, as long as Cost() has one below the limit
   const Together = ( limit, Cost ) =>
   {
      for ( ;; )
      {
         let best = null;
         for ( let i = 0; i < groups.length; ++i )
            for ( let j = 0; j < i; ++j )
            {
               const c = Cost( groups[i], groups[j] );
               if ( c < limit && (best === null || c < best.c) )
                  best = { c, i, j };
            }
         if ( best === null )
            return;
         const g = Merge( groups[best.i], groups[best.j] );
         groups = groups.filter( ( q, k ) => k !== best.i && k !== best.j ).concat( [ g ] );
      }
   };
   const Far = ( a, b ) => Math.hypot( a.x - b.x, a.y - b.y );
   Together( o.apart*R, ( a, b ) => (a.turn === b.turn) ? Far( a, b ) : Infinity );
   Together( o.apart*R, Far );
   groups = groups.filter( g => g.w >= o.minShare*total );
   while ( groups.length > MLR_STACK_MAX_COPIES )
   {
      const Cost = ( a, b ) => a.w*b.w/(a.w + b.w)*Far( a, b )*Far( a, b );
      let least = Infinity;
      groups.forEach( ( a, i ) => { groups.forEach( ( b, j ) => { if ( j < i ) least = Math.min( least, Cost( a, b ) ); } ); } );
      const count = groups.length;
      Together( least*(1 + 1e-9) + 1e-12, ( a, b ) => (groups.length === count) ? Cost( a, b ) : Infinity );
   }
   const kept = groups.reduce( ( s, g ) => s + g.w, 0 );
   const mean = [ "x", "y" ].map( k => groups.reduce( ( s, g ) => s + g.w*g[k], 0 )/kept );
   return groups.sort( ( a, b ) => b.w - a.w ).map( g =>
      ( { x: g.x - mean[0], y: g.y - mean[1], share: g.w/kept, list: g.list.sort( ( a, b ) => a - b ), turn: g.turn } ) );
}

/*
 * The exposures of a group (list, their numbers) in parts that lie together: [ [
 * dx, dy (px, from the group's middle), turn (degrees), share (sum 1) ] ]. reach:
 * how far from the star (px) a turn counts, to weigh it against a shift.
 */
function MLRExposuresParts( exposures, places, turns, list, reach, R, o )
{
   const per = reach*Math.PI/180;
   let parts = list.map( k => ( { x: places[k][0], y: places[k][1], t: turns[k], w: exposures[k].weight } ) );
   const total = parts.reduce( ( s, p ) => s + p.w, 0 );
   const mean = [ "x", "y" ].map( k => parts.reduce( ( s, p ) => s + p.w*p[k], 0 )/total );
   const Cost = ( a, b ) => a.w*b.w/(a.w + b.w)*((a.x - b.x)*(a.x - b.x) + (a.y - b.y)*(a.y - b.y) + per*per*(a.t - b.t)*(a.t - b.t));
   const most = Math.min( MLR_STACK_MAX_PARTS, Math.max( 1, o.parts ) );
   const limit = total*o.part*o.part*R*R;
   let spread = 0;
   while ( parts.length > 1 )
   {
      let best = null;
      for ( let i = 1; i < parts.length; ++i )
         for ( let j = 0; j < i; ++j )
         {
            const c = Cost( parts[i], parts[j] );
            if ( best === null || c < best.c )
               best = { c, i, j };
         }
      if ( parts.length <= most && spread + best.c > limit )
         break;
      spread += best.c;
      const a = parts[best.i];
      const b = parts[best.j];
      const w = a.w + b.w;
      parts = parts.filter( p => p !== a && p !== b ).concat( [ { x: (a.w*a.x + b.w*b.x)/w, y: (a.w*a.y + b.w*b.y)/w, t: (a.w*a.t + b.w*b.t)/w, w } ] );
   }
   return parts.sort( ( a, b ) => b.w - a.w ).map( p => [ p.x - mean[0], p.y - mean[1], p.t, p.w/total ] );
}

// ----------------------------------------------------------------------------
// The stacks and their differences
// ----------------------------------------------------------------------------

/*
 * The differences between stacks with the shares W (sum 1) that hold all there
 * is to know of them without the sky: one less than there are stacks, each with
 * shares that sum to 0, with the same noise as each other and independent of
 * each other when a stack's noise goes with its share.
 */
function MLRExposuresContrasts( W )
{
   const n = W.length;
   const rows = [];
   const Dot = ( a, b ) => a.reduce( ( s, v, k ) => s + v*b[k]/W[k], 0 );
   for ( let r = 1; r < n; ++r )
   {
      let a = W.map( ( w, k ) => (k < r) ? 1 : ((k === r) ? -r : 0) );
      for ( const b of rows )
      {
         const d = Dot( a, b );
         a = a.map( ( v, k ) => v - d*b[k] );
      }
      const s = Math.sqrt( Dot( a, a ) );
      rows.push( a.map( v => v/s ) );
   }
   return rows;
}

/*
 * The stack of each group's exposures by weight, cells that differ from the
 * others' median left out, and their differences: { planes: [ { data, shares }
 * ], usable } (the cells with something in every stack, none of them a star's). noise: of
 * an exposure's cell, one each.
 */
function MLRExposuresStacks( exposures, noise, groups, master, mask, o )
{
   const n = master.length;
   const levels = Float64Array.from( master.filter( v => v === v && v !== 0 ) ).sort();
   const sky = levels[Math.floor( levels.length/2 )];
   const usable = Uint8Array.from( mask );
   const stacks = groups.map( g =>
   {
      const out = new Float64Array( n );
      const v = new Float64Array( g.list.length );
      const total = g.list.reduce( ( s, k ) => s + exposures[k].weight, 0 );
      for ( let q = 0; q < n; ++q )
      {
         if ( (q & 16383) === 0 )
            MLRHeartbeat( "exposures" );
         if ( !usable[q] )
            continue;
         let c = 0;
         for ( const k of g.list )
         {
            const e = exposures[k].cells[q];
            if ( e === e )
               v[c++] = e;
         }
         if ( c === 0 )
         {
            usable[q] = 0;
            continue;
         }
         const list = v.subarray( 0, c ).sort();
         const median = (c % 2 === 1) ? list[(c - 1)/2] : 0.5*(list[c/2 - 1] + list[c/2]);
         const room = o.clipBright*Math.abs( median - sky );
         let s = 0;
         let w = 0;
         for ( const k of g.list )
         {
            const e = exposures[k].cells[q];
            if ( Math.abs( e - median ) < o.clip*noise[k] + room )
            {
               s += exposures[k].weight*e;
               w += exposures[k].weight;
            }
         }
         if ( w > 0.4*total )
            out[q] = s/w;
         else
            usable[q] = 0;
      }
      return out;
   } );
   const planes = MLRExposuresContrasts( groups.map( g => g.share ) ).map( shares =>
   {
      const data = new Float64Array( n );
      for ( let q = 0; q < n; ++q )
         if ( usable[q] )
            for ( let k = 0; k < shares.length; ++k )
               data[q] += shares[k]*stacks[k][q];
      return { data, shares };
   } );
   // stars move and breathe from night to night: what stands far out
   for ( const p of planes )
   {
      const list = [];
      for ( let q = 0; q < n; ++q )
         if ( usable[q] )
            list.push( p.data[q] );
      const s = MLRMADSigma( list );
      const m = MLRMedian( list );
      for ( let q = 0; q < n; ++q )
         if ( usable[q] && Math.abs( p.data[q] - m ) > 25*s )
            usable[q] = 0;
   }
   return { planes, usable };
}

/*
 * The places of the pattern key in the exposures of the image and their
 * differences, for MLRFitEdges(). exposures as in the file header, their cells
 * those of maps and not matched yet (they are changed); master: the image's
 * cells (means, its stars in it). options: ref (the channel), log( text ), any of
 * MLR_EXPOSURES_OPTIONS.
 *
 * Returns { found, reason (why not, a sentence), places: [ [ x, y (px), share ]
 * ], parts (MLRExposuresParts() of each place), planes, usable, groups: [ { x, y, share, count, turn } ], used, refused
 * (exposures), error (px), together, single (true: the pattern is at one place in
 * all of them) }.
 */
function MLRFindExposures( maps, result, adjust, key, exposures, master, options )
{
   const o = Object.assign( {}, MLR_EXPOSURES_OPTIONS );
   for ( const k in o )
      o[k] = MLROption( options, k, o[k] );
   const ref = MLROption( options, "ref", 0 );
   const Log = MLROption( options, "log", null ) || (() => {});
   const out = { found: false, reason: "", places: [], parts: null, planes: [], usable: null, groups: [], used: 0, refused: 0, error: NaN, together: 0, single: false };
   const No = text =>
   {
      out.reason = text;
      return out;
   };
   const single = MLRAdjustSetStack( adjust, key, null );
   const scene = MLRStackScene( maps, result, single, key, ref, null );
   if ( scene.reason !== undefined )
      return No( scene.reason );
   const used = [];
   const noise = [];
   for ( const e of exposures )
   {
      MLRHeartbeat( "exposures" );
      const m = MLRExposureMatch( e.cells, master, maps.width, maps.height );
      if ( m.ok && m.alike > 0.5 && e.weight > 0 )
      {
         used.push( e );
         noise.push( m.noise );
      }
   }
   out.used = used.length;
   out.refused = exposures.length - used.length;
   Log( out.used + " exposures match the image, " + out.refused + " do not" );
   if ( out.refused > o.refused*exposures.length )
      return No( out.refused + " of the " + exposures.length + " exposures do not lie as the image does: was it cropped or turned after the integration?" );
   if ( used.length < o.least )
      return No( "There are only " + used.length + " exposures; " + o.least + " are needed." );
   // the cells that count: no star
   const mask = Uint8Array.from( scene.usable );
   const stars = (maps.suppressedMask !== null && maps.suppressedMask !== undefined) ? maps.suppressedMask[ref] : null;
   if ( stars !== null && stars !== undefined )
      for ( let q = 0; q < mask.length; ++q )
         if ( stars[q] )
            mask[q] = 0;
   const at = MLRExposuresPlaces( maps, scene, single, key, used, master, mask, o );
   if ( at === null )
      return No( "The pattern is too faint in the single exposures to tell where it is in each of them." );
   const R = scene.lattice.discRadius;
   const groups = MLRExposuresGroups( used, at.places, R, o );
   out.error = at.error;
   out.together = at.together;
   out.groups = groups.map( g => ( { x: g.x, y: g.y, share: g.share, count: g.list.length, turn: g.turn } ) );
   out.each = at;
   Log( "places known to " + at.error.toFixed( 1 ) + " px (" + at.together + " together, " + at.fit.toExponential( 4 ) + "); " + groups.map( g => g.list.length + " at (" + g.x.toFixed( 1 ) + ", " +
        g.y.toFixed( 1 ) + ") px, " + ((g.turn === null) ? "both ways" : g.turn + " deg") + ", " + g.share.toFixed( 3 ) ).join( "; " ) );
   out.single = groups.length < 2;
   if ( out.single )
      return No( "The pattern is at the same place in all " + used.length + " exposures." );
   const s = MLRExposuresStacks( used, noise, groups, master, mask, o );
   out.found = true;
   out.places = groups.map( g => [ g.x, g.y, g.share ] );
   out.parts = groups.map( g => MLRExposuresParts( used, at.places, at.turns, g.list, MLRFirstOrderSpacing( scene.lattice.K, scene.lattice.s ), R, o ) );
   Log( "their parts [ dx, dy, turn, share ]: " + out.parts.map( l => l.map( p => "[ " + p.map( ( v, k ) => v.toFixed( (k < 2) ? 1 : 3 ) ).join( ", " ) + " ]" ).join( " " ) ).join( "; " ) );
   out.planes = s.planes;
   out.usable = s.usable;
   return out;
}

/*
 * What the exposures say, for the panel and the console: in one or two
 * sentences.
 */
function MLRExposuresText( x )
{
   if ( !x.found )
      return "The exposures were read. " + x.reason;
   const n = x.groups.map( g => g.count );
   const left = x.used - n.reduce( ( s, v ) => s + v, 0 );
   let far = 0;
   for ( const a of x.places )
      for ( const b of x.places )
         far = Math.max( far, Math.hypot( a[0] - b[0], a[1] - b[1] ) );
   return "The " + (x.used + x.refused) + " exposures were read: the pattern lies at " + n.length + " places in them, up to " + far.toFixed( 0 ) + " px apart (" +
          n.slice( 0, -1 ).join( ", " ) + " and " + n[n.length - 1] + " exposures" +
          ((left > 0) ? "; " + left + " that lie" + ((left === 1) ? "s" : "") + " elsewhere left out" : "") +
          ((x.refused > 0) ? "; " + x.refused + " that do" + ((x.refused === 1) ? "es" : "") + " not fit the image" : "") + ").";
}

#endif   // __MLRExposures_js

// ----------------------------------------------------------------------------
// EOF MLRExposures.js - Released 2027-01-01
// ----------------------------------------------------------------------------
