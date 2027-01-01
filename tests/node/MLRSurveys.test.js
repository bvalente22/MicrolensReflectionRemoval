// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - Node.js tests (not shipped)
// ----------------------------------------------------------------------------
// MLRSurveys.test.js - Released 2026-12-26
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.0-rc.3
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Tests of the survey pictures' addresses (src/core/MLRSurveys.js; D328,
 * design 7.55). Nothing is fetched.
 */

"use strict";

const path = require( "node:path" );
const { ROOT, assert, Test } = require( "./harness.js" );
const PJSRNode = require( "../../tools/pjsr-node.js" );

const S = PJSRNode.Load( path.join( ROOT, "src", "core", "MLRSurveys.js" ) ).context;

Test( "D328: in the north the narrowband surveys are ticked, in the far south the plates and the dust, and those that do not reach a field are not offered", () =>
{
   const north = S.MLRSurveysFor( { ra: 83.8, dec: 22, size: 1.5 } );
   assert.equal( north.length, 8 );
   assert.equal( north.filter( q => q.first ).map( q => q.id ).join(), "halpha,oiii,sii,continuum" );
   const south = S.MLRSurveysFor( { ra: 119.2, dec: -59.1, size: 1.5 } );
   assert.equal( south.map( q => q.id ).join(), "red,blue,infrared,dust" );
   assert.ok( south.every( q => q.first ) );
   // D469: the red plate helps the images of the red lines
   const First = filter => S.MLRSurveysFor( { ra: 83.8, dec: 22, size: 0.6 }, null, filter ).filter( q => q.first ).map( q => q.id ).join();
   for ( const filter of [ "Ha", "H", "SII", "NII", "Sii" ] )
      assert.equal( First( filter ), "halpha,oiii,sii,continuum,red", filter );
   for ( const filter of [ "OIII", "R", "Red", "B", "L", "", "x" ] )
      assert.equal( First( filter ), "halpha,oiii,sii,continuum", filter );
   assert.equal( S.MLRSurveyTitle( "red" ), "Red photographic plate (DSS2)" );
   assert.equal( S.MLRSurveyTitle( "other" ), "a survey picture" );
   assert.equal( S.MLRSurveysFor( { ra: 10, dec: -14.5, size: 1.5 } ).length, 4 );
   for ( const bad of [ null, undefined, { ra: NaN, dec: 0, size: 1 }, { ra: 0, dec: 95, size: 1 }, { ra: 0, dec: 0, size: 0 } ] )
      assert.equal( S.MLRSurveysFor( bad ).length, 0 );
} );

Test( "D328: an address holds the survey, the field's place and size and nothing else; the picture is a little larger than the image, as fine as the survey, 2000 px at most", () =>
{
   const q = S.MLRSurveysFor( { ra: 83.822083, dec: -5.391111, size: 1 } ).find( v => v.id === "halpha" );
   const u = new URL( q.url );
   assert.equal( u.protocol + "//" + u.host, "https://alasky.cds.unistra.fr" );
   assert.equal( Array.from( u.searchParams.keys() ).join(), "hips,ra,dec,fov,width,height,projection,format" );
   assert.equal( u.searchParams.get( "hips" ), "simg.de/P/NSNS/DR0_2/halpha" );
   assert.equal( u.searchParams.get( "ra" ) + " " + u.searchParams.get( "dec" ), "83.82 -5.39" );
   assert.equal( u.searchParams.get( "fov" ), "1.08" );
   assert.equal( u.searchParams.get( "width" ), "778" );
   // the service names the file by the survey, and its window is named so
   assert.equal( S.MLRPictureName( "cutout-simg.de_P_NSNS_DR0_2_halpha" ), "survey_halpha" );
   assert.equal( S.MLRPictureName( "cutout-CDS_P_DSS2_red (1)" ), "survey_red" );
   assert.equal( S.MLRPictureName( "M 42, wide-field" ), "M_42_wide_field" );
   assert.equal( S.MLRPictureName( "2025-11 Ha" ) + S.MLRPictureName( "-" ), "_2025_11_Hapicture" );
   const wide = new URL( S.MLRSurveysFor( { ra: 1, dec: 60, size: 9 } ).find( v => v.id === "red" ).url );
   assert.equal( wide.searchParams.get( "width" ), "2000" );
} );

