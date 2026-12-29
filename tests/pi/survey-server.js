// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local server for the download tests (not shipped)
// ----------------------------------------------------------------------------
// survey-server.js - Released 2026-12-26
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.0
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * D334: a server on this computer (127.0.0.1:18765, for three minutes) that
 * answers as a service of survey pictures can: tests/pi/MLRNetworkTests.js
 * asks it. As the driver's -Before it starts itself in the background:
 *
 *    powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tests/pi/MLRNetworkTests.js -Before tests/pi/survey-server.js
 */

"use strict";

const http = require( "node:http" );
const { spawn } = require( "node:child_process" );

const PORT = 18765;
const MINUTES = 3;

/*
 * A FITS picture of W x H samples with sky coordinates, large enough to come
 * in several pieces.
 */
function Picture( W, H )
{
   const cards = [ [ "SIMPLE", "T" ], [ "BITPIX", -32 ], [ "NAXIS", 2 ], [ "NAXIS1", W ], [ "NAXIS2", H ], [ "CTYPE1", "'RA---TAN'" ], [ "CTYPE2", "'DEC--TAN'" ],
                   [ "CRPIX1", W/2 ], [ "CRPIX2", H/2 ], [ "CRVAL1", 80 ], [ "CRVAL2", 35 ], [ "CDELT1", -0.001 ], [ "CDELT2", 0.001 ],
                   [ "CUNIT1", "'deg'" ], [ "CUNIT2", "'deg'" ], [ "RADESYS", "'ICRS'" ] ];
   const text = cards.map( c => (c[0].padEnd( 8 ) + "= " + String( c[1] ).padStart( 20 )).padEnd( 80 ) ).join( "" ) + "END".padEnd( 80 );
   const start = 2880*Math.ceil( text.length/2880 );
   const out = Buffer.alloc( start + 2880*Math.ceil( 4*W*H/2880 ) );
   out.fill( 32, 0, start );
   out.write( text, 0, "latin1" );
   for ( let q = 0; q < W*H; ++q )
      out.writeFloatBE( 60 + q%W, start + 4*q );   // (far above 1, as the surveys' are)
   return out;
}

function Serve()
{
   const picture = Picture( 700, 700 );
   const seen = [];
   const Whole = r => r.writeHead( 200, { "content-type": "application/fits", "content-length": picture.length } );
   http.createServer( ( q, r ) =>
   {
      const at = q.url.split( "?" )[0];
      if ( at === "/seen" )
         r.end( JSON.stringify( seen ) );
      else
      {
         seen.push( { url: q.url, headers: q.headers } );
         if ( at === "/ok" )
         {
            Whole( r );
            r.end( picture );
         }
         else if ( at === "/moved" )
         {
            r.writeHead( 301, { location: "/ok" } );
            r.end();
         }
         else if ( at === "/unknown" )
         {
            r.writeHead( 400, { "content-type": "application/json" } );
            r.end( '{"title": "Unknown HiPS", "description": "Could not find a HiPS"}' );
         }
         else if ( at === "/page" )
            r.end( "<!DOCTYPE html><html><body>Welcome</body></html>" );
         else if ( at === "/silent" )
            ;
         else if ( at === "/cut" )
         {
            Whole( r );
            r.write( picture.subarray( 0, 50000 ), () => q.socket.destroy() );
         }
         else
         {
            r.writeHead( 404 );
            r.end( "nothing here" );
         }
      }
   } ).listen( PORT, "127.0.0.1" );
   setTimeout( () => process.exit( 0 ), MINUTES*60000 );
}

if ( process.argv[2] === "serve" )
   Serve();
else
{
   spawn( process.execPath, [ __filename, "serve" ], { detached: true, stdio: "ignore", windowsHide: true } ).unref();
   setTimeout( () => {}, 700 );   // until it listens
}

// ----------------------------------------------------------------------------
// EOF survey-server.js - Released 2026-12-26
// ----------------------------------------------------------------------------
