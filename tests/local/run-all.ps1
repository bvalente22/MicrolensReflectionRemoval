# ----------------------------------------------------------------------------
# MicrolensReflectionRemoval - local real-data harness (not shipped)
# ----------------------------------------------------------------------------
# run-all.ps1 - Released 2026-11-29
# ----------------------------------------------------------------------------
#
# This file is part of MicrolensReflectionRemoval script version 0.0.1
#
# Copyright (c) 2026 Brian Valente
#
# Use of this source code is governed by the MIT License, which can be found
# in the LICENSE file at the root of this distribution.
# ----------------------------------------------------------------------------

<#
.SYNOPSIS
Runs the local harness (design 9.3) on the private samples, each in its own
new PixInsight instance (tools/run-pi.ps1), then scores them in Node.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File tests/local/run-all.ps1
powershell -ExecutionPolicy Bypass -File tests/local/run-all.ps1 -Samples ic2220 -Factor 4 -Tag f4
powershell -ExecutionPolicy Bypass -File tests/local/run-all.ps1 -Tag m9 -Latency
#>

param(
   [string[]] $Samples = @( "sirius", "ic2220", "ha", "oiii" ),
   [int] $Factor = 0,
   [string] $Tag = "",
   [switch] $Latency,
   [switch] $Refit,
   [switch] $ScoreOnly
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$Samples = @( $Samples | ForEach-Object { $_ -split "," } | Where-Object { $_ -ne "" } )
$failed = 0
if ( -not $ScoreOnly )
{
   foreach ( $s in $Samples )
   {
      $name = $s + $(if ( $Tag -ne "" ) { "-" + $Tag } else { "" })
      $dir = Join-Path $root ("tests/local/output/" + $name)
      New-Item -ItemType Directory -Force $dir | Out-Null
      $a = @( $s )
      if ( $Factor -gt 0 ) { $a += "factor=$Factor" }
      if ( $Tag -ne "" ) { $a += "tag=$Tag" }
      if ( $Latency ) { $a += "latency=1" }
      if ( $Refit ) { $a += "refit=1" }
      & powershell -ExecutionPolicy Bypass -File (Join-Path $root "tools/run-pi.ps1") -Script "tests/local/run-real.js" `
         -Out (Join-Path $dir "result.txt") -ScriptArgs ($a -join ",") -TimeoutMinutes 90
      if ( $LASTEXITCODE -ne 0 ) { ++$failed }
   }
}
& node (Join-Path $root "tests/local/score.js")
if ( $LASTEXITCODE -ne 0 ) { ++$failed }
exit $(if ( $failed -gt 0 ) { 1 } else { 0 })

# ----------------------------------------------------------------------------
# EOF run-all.ps1 - Released 2026-11-29