Test( "D334: the picture asked for holds the whole image wherever its middle is rounded to; the next filter of the field asks for the same file, another field, size or survey name for another", () =>
{
   for ( const size of [ 0.05, 0.12, 0.249, 0.25, 0.4, 1, 3.3 ] )
      for ( const [ ra, dec ] of [ [ 83.82499, -5.39501 ], [ 10.005, 60.0049 ], [ 359.99999, 0.00001 ] ] )
      {
         const u = new URL( S.MLRSurveysFor( { ra, dec, size } )[0].url ).searchParams;
         const off = Math.hypot( (Number( u.get( "ra" ) ) - ra)*Math.cos( dec*Math.PI/180 ), Number( u.get( "dec" ) ) - dec );
         assert.ok( Number( u.get( "fov" ) )/2 >= size/2 + off, size + " deg at " + ra + " " + dec + ": " + u.get( "fov" ) + ", off " + off );
      }
   const File = ( f, source ) => S.MLRSurveysFor( Object.assign( { ra: 83.8221, dec: -5.3911, size: 1 }, f ), source )[0].file;
   assert.match( File( {} ), /^survey_halpha_[0-9a-f]{8}\.fits$/ );
   assert.equal( File( { ra: 83.8223, dec: -5.3908, size: 0.9998 } ), File( {} ) );
   const own = S.MLRSurveySourceShipped();
   own.at = "https://example.org/hips2fits";
   assert.equal( File( {}, own ), File( {} ), "the same picture from another address" );
   own.names.halpha = "simg.de/P/NSNS/DR1/halpha";
   assert.equal( new Set( [ File( {} ), File( { ra: 84 } ), File( { size: 1.2 } ), File( {}, own ) ] ).size, 4 );
   assert.equal( S.MLRPictureName( File( {} ).replace( ".fits", "" ) ), "survey_halpha" );
} );

Test( "D334: the source: an address of https (http only for this computer), without a password; only what differs from the shipped is kept; a spoilt text gives the shipped", () =>
{
   const shipped = S.MLRSurveySourceShipped();
   for ( const t of [ shipped.at, " https://example.org:8443/a/hips2fits ", "https://example.org/x?key=1", "http://127.0.0.1:18765/ok", "HTTP://localhost/x" ] )
      assert.equal( S.MLRSurveyAddressFault( t ), "", t );
   for ( const t of [ "", "  ", "alasky.cds.unistra.fr/x", "http://example.org/x", "ftp://example.org/x", "file:///x/y", "https://", "https://me:word@example.org/x",
                      "https://example.org/a b", "https://example.org/\nx", "https://ex\u00e4mple.org/", "http://localhost.example.org/", "http://127.0.0.1@example.org/" ] )
      assert.notEqual( S.MLRSurveyAddressFault( t ), "", JSON.stringify( t ) );
   assert.equal( S.MLRSurveySourceText( shipped ), null );
   const own = S.MLRSurveySourceShipped();
   own.names.oiii = " simg.de/P/NSNS/DR1/oiii ";
   assert.equal( S.MLRSurveySourceText( own ), '{"names":{"oiii":"simg.de/P/NSNS/DR1/oiii"}}' );
   own.at = "https://example.org/hips2fits?v=2";
   const back = S.MLRSurveySourceRead( S.MLRSurveySourceText( own ) );
   assert.equal( back.at + " " + back.names.oiii + " " + back.names.red, "https://example.org/hips2fits?v=2 simg.de/P/NSNS/DR1/oiii CDS/P/DSS2/red" );
   assert.equal( S.MLRSurveyHost( back ), "example.org" );
   // D438: who receives the requests
   for ( const s of [ shipped, own ].map( q => Object.assign( {}, q, { at: shipped.at } ) ) )
      assert.match( S.MLRSurveyReceiver( s ), /^the CDS, .* in Strasbourg, France \(alasky\.cds\.unistra\.fr\)$/ );
   assert.match( S.MLRSurveyReceiver( back ), /^example\.org, the address set under Source/ );
   const u = new URL( S.MLRSurveysFor( { ra: 1, dec: 2, size: 1 }, back ).find( q => q.id === "oiii" ).url );
   assert.equal( u.searchParams.get( "v" ) + " " + u.searchParams.get( "hips" ), "2 simg.de/P/NSNS/DR1/oiii" );
   for ( const t of [ null, undefined, "", "{", "3", "null", '{"at":5,"names":[]}', '{"at":"http://example.org","names":{"red":"","blue":7}}' ] )
      assert.deepEqual( JSON.parse( JSON.stringify( S.MLRSurveySourceRead( t ) ) ), JSON.parse( JSON.stringify( shipped ) ), String( t ) );
} );

