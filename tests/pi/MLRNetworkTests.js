#engine v8
// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight download tests (not shipped)
// ----------------------------------------------------------------------------
// MLRNetworkTests.js - Released 2026-12-26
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
 * D334 (design 7.57): MLRFetchPicture() with PixInsight's own transfer,
 * against the server of tests/pi/survey-server.js on this computer, and, with
 * -ScriptArgs real, one small picture from the shipped address.
 *
 *    powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tests/pi/MLRNetworkTests.js -Before tests/pi/survey-server.js -ScriptArgs real
 */

#define MLR_LIBRARY_MODE
#include "../../src/MicrolensReflectionRemoval.js"

var s_Lines = [];
var s_Failed = 0;

function Emit( line )
{
   s_Lines.push( line );
   console.writeln( line );
   File.writeTextFile( Runtime.jsArguments[0], s_Lines.join( "\n" ) + "\n" );
}

function Check( name, fn )
{
   try
   {
      const note = fn();
      Emit( "PASS " + name + ((note !== undefined) ? ": " + note : "") );
   }
   catch ( x )
   {
      ++s_Failed;
      Emit( "FAIL " + name + ": " + String( x ).replace( /\n/g, " | " ) );
   }
}

function Assert( ok, text )
{
   if ( !ok )
      throw new Error( text );
}

const LOCAL = "http://127.0.0.1:18765/";

