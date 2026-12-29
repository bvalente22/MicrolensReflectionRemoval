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
Reads the animations that tests/pi/MLRBeforeAfterTests.js wrote with another
program than the one that wrote them (Pillow), and compares every frame with the
picture the window showed (name-1.png, name-2.png, ...).

   python tests/pi/check-animations.py <folder>

Prints a line per file, PASS or FAIL, and exits 1 when one fails.
"""

import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

TIMES = { "grey": [ 500, 500, 2000 ], "mixed": [ 500 ] * 5 }


def frames_of( path ):
   frames = []
   with Image.open( path ) as im:
      loop = im.info.get( "loop" )
      for k in range( im.n_frames ):
         im.seek( k )
         im.load()
         frames.append( ( im.info.get( "duration" ), np.asarray( im.convert( "RGB" ) ).astype( float ) ) )
   return loop, frames


def blocks( a ):
   """Means over 8 x 8 pixels: what an eye sees of a dither."""
   h, w = a.shape[0]//8*8, a.shape[1]//8*8
   return a[:h, :w].reshape( h//8, 8, w//8, 8, 3 ).mean( ( 1, 3 ) )


def main():
   folder = Path( sys.argv[1] )
   failed = False
   for path in sorted( folder.glob( "*.webp" ) ) + sorted( folder.glob( "*.gif" ) ):
      name = re.sub( r"_\d+$", "", path.stem )
      if name not in TIMES:
         continue
      loop, frames = frames_of( path )
      times = TIMES[name]
      note = []
      ok = loop == 0 and [ round( t ) for t, _ in frames ] == times
      note.append( f"{len( frames )} frames, {[ t for t, _ in frames ]} ms, loop {loop}" )
      for k, ( _, a ) in enumerate( frames ):
         shown = np.asarray( Image.open( folder / f"{name}-{k + 1}.png" ).convert( "RGB" ) ).astype( float )
         if a.shape != shown.shape:
            ok = False
            note.append( f"frame {k + 1}: {a.shape} for {shown.shape}" )
            continue
         rms = np.sqrt( ( ( a - shown )**2 ).mean() )
         worst = np.abs( blocks( a ) - blocks( shown ) ).max()
         note.append( f"{k + 1}: rms {rms:.2f}, areas {worst:.1f}" )
         ok = ok and worst < 14 and rms < 9
      print( ( "PASS " if ok else "FAIL " ) + path.name + ": " + "; ".join( note ) )
      failed = failed or not ok
   sys.exit( 1 if failed else 0 )


main()

# ----------------------------------------------------------------------------
# EOF check-animations.py - Released 2026-12-29
# ----------------------------------------------------------------------------
