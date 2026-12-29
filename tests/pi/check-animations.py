# ----------------------------------------------------------------------------
# MicrolensReflectionRemoval - PixInsight tests (not shipped)
# ----------------------------------------------------------------------------
# check-animations.py - Released 2026-12-29
# ----------------------------------------------------------------------------
#
# This file is part of MicrolensReflectionRemoval script version 1.0.21
#
# Copyright (c) 2026 Brian Valente
#
# Use of this source code is governed by the MIT License, which can be found
# in the LICENSE file at the root of this distribution.
# ----------------------------------------------------------------------------

"""
Reads the animations that tests/pi/MLRCompareTests.js wrote with other
programs than the one that wrote them (Pillow; for the videos ffmpeg, which must
be installed for that), and compares every frame with the
picture the window showed (name-1.png, name-2.png, ...).

   python tests/pi/check-animations.py <folder>

Prints a line per file, PASS or FAIL, and exits 1 when one fails.
"""

import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

TIMES = { "grey": [ 500, 500, 2000 ], "mixed": [ 500 ] * 5 }
ROUNDS = { "grey": 3, "mixed": 1 }   # of the videos


def frames_of( path ):
   frames = []
   with Image.open( path ) as im:
      loop = im.info.get( "loop" )
      for k in range( im.n_frames ):
         im.seek( k )
         im.load()
         frames.append( ( im.info.get( "duration" ), np.asarray( im.convert( "RGB" ) ).astype( float ) ) )
   return loop, frames


def frames_of_video( path ):
   """The pictures that differ from the one before, with their times; the number of
   frames, and whether they come at a steady rate up to the video's end."""
   q = json.loads( subprocess.run( [ "ffprobe", "-v", "error", "-of", "json", "-show_entries", "stream=width,height:format=duration:frame=pts_time",
                                     "-show_frames", str( path ) ], capture_output=True, check=True ).stdout )
   w, h = q["streams"][0]["width"], q["streams"][0]["height"]
   at = [ 1000*float( f["pts_time"] ) for f in q["frames"] ] + [ 1000*float( q["format"]["duration"] ) ]
   steady = max( np.diff( at ) ) - min( np.diff( at ) ) < 1.1
   run = subprocess.run( [ "ffmpeg", "-v", "warning", "-i", str( path ), "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "rgb24", "-" ], capture_output=True, check=True )
   a = np.frombuffer( run.stdout, np.uint8 ).reshape( -1, h, w, 3 )
   first = [ k for k in range( len( a ) ) if k == 0 or ( a[k] != a[k - 1] ).any() ] + [ len( a ) ]
   frames = [ ( at[first[k + 1]] - at[first[k]], a[first[k]].astype( float ) ) for k in range( len( first ) - 1 ) ]
   return run.stderr.decode().strip(), steady and len( a ) == len( at ) - 1, len( a ), frames


def blocks( a ):
   """Means over 8 x 8 pixels: what an eye sees of a dither."""
   h, w = a.shape[0]//8*8, a.shape[1]//8*8
   return a[:h, :w].reshape( h//8, 8, w//8, 8, 3 ).mean( ( 1, 3 ) )


def main():
   folder = Path( sys.argv[1] )
   failed = False
   for path in sorted( p for e in ( "webp", "gif", "webm", "mp4" ) for p in folder.glob( "*." + e ) ):
      name = re.sub( r"_\d+$", "", path.stem )
      if name not in TIMES:
         continue
      times = TIMES[name]
      note = []
      # (a video has its colours at half the resolution: the colour noise of single pixels goes)
      most = 12 if path.suffix in ( ".webm", ".mp4" ) else 9
      if path.suffix in ( ".webm", ".mp4" ):
         if shutil.which( "ffmpeg" ) is None or shutil.which( "ffprobe" ) is None:
            print( "FAIL " + path.name + ": not checked, ffmpeg is not installed" )
            failed = True
            continue
         said, steady, count, frames = frames_of_video( path )
         times = times*ROUNDS[name]
         ok = said == "" and steady and [ round( t ) for t, _ in frames ] == times
         note.append( f"{count} frames{ '' if steady else ', not steady' }, {[ round( t ) for t, _ in frames ]} ms" + ( ", " + said if said else "" ) )
      else:
         loop, frames = frames_of( path )
         ok = loop == 0 and [ round( t ) for t, _ in frames ] == times
         note.append( f"{len( frames )} frames, {[ t for t, _ in frames ]} ms, loop {loop}" )
      for k, ( _, a ) in enumerate( frames ):
         shown = np.asarray( Image.open( folder / f"{name}-{k % len( TIMES[name] ) + 1}.png" ).convert( "RGB" ) ).astype( float )
         if a.shape != shown.shape:
            ok = False
            note.append( f"frame {k + 1}: {a.shape} for {shown.shape}" )
            continue
         rms = np.sqrt( ( ( a - shown )**2 ).mean() )
         worst = np.abs( blocks( a ) - blocks( shown ) ).max()
         note.append( f"{k + 1}: rms {rms:.2f}, areas {worst:.1f}" )
         ok = ok and worst < 14 and rms < most
      print( ( "PASS " if ok else "FAIL " ) + path.name + ": " + "; ".join( note ) )
      failed = failed or not ok
   sys.exit( 1 if failed else 0 )


main()

# ----------------------------------------------------------------------------
# EOF check-animations.py - Released 2026-12-29
# ----------------------------------------------------------------------------
