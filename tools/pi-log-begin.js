// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight test driver (not shipped)
// ----------------------------------------------------------------------------
// pi-log-begin.js - Released 2027-01-01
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
 * Run first by tools/run-pi.ps1 (-r=pi-log-begin.js,<log path>): starts a
 * console log to the given file, so that the output of the scripts that
 * follow, including preprocessor and compile errors, reaches the driver.
 */

#engine v8

console.beginLog( Runtime.jsArguments[0] );
console.writeln( "run-pi: console log started" );
console.flush();

// ----------------------------------------------------------------------------
// EOF pi-log-begin.js - Released 2027-01-01