function main()
{
   MLR_PROFILE_SETTINGS_PREFIX = "MicrolensReflectionRemoval_Test/";
   MLR_SURVEY_FOLDER = Runtime.jsArguments[0].replace( /\\/g, "/" ).replace( /\/[^\/]*$/, "" ) + "/network";
   const field = { ra: 80, dec: 35, size: 0.3 };
   const Entry = ( at, k ) =>
   {
      const s = MLRSurveySourceShipped();
      s.at = LOCAL + at;
      const q = MLRSurveysFor( Object.assign( {}, field, { size: 0.3 + 0.01*(k || 0) } ), s )[0];
      if ( File.exists( MLR_SURVEY_FOLDER + "/" + q.file ) )
         File.remove( MLR_SURVEY_FOLDER + "/" + q.file );
      return q;
   };
   const Beat = () => true;
   Check( "a picture comes whole, is kept, opened without a question, solved and brought to [0,1]; the second time it is not asked for", () =>
   {
      const q = Entry( "ok" );
      let beats = 0;
      const r = MLRFetchPicture( q, () => ++beats > 0 );
      Assert( r.fault === "" && !r.kept && File.exists( r.file ), JSON.stringify( r ) );
      const w = MLROpenPicture( r.file, MLR_SURVEY_HINTS );
      const m = w[0].mainView;
      const note = m.id + " " + m.image.width + " x " + m.image.height + ", " + m.image.minimum() + " to " + m.image.maximum() + ", " + beats + " heartbeats";
      const ok = w.length === 1 && m.id === "survey_halpha" && MLRPictureHolds( m.image ) && m.image.maximum() <= 1 && w[0].hasAstrometricSolution;
      w[0].forceClose();
      Assert( ok, note );
      Assert( MLRFetchPicture( q, Beat ).kept, "asked for again" );
      return note;
   } );
   for ( const [ at, words ] of [ [ "moved", "has moved (301)" ], [ "unknown", "the server says: Could not find a HiPS." ], [ "gone", "no such service at this address (404)" ],
                                  [ "page", "not a FITS picture" ], [ "cut", "connection was lost" ] ] )
      Check( "/" + at + ": nothing is kept, and the reason is told", () =>
      {
         const q = Entry( at, 1 );
         const r = MLRFetchPicture( q, Beat );
         Assert( r.file === null && !r.stopped && r.fault.indexOf( words ) >= 0 && !File.exists( MLR_SURVEY_FOLDER + "/" + q.file ), JSON.stringify( r ) );
         return r.fault;
      } );
   Check( "a server that says nothing: Stop ends it within a second and a half; by itself it ends after the wait", () =>
   {
      const T = new ElapsedTime;
      const r = MLRFetchPicture( Entry( "silent", 2 ), ( bytes, seconds ) => seconds < 1 );
      const t = T.value;
      Assert( r.stopped && r.file === null && t < 2.5, JSON.stringify( r ) + " " + t );
      const wait = MLR_SURVEY_SILENT;
      MLR_SURVEY_SILENT = 2;
      const s = MLRFetchPicture( Entry( "silent", 3 ), Beat );
      MLR_SURVEY_SILENT = wait;
      Assert( !s.stopped && s.fault.indexOf( "nothing came for 2 seconds" ) === 0, JSON.stringify( s ) );
      return t.toFixed( 1 ) + " s";
   } );
   Check( "no server there, no such address", () =>
   {
      const q = Entry( "ok", 4 );
      const a = MLRFetchPicture( Object.assign( {}, q, { url: "http://127.0.0.1:18999/x" } ), Beat );
      const b = MLRFetchPicture( Object.assign( {}, q, { url: "https://no-such-host.invalid/x" } ), Beat );
      Assert( a.fault.indexOf( "the server does not answer" ) === 0 && b.fault.indexOf( "its address was not found" ) === 0, a.fault + " / " + b.fault );
   } );
   Check( "a request names the survey, the field's place and size, and PixInsight: nothing else", () =>
   {
      let text = "";
      const N = new NetworkTransfer;
      N.setURL( LOCAL + "seen" );
      N.onDownloadDataAvailable = d =>
      {
         text += d.utf8ToString();
         return true;
      };
      Assert( N.download(), N.errorInformation );
      const seen = JSON.parse( text );
      for ( const q of seen )
      {
         Assert( Object.keys( q.headers ).sort().join() === "accept,host,user-agent" && /^PixInsight\/[0-9.-]+$/.test( q.headers["user-agent"] ), JSON.stringify( q.headers ) );
         Assert( q.url.replace( /^[^?]*\?/, "" ).split( "&" ).map( v => v.split( "=" )[0] ).join() === "hips,ra,dec,fov,width,height,projection,format", q.url );
      }
      return seen.length + " requests; " + seen[0].url;
   } );
   if ( Runtime.jsArguments.indexOf( "real" ) >= 0 )
   {
      const Real = ( name, f, id, check ) => Check( name, () =>
      {
         const q = MLRSurveysFor( f ).find( v => v.id === id );
         if ( File.exists( MLR_SURVEY_FOLDER + "/" + q.file ) )
            File.remove( MLR_SURVEY_FOLDER + "/" + q.file );
         const T = new ElapsedTime;
         const r = MLRFetchPicture( q, Beat );
         Assert( r.fault === "", r.fault );
         const w = MLROpenPicture( r.file, MLR_SURVEY_HINTS )[0];
         const note = w.mainView.id + " " + w.mainView.image.width + " px, " + w.mainView.image.minimum() + " to " + w.mainView.image.maximum() + ", solved " +
                      w.hasAstrometricSolution + ", " + T.value.toFixed( 1 ) + " s";
         const ok = check( w );
         w.forceClose();
         Assert( ok, note );
         return note;
      } );
      const m42 = { ra: 83.82, dec: -5.39, size: 0.4 };
      for ( const id of [ "halpha", "oiii", "red", "dust" ] )
         Real( "the real service, " + id, m42, id, w => MLRPictureHolds( w.mainView.image ) && w.hasAstrometricSolution );
      // (far south, asked for all the same: a picture without a value)
      const from = MLR_SURVEYS[0].from;
      MLR_SURVEYS[0].from = -90;
      Real( "the real service outside a survey: known as empty", { ra: 119.2, dec: -59.1, size: 0.3 }, "halpha", w => !MLRPictureHolds( w.mainView.image ) );
      MLR_SURVEYS[0].from = from;
   }
   Emit( "DONE " + s_Failed + " failed" );
}

main();

// ----------------------------------------------------------------------------
// EOF MLRNetworkTests.js - Released 2026-12-26
// ----------------------------------------------------------------------------
