// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness, Node side (not shipped)
// ----------------------------------------------------------------------------
// spikes-node.js - Released 2026-11-29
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
 * The spike search of design 7.7 step 5 (M9) on one private sample, alone:
 * the lines found per vane angle, the crossings and their refinement, and
 * the M7 search started by hand at the right place (the design's check of
 * which of the M7 limits matters). Prints numbers only.
 *
 *    node tests/local/spikes-node.js <sample> [x,y] (the expected centre)
 */

"use strict";

const path = require( "node:path" );
const PJSRNode = require( "../../tools/pjsr-node.js" );
const XISF = require( "../../tools/xisf-node.js" );
const fs = require( "node:fs" );

const ROOT = path.resolve( __dirname, "..", ".." );
const C = PJSRNode.Load( path.join( ROOT, "tests", "local", "node-entry.js" ) ).context;
const name = process.argv[2];
const expect = (process.argv[3] || "").split( "," ).map( Number );
const config = JSON.parse( fs.readFileSync( path.join( ROOT, "tests", "local", "samples.json" ), "utf8" ) ).samples[name];
const file = path.join( ROOT, config.file );
const image = XISF.ReadXISFHeader( file ).images[0];
const channels = [];
for ( let c = 0; c < image.channels; ++c )
   channels.push( XISF.ReadXISFChannel( file, image, c ) );
const W = image.width;
const H = image.height;
const angles = (config.train !== undefined) ? config.train.spiderAnglesDeg : [ 40.0, 129.5 ];
const maps = C.MLRBuildMaps( channels, W, H, 8 );
const det = C.MLRDetectBrightStars( maps, { channels } );
console.log( "candidates", JSON.stringify( det.candidates.map( c => [ c.x, c.y, c.saturatedArea, Math.round( c.flux ) ] ) ) );
const t0 = Date.now();
const r = C.MLRSpikeSearch( maps, { anglesDeg: angles, skyModels: det.skyModels,
                                     stars: det.candidates.map( c => ( { x: c.x, y: c.y, r: 16 } ) ), perAngle: 8, region: (expect.length === 2) ? { x: expect[0], y: expect[1], r: 1800 } : null } );
console.log( "search " + ((Date.now() - t0)/1000).toFixed( 2 ) + " s" );
for ( const L of r.lines )
{
   const off = (expect.length === 2) ? (expect[0]*L.nx + expect[1]*L.ny - L.offset).toFixed( 1 ) : "-";
   console.log( "line base " + L.baseDeg + " angle " + L.angleDeg.toFixed( 2 ) + " z " + L.z.toFixed( 1 ) +
                " distance of the expected centre " + off );
}
for ( const X of r.crossings )
{
   const t1 = Date.now();
   const f = C.MLRSpikeRefine( channels, W, H, X, {} );
   console.log( "crossing (" + X.x.toFixed( 1 ) + ", " + X.y.toFixed( 1 ) + ") z " + X.z.toFixed( 1 ) + " refined " +
                (f.found ? "(" + f.x.toFixed( 2 ) + ", " + f.y.toFixed( 2 ) + ") +/- " + f.sigma.toFixed( 2 ) : "no") +
                " patch " + f.patchRadius + " lines " + f.lines.map( L => L.angleDeg.toFixed( 2 ) + "/" + L.count ).join( " " ) +
                ((expect.length === 2 && f.found) ? " off " + Math.hypot( f.x - expect[0], f.y - expect[1] ).toFixed( 2 ) + " px" : "") +
                " " + ((Date.now() - t1)/1000).toFixed( 1 ) + " s" );
}
if ( expect.length === 2 )
{
   // the M7 search started by hand at the expected centre
   for ( const [ label, o ] of [ [ "M7 as is", {} ], [ "M7, rInner 100 px", { rInner: 100 } ],
                                 [ "M7, rInner 100, rOuter 1500", { rInner: 100, rOuter: 1500 } ] ] )
   {
      const m = C.MLRSpikeCentre( channels, W, H, expect[0], expect[1], Object.assign( { anglesDeg: angles, rCore: 4, seedError: 8 }, o ) );
      console.log( label + ": found " + m.found + " present " + m.spikesPresent + " lines " + m.lines.length +
                   (m.found ? " (" + m.x.toFixed( 2 ) + ", " + m.y.toFixed( 2 ) + ") off " +
                              Math.hypot( m.x - expect[0], m.y - expect[1] ).toFixed( 2 ) : "") );
   }
}

// ----------------------------------------------------------------------------
// EOF spikes-node.js - Released 2026-11-29

for ( const p of r.pairs.filter( p => expect.length !== 2 || Math.hypot( p.x - expect[0], p.y - expect[1] ) < 300 ) ) console.log( "pair (" + p.x.toFixed( 1 ) + ", " + p.y.toFixed( 1 ) + ") ok " + p.ok + " z " + p.z.toFixed( 1 ) + " sides " + p.sides.map( v => v.toExponential( 2 ) ).join( " " ) );
if ( expect.length === 2 ) for ( const seed of [ [ 0, 0 ], [ 34, 18 ], [ -30, 25 ] ] ) { const f = C.MLRSpikeRefine( channels, W, H, { x: expect[0] + seed[0], y: expect[1] + seed[1] }, { anglesDeg: angles, wideHalfWidth: 48 } ); console.log( "refine from offset " + seed + ": found " + f.found + " patch " + f.patchRadius + " rInner " + f.rInner + " lines " + f.lines.map( L => L.angleDeg.toFixed( 2 ) + "/" + L.count + "/rms " + L.rms.toFixed( 2 ) ).join( " " ) + (f.found ? " (" + f.x.toFixed( 2 ) + ", " + f.y.toFixed( 2 ) + ") +/- " + f.sigma.toFixed( 2 ) + " off " + Math.hypot( f.x - expect[0], f.y - expect[1] ).toFixed( 2 ) : "") ); }