Test( "D334: what the server answers in words: only a whole FITS file is a picture; a moved service, an unknown survey, no connection and a server in trouble are told apart", () =>
{
   const F = a => S.MLRPictureFault( a );
   const head = "SIMPLE  =                    T / conforms";
   assert.equal( F( { code: 200, bytes: 2880*361, head } ), "" );
   assert.match( F( { code: 200, bytes: 2880*361 - 7, head } ), /incomplete/ );
   assert.match( F( { code: 200, bytes: 2880, head } ), /incomplete/ );
   assert.match( F( { code: 200, bytes: 28800, head: "<!DOCTYPE html>" } ), /not a FITS picture/ );
   assert.match( F( { code: 301 } ), /has moved \(301\).*Source/ );
   // PixInsight calls these transfers successful
   assert.equal( F( { code: 400, bytes: 104, head: '{"title": "Unknown HiPS", "description": "Could not find a HiPS matching \\"simg.de/P/x\\""}' } ),
                 'the server says: Could not find a HiPS matching "simg.de/P/x". The survey\'s name may have changed (Source...).' );
   assert.match( F( { code: 404, bytes: 7, head: "nothing" } ), /no such service.*404.*Source/ );
   assert.match( F( { code: 503, bytes: 7, head: "nothing" } ), /cannot do it now \(503\)/ );
   assert.match( F( { silent: 90 } ), /nothing came for 90 seconds/ );
   // (PixInsight's words, as it gave them)
   const N = t => F( { error: "NetworkTransfer::Download(): " + t } );
   assert.match( N( "Could not resolve host: no-such-host.invalid: https://no-such-host.invalid/x" ), /address was not found.*Source/ );
   assert.match( N( "Failed to connect to 127.0.0.1 port 18999 after 2031 ms: Could not connect to server: http://127.0.0.1:18999/x" ), /does not answer/ );
   assert.match( N( "end of response with 989680 bytes missing: http://127.0.0.1:18765/cut" ), /connection was lost/ );
   assert.equal( N( "SSL peer certificate was not OK: https://example.org/x?ra=1" ), "the transfer failed: SSL peer certificate was not OK." );
} );

Test( "D334: of the kept pictures the oldest go beyond the limit, never one in use nor another file", () =>
{
   const P = ( k, time, size ) => ({ name: "survey_red_0000000" + k + ".fits", size: size || 100, time });
   const list = [ P( 1, 10 ), P( 2, 30 ), P( 3, 20 ), P( 4, 5 ), { name: "survey_of_mine.fits", size: 9999, time: 1 }, { name: "m42.fits", size: 9999, time: 1 } ];
   assert.equal( S.MLRPicturesPrune( list, [], 400 ).length, 0 );
   assert.equal( S.MLRPicturesPrune( list, [], 250 ).join(), "survey_red_00000004.fits,survey_red_00000001.fits" );
   assert.equal( S.MLRPicturesPrune( list, [ "survey_red_00000004.fits" ], 250 ).join(), "survey_red_00000001.fits,survey_red_00000003.fits" );
   assert.equal( S.MLRPicturesPrune( list, [ "survey_red_00000004.fits" ], 10 ).length, 3 );
} );

// ----------------------------------------------------------------------------
// EOF MLRSurveys.test.js - Released 2026-12-26
// ----------------------------------------------------------------------------
